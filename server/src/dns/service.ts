import { eq, sql } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { buildAcmeIssuer, orderTlsAutomationPolicies } from "../caddy/acme.js";
import type { CaddyClient } from "../caddy/client.js";
import { deepClone } from "../caddy/config.js";
import type { AppDb } from "../db/client.js";
import { dnsProviders } from "../db/schema.js";
import { decryptSecret, encryptSecret } from "../secrets/crypto.js";
import {
  DNS_PROVIDERS,
  getProvider,
  moduleStatus,
  type DnsProviderDefinition,
} from "./providers.js";

export type DnsProviderPublic = {
  id: string;
  kind: string;
  name: string;
  module: string;
  xcaddyPackage: string;
  fields: DnsProviderDefinition["fields"];
  status: "available" | "missing" | "unknown";
  configured: boolean;
  hasSecrets: boolean;
  /** Non-secret values only; secret fields omitted or empty when already saved */
  values: Record<string, string>;
  secretFieldsSet: string[];
  isDefault: boolean;
  appliedToCaddy: boolean;
};

export type DnsProviderTypePublic = {
  id: string;
  name: string;
  module: string;
  xcaddyPackage: string;
  fields: DnsProviderDefinition["fields"];
  status: "available" | "missing" | "unknown";
};

const APPLIED_SETTING_KEY = "dns_applied_provider_id";

type DnsRow = typeof dnsProviders.$inferSelect;

export class DnsService {
  constructor(
    private db: AppDb,
    private secretKey: string,
    private getAppliedId: () => string,
    private setAppliedId: (id: string) => void,
  ) {}

  /** Catalog of provider types for the add dialog. */
  listTypes(modules: string[]): DnsProviderTypePublic[] {
    return DNS_PROVIDERS.map((p) => ({
      id: p.id,
      name: p.name,
      module: p.module,
      xcaddyPackage: p.xcaddyPackage,
      fields: p.fields,
      status: moduleStatus(modules, p),
    }));
  }

  /** Saved provider accounts only. One of them is the default when any exist. */
  listWithStatus(modules: string[]): DnsProviderPublic[] {
    this.ensureDefault();
    const applied = this.getAppliedId();
    return this.rows()
      .map((row) => this.toPublic(row, modules, applied))
      .filter((p): p is DnsProviderPublic => Boolean(p))
      .sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
  }

  /**
   * The default account is the one Caddy's catch-all DNS-01 policy should use.
   * Other saved accounts are chosen per certificate and are not pending changes.
   */
  listUnapplied(): Array<{
    id: string;
    kind: "dns";
    title: string;
    detail: string;
    updatedAt: number;
  }> {
    this.ensureDefault();
    const applied = this.getAppliedId();
    const row = this.rows().find((r) => r.isDefault);
    if (!row || row.id === applied) return [];

    return [
      {
        id: `dns:${row.id}`,
        kind: "dns" as const,
        title: `${row.name} DNS`,
        detail: "Default DNS provider is not applied to Caddy ACME",
        updatedAt: this.rowTime(row),
      },
    ];
  }

  async applyPending(
    caddy: CaddyClient,
    opts?: { acmeEmail?: string },
  ): Promise<{ applied: string[] }> {
    const pending = this.listUnapplied();
    if (!pending.length) return { applied: [] };

    const providerId = pending[0].id.replace(/^dns:/, "");
    await this.applyToCaddy(caddy, providerId, opts);
    return { applied: [pending[0].id] };
  }

  /**
   * Drop the pending apply. If Caddy already has another account, that one
   * becomes the default again. Saved accounts are not deleted.
   */
  discardUnapplied(): { discarded: string[] } {
    const pending = this.listUnapplied();
    if (!pending.length) return { discarded: [] };

    const applied = this.getAppliedId();
    const appliedRow = applied ? this.findRow(applied) : undefined;
    if (appliedRow && !appliedRow.isDefault) {
      this.setDefault(appliedRow.id);
      return { discarded: pending.map((item) => item.id) };
    }

    return { discarded: [] };
  }

  create(input: {
    kind: string;
    name?: string;
    values: Record<string, string>;
    makeDefault?: boolean;
  }): { id: string; isDefault: boolean } {
    const provider = getProvider(input.kind);
    if (!provider) throw new Error("Unknown DNS provider");

    const name = this.accountName(input.name, provider);
    const next = this.mergeValues(provider, {}, input.values);
    const hasSecrets = this.hasSecrets(provider, next);
    const makeDefault = Boolean(input.makeDefault) || this.rows().length === 0;
    if (makeDefault) this.clearDefault();

    const id = `dns_${randomBytes(6).toString("hex")}`;
    this.db
      .insert(dnsProviders)
      .values({
        id,
        kind: provider.id,
        name,
        module: provider.module,
        configJson: encryptSecret(this.secretKey, JSON.stringify(next)),
        hasSecrets,
        isDefault: makeDefault,
        updatedAt: new Date(),
      })
      .run();

    return { id, isDefault: makeDefault };
  }

