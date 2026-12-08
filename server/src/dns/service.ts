import { eq } from "drizzle-orm";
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
  appliedToCaddy: boolean;
};

const APPLIED_SETTING_KEY = "dns_applied_provider_id";

export class DnsService {
  constructor(
    private db: AppDb,
    private secretKey: string,
    private getAppliedId: () => string,
    private setAppliedId: (id: string) => void,
  ) {}

  listWithStatus(modules: string[]): DnsProviderPublic[] {
    const rows = this.db.select().from(dnsProviders).all();
    const byId = new Map(rows.map((r) => [r.id, r]));
    const applied = this.getAppliedId();

    return DNS_PROVIDERS.map((p) => {
      const row = byId.get(p.id);
      const stored = row ? this.decryptValues(row.configJson) : {};
      const values: Record<string, string> = {};
      const secretFieldsSet: string[] = [];
      for (const field of p.fields) {
        if (field.secret) {
          if (stored[field.key]) secretFieldsSet.push(field.key);
        } else if (stored[field.key]) {
          values[field.key] = stored[field.key];
        }
      }

      return {
        id: p.id,
        name: p.name,
        module: p.module,
        xcaddyPackage: p.xcaddyPackage,
        fields: p.fields,
        status: moduleStatus(modules, p),
        configured: Boolean(row),
        hasSecrets: Boolean(row?.hasSecrets),
        values,
        secretFieldsSet,
        appliedToCaddy: applied === p.id,
      };
    });
  }

  /** Saved DNS credentials that are not the active Caddy ACME DNS provider. */
  listUnapplied(): Array<{
    id: string;
    kind: "dns";
    title: string;
    detail: string;
    updatedAt: number;
  }> {
    const applied = this.getAppliedId();
    const rows = this.db.select().from(dnsProviders).all();
    return rows
      .filter((r) => r.id !== applied)
      .map((r) => ({
        id: `dns:${r.id}`,
        kind: "dns" as const,
        title: `${r.name} DNS`,
        detail: "Saved locally — not applied to Caddy ACME",
        updatedAt:
          r.updatedAt instanceof Date
            ? r.updatedAt.getTime()
            : Number(r.updatedAt) || 0,
      }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async applyPending(
    caddy: CaddyClient,
    opts?: { acmeEmail?: string },
  ): Promise<{ applied: string[] }> {
    const pending = this.listUnapplied();
    if (!pending.length) return { applied: [] };

    // Only one ACME DNS provider can be active — apply the newest.
    const newest = pending[0];
    const providerId = newest.id.replace(/^dns:/, "");
    await this.applyToCaddy(caddy, providerId, opts);
    return { applied: [newest.id] };
  }

  discardUnapplied(): { discarded: string[] } {
    const pending = this.listUnapplied();
    const discarded: string[] = [];
    for (const item of pending) {
      const providerId = item.id.replace(/^dns:/, "");
      this.delete(providerId);
      discarded.push(item.id);
    }

    return { discarded };
  }

  save(providerId: string, incoming: Record<string, string>) {
    const provider = getProvider(providerId);
    if (!provider) throw new Error("Unknown DNS provider");

    const existingRow = this.db
      .select()
      .from(dnsProviders)
      .where(eq(dnsProviders.id, providerId))
      .get();

    const existing = existingRow
      ? this.decryptValues(existingRow.configJson)
      : {};

    const next: Record<string, string> = { ...existing };
    for (const field of provider.fields) {
      const value = incoming[field.key];
      if (field.secret) {
        // Empty means keep previous secret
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

    const hasSecrets = provider.fields.some(
      (f) => f.secret && Boolean(next[f.key]),
    );

    this.db
      .insert(dnsProviders)
      .values({
        id: provider.id,
        name: provider.name,
        module: provider.module,
        configJson: encryptSecret(this.secretKey, JSON.stringify(next)),
        hasSecrets,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: dnsProviders.id,
        set: {
          name: provider.name,
          module: provider.module,
          configJson: encryptSecret(this.secretKey, JSON.stringify(next)),
          hasSecrets,
          updatedAt: new Date(),
        },
      })
      .run();

    // Saved credentials may differ from what Caddy has — require Apply again.
    if (this.getAppliedId() === provider.id) this.setAppliedId("");

    return { ok: true as const, id: provider.id };
  }

  getResolvedConfig(providerId: string): Record<string, unknown> {
    const provider = getProvider(providerId);
    if (!provider) throw new Error("Unknown DNS provider");

    const row = this.db
      .select()
      .from(dnsProviders)
      .where(eq(dnsProviders.id, providerId))
      .get();

    if (!row)
      throw new Error("Provider not configured — save credentials first");

    const values = this.decryptValues(row.configJson);
    return provider.buildProviderConfig(values);
  }

  async applyToCaddy(
    caddy: CaddyClient,
    providerId: string,
    opts?: { acmeEmail?: string },
  ) {
    const provider = getProvider(providerId);
    if (!provider) throw new Error("Unknown DNS provider");

    // Fail fast with a rebuild hint when the module isn't in this Caddy binary.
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
      // diagnose may be unavailable — continue and let /load report
    }

    const providerConfig = this.getResolvedConfig(providerId);
    const before = await caddy.getConfig();
    const after = deepClone(before) as Record<string, unknown>;
    if (!after.apps || typeof after.apps !== "object") after.apps = {};
    const apps = after.apps as Record<string, unknown>;
    const tls = (apps.tls ?? {}) as {
      automation?: { policies?: Array<Record<string, unknown>> };
    };

    // Catch-all (no subjects) must be last — Caddy uses first-match-wins.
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

    this.setAppliedId(providerId);
    return { ok: true as const };
  }

  delete(providerId: string) {
    this.db.delete(dnsProviders).where(eq(dnsProviders.id, providerId)).run();
    if (this.getAppliedId() === providerId) this.setAppliedId("");
  }

  private decryptValues(configJson: string): Record<string, string> {
    try {
      // Prefer encrypted payload; fall back to plain JSON for older rows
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

  // Strip noisy undici / Admin API wrappers for the floating bar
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