  update(
    id: string,
    input: { name?: string; values: Record<string, string> },
  ): { id: string; isDefault: boolean } {
    const row = this.requireRow(id);
    const provider = this.definitionFor(row);
    const existing = this.decryptValues(row.configJson);
    const next = this.mergeValues(provider, existing, input.values);
    const hasSecrets = this.hasSecrets(provider, next);
    const name =
      input.name === undefined
        ? row.name
        : this.accountName(input.name, provider);

    this.db
      .update(dnsProviders)
      .set({
        name,
        module: provider.module,
        configJson: encryptSecret(this.secretKey, JSON.stringify(next)),
        hasSecrets,
        updatedAt: new Date(),
      })
      .where(eq(dnsProviders.id, row.id))
      .run();

    if (this.getAppliedId() === row.id) this.setAppliedId("");

    return { id: row.id, isDefault: row.isDefault };
  }

  setDefault(id: string) {
    const row = this.requireRow(id);
    this.clearDefault();
    this.db
      .update(dnsProviders)
      .set({ isDefault: true, updatedAt: new Date() })
      .where(eq(dnsProviders.id, row.id))
      .run();
  }

  getResolvedConfig(providerId: string): Record<string, unknown> {
    const row = this.findRow(providerId);
    if (!row) {
      throw new Error("Provider not configured — save credentials first");
    }

    const provider = this.definitionFor(row);
    const values = this.decryptValues(row.configJson);
    return provider.buildProviderConfig(values);
  }

  /** Catalog id for a saved account, or the id itself when it is already a kind. */
  kindOf(id: string): string | undefined {
    const row = this.findRow(id);
    if (row) return row.kind || row.id;

    return getProvider(id)?.id;
  }

  async applyToCaddy(
    caddy: CaddyClient,
    providerId: string,
    opts?: { acmeEmail?: string },
  ) {
    const row = this.findRow(providerId);
    if (!row) throw new Error("Unknown DNS provider");

    const provider = this.definitionFor(row);

    try {
      const diag = await caddy.diagnose();
      if (
        diag.ok &&
        Array.isArray(diag.modules) &&
        diag.modules.length > 0 &&
        moduleStatus(diag.modules, provider) === "missing"
      ) {
        throw new Error(missingModuleMessage(provider));
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes("xcaddy build"))
        throw err;
    }

    const providerConfig = this.getResolvedConfig(row.id);
    const before = await caddy.getConfig();
    const after = deepClone(before) as Record<string, unknown>;
    if (!after.apps || typeof after.apps !== "object") after.apps = {};
    const apps = after.apps as Record<string, unknown>;
    const tls = (apps.tls ?? {}) as {
      automation?: { policies?: Array<Record<string, unknown>> };
    };

    const policies = orderTlsAutomationPolicies([
      ...(tls.automation?.policies ?? []).filter(
        (p) => p["@id"] !== "pocket-caddy-dns-default",
      ),
      {
        "@id": "pocket-caddy-dns-default",
        issuers: [
          buildAcmeIssuer({
            email: opts?.acmeEmail,
            dnsProvider: providerConfig as Record<string, unknown>,
          }),
        ],
      },
    ]);

    apps.tls = {
      ...tls,
      automation: { ...(tls.automation ?? {}), policies },
    };

    try {
      await caddy.loadConfig(after);
    } catch (err) {
      throw new Error(formatDnsApplyError(err, provider));
    }

    this.setAppliedId(row.id);
    return { ok: true as const };
  }

  delete(providerId: string) {
    const row = this.findRow(providerId);
    if (!row) return;

    const wasDefault = row.isDefault;
    this.db.delete(dnsProviders).where(eq(dnsProviders.id, row.id)).run();
    if (this.getAppliedId() === row.id) this.setAppliedId("");

    if (!wasDefault) return;

    const rest = this.rows().sort((a, b) => this.rowTime(b) - this.rowTime(a));
    if (rest[0]) this.setDefault(rest[0].id);
  }

  private rows(): DnsRow[] {
    return this.db.select().from(dnsProviders).all();
  }

  private ensureDefault() {
    const rows = this.rows();
    if (!rows.length || rows.some((r) => r.isDefault)) return;

    const applied = this.getAppliedId();
    const pick = rows.find((r) => r.id === applied) ?? rows[0];
    this.db
      .update(dnsProviders)
      .set({ isDefault: true })
      .where(eq(dnsProviders.id, pick.id))
      .run();
  }

  private clearDefault() {
    this.db
      .update(dnsProviders)
      .set({ isDefault: false })
      .where(sql`1 = 1`)
      .run();
  }

  private requireRow(id: string): DnsRow {
    const row = this.findRow(id);
    if (!row) throw new Error("Unknown DNS provider");

    return row;
  }

  private findRow(idOrKind: string): DnsRow | undefined {
    const byId = this.db
      .select()
      .from(dnsProviders)
      .where(eq(dnsProviders.id, idOrKind))
      .get();

    if (byId) return byId;

    const byKind = this.db
      .select()
      .from(dnsProviders)
      .where(eq(dnsProviders.kind, idOrKind))
      .all();

    if (byKind.length === 1) return byKind[0];

    const preferred = byKind.find((r) => r.isDefault);
    if (preferred) return preferred;

    if (byKind.length > 1) {
      throw new Error("Multiple DNS providers of this type — choose one");
    }

    return undefined;
  }

  private definitionFor(row: DnsRow): DnsProviderDefinition {
    const provider = getProvider(row.kind || row.id);
    if (!provider) throw new Error("Unknown DNS provider");

    return provider;
  }

  private toPublic(
    row: DnsRow,
    modules: string[],
    applied: string,
  ): DnsProviderPublic | null {
    const provider = getProvider(row.kind || row.id);
    if (!provider) return null;

    const stored = this.decryptValues(row.configJson);
    const values: Record<string, string> = {};
    const secretFieldsSet: string[] = [];
    for (const field of provider.fields) {
      if (field.secret) {
        if (stored[field.key]) secretFieldsSet.push(field.key);
      } else if (stored[field.key]) {
        values[field.key] = stored[field.key];
      }
    }

    return {
      id: row.id,
      kind: provider.id,
      name: row.name,
      module: provider.module,
      xcaddyPackage: provider.xcaddyPackage,
      fields: provider.fields,
      status: moduleStatus(modules, provider),
      configured: true,
      hasSecrets: Boolean(row.hasSecrets),
      values,
      secretFieldsSet,
      isDefault: row.isDefault,
      appliedToCaddy: applied === row.id,
    };
  }

  private mergeValues(
    provider: DnsProviderDefinition,
    existing: Record<string, string>,
    incoming: Record<string, string>,
  ): Record<string, string> {
    const next: Record<string, string> = { ...existing };
    for (const field of provider.fields) {
      const value = incoming[field.key];
      if (field.secret) {
        if (typeof value === "string" && value.trim()) {
          next[field.key] = value.trim();
        }
      } else if (typeof value === "string") {
        next[field.key] = value.trim();
      }

      if (field.required && !next[field.key]) {
        throw new Error(`${field.label} is required`);
      }
    }

    return next;
  }

  private hasSecrets(
    provider: DnsProviderDefinition,
    values: Record<string, string>,
  ) {
    return provider.fields.some((f) => f.secret && Boolean(values[f.key]));
  }

  private accountName(
    name: string | undefined,
    provider: DnsProviderDefinition,
  ) {
    const label = (name ?? "").trim() || provider.name;
    if (!label) throw new Error("Name is required");
    if (label.length > 80) throw new Error("Name is too long");

    return label;
  }

  private rowTime(row: DnsRow) {
    return row.updatedAt instanceof Date
      ? row.updatedAt.getTime()
      : Number(row.updatedAt) || 0;
  }

  private decryptValues(configJson: string): Record<string, string> {
    try {
      if (configJson.includes(".") && !configJson.trim().startsWith("{")) {
        return JSON.parse(decryptSecret(this.secretKey, configJson)) as Record<
          string,
          string
        >;
      }

      return JSON.parse(configJson || "{}") as Record<string, string>;
    } catch {
      return {};
    }
  }
}

export { APPLIED_SETTING_KEY };

function missingModuleMessage(provider: DnsProviderDefinition): string {
  return (
    `Caddy is missing ${provider.module}. Rebuild Caddy with that DNS plugin, then Apply again:\n` +
    `xcaddy build --with ${provider.xcaddyPackage}`
  );
}

function formatDnsApplyError(
  err: unknown,
  provider: DnsProviderDefinition,
): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (/unknown module:\s*dns\.providers\./i.test(raw)) {
    return missingModuleMessage(provider);
  }

  const cleaned = raw
    .replace(/^Caddy Admin API [A-Z]+ \S+ failed \(\d+\):\s*/i, "")
    .replace(/^Error:\s*/i, "")
    .trim();

  try {
    const parsed = JSON.parse(cleaned) as { error?: string };
    if (
      parsed.error &&
      /unknown module:\s*dns\.providers\./i.test(parsed.error)
    ) {
      return missingModuleMessage(provider);
    }

    if (parsed.error) return parsed.error;
  } catch {
    /* not JSON */
  }

  return cleaned || raw;
}
