import { desc, eq } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import type { AuditService } from "../audit/log.js";
import {
  ensureTlsPolicyForMode,
  isCertMode,
  type CertMode,
} from "../caddy/acme.js";
import type { CaddyClient } from "../caddy/client.js";
import {
  listSiteSummaries,
  removeHostRoute,
  summarizeConfigDiff,
  syncAutomaticHttpsSkip,
  syncHttpsPolicyFromSites,
  upsertHostRoute,
} from "../caddy/config.js";
import type { SettingsStore } from "../config/settings.js";
import { siteOidcSecretKey } from "../config/settings.js";
import type { AppDb } from "../db/client.js";
import { configSnapshots, sitesMeta } from "../db/schema.js";
import type { PocketIdClient } from "../pocketid/client.js";
import {
  buildForwardAuthHandlers,
  buildPlainProxyHandlers,
  buildRedirectHandlers,
  FORWARD_AUTH_CLAIM_HEADERS,
  forwardAuthCallbackUrl,
  normalizeCustomHeaders,
  normalizeRedirectStatusCode,
  normalizeRedirectUrl,
  normalizeRootRedirect,
  withRootRedirect,
  type CustomHeader,
  type ProtectMode,
} from "../security/caddySecurity.js";

export type { CertMode };

export type AuthMode = "none" | "app_oidc" | "forward_auth";
export type SiteKind = "proxy" | "redirect";

export type SiteProxyOptions = {
  sslEnabled?: boolean;
  enabled?: boolean;
  websockets?: boolean;
  forceSsl?: boolean;
  hsts?: boolean;
};

export type CreateSiteInput = {
  hostname: string;
  /** Optional display name (also used for Pocket ID OIDC client name) */
  name?: string;
  /** Icon / logo URLs (selfh.st or custom); synced to Pocket ID OIDC client */
  iconUrl?: string;
  darkIconUrl?: string;
  /** proxy (default) or host-level redirect */
  kind?: SiteKind;
  /** Required for proxy sites */
  upstream?: string;
  /** Required for redirect sites */
  redirectUrl?: string;
  redirectPreservePath?: boolean;
  redirectStatusCode?: number;
  authMode?: AuthMode;
  protectMode?: ProtectMode;
  pathPatterns?: string[];
  allowedGroupIds?: string[];
  bootstrapOidc?: boolean;
  oidcCallbackURLs?: string[];
  /** @deprecated prefer site name; still honored as OIDC name override */
  oidcClientName?: string;
  /** Use an existing Pocket ID OIDC client (forward auth / app OIDC). */
  pocketIdClientId?: string;
  /** Force minting a new client secret even if one is already stored. */
  rotateClientSecret?: boolean;
  /** Redirect `/` to this path (e.g. `/admin` for Pi-hole). */
  rootRedirect?: string;
  /** Upstream request headers (values may use Caddy placeholders). */
  customHeaders?: CustomHeader[];
  /** Opt-in auth-gated header dump at /.pocket-caddy/headers (forward auth). */
  headerDebugEnabled?: boolean;
  /** How TLS is obtained / reused for this hostname */
  certMode?: CertMode;
  /** Subjects for a chosen existing TLS automation policy */
  certSubjects?: string[];
  /** DNS-01 provider module config when issuing new_host / new_wildcard */
  dnsProvider?: Record<string, unknown> | null;
  acmeEmail?: string | null;
} & SiteProxyOptions;

export type UpdateSiteInput = {
  hostname?: string;
  name?: string;
  iconUrl?: string;
  darkIconUrl?: string;
  kind?: SiteKind;
  upstream?: string;
  redirectUrl?: string;
  redirectPreservePath?: boolean;
  redirectStatusCode?: number;
  authMode?: AuthMode;
  protectMode?: ProtectMode;
  pathPatterns?: string[];
  allowedGroupIds?: string[];
  bootstrapOidc?: boolean;
  oidcCallbackURLs?: string[];
  oidcClientName?: string;
  pocketIdClientId?: string;
  rotateClientSecret?: boolean;
  rootRedirect?: string;
  customHeaders?: CustomHeader[];
  headerDebugEnabled?: boolean;
  certMode?: CertMode;
  certSubjects?: string[];
  dnsProvider?: Record<string, unknown> | null;
  acmeEmail?: string | null;
} & SiteProxyOptions;

export type SiteMetaView = {
  id: string;
  hostname: string;
  name: string;
  iconUrl: string;
  darkIconUrl: string;
  kind: SiteKind;
  upstream: string;
  redirectUrl: string;
  redirectPreservePath: boolean;
  redirectStatusCode: number;
  authMode: AuthMode;
  protectMode: ProtectMode;
  pathPatterns: string[];
  pocketIdClientId: string | null;
  allowedGroups: string[];
  caddyRouteId: string | null;
  sslEnabled: boolean;
  certMode: CertMode;
  certSubjects: string[];
  enabled: boolean;
  websockets: boolean;
  forceSsl: boolean;
  hsts: boolean;
  rootRedirect: string;
  customHeaders: CustomHeader[];
  headerDebugEnabled: boolean;
  /** forward_auth without a linked Pocket ID OIDC client */
  needsOidcProvisioning: boolean;
  updatedAt: Date | null;
};

/** Pocket ID client names are capped at 50 chars. */
export function siteOidcClientName(opts: {
  name?: string | null;
  oidcClientName?: string | null;
  hostname: string;
  authMode: AuthMode;
}): string {
  const custom = opts.oidcClientName?.trim() || opts.name?.trim() || "";

  if (custom) return custom.slice(0, 50);
  if (opts.authMode === "forward_auth") {
    return `Forward ${opts.hostname}`.slice(0, 50);
  }

  if (opts.authMode === "app_oidc") {
    return `App ${opts.hostname}`.slice(0, 50);
  }

  return opts.hostname.slice(0, 50);
}

function bool(v: boolean | null | undefined, fallback: boolean): boolean {
  if (v === null || v === undefined) return fallback;

  return Boolean(v);
}

export class SitesService {
  constructor(
    private db: AppDb,
    private audit: AuditService,
  ) {}

  listMeta(): SiteMetaView[] {
    return this.db
      .select()
      .from(sitesMeta)
      .all()
      .map((r) => this.mapMeta(r));
  }

  getMeta(id: string): SiteMetaView | null {
    const row = this.db
      .select()
      .from(sitesMeta)
      .where(eq(sitesMeta.id, id))
      .get();

    return row ? this.mapMeta(row) : null;
  }

  private mapMeta(r: typeof sitesMeta.$inferSelect): SiteMetaView {
    const authMode = r.authMode as AuthMode;
    const kind = (r.kind === "redirect" ? "redirect" : "proxy") as SiteKind;
    const certModeRaw = (r as { certMode?: string }).certMode || "new_host";
    const certMode: CertMode = isCertMode(certModeRaw)
      ? certModeRaw
      : "new_host";

    let certSubjects: string[] = [];
    try {
      const parsed = JSON.parse(
        (r as { certSubjectsJson?: string }).certSubjectsJson || "[]",
      );

      certSubjects = Array.isArray(parsed)
        ? parsed.map((s) => String(s)).filter(Boolean)
        : [];
    } catch {
      certSubjects = [];
    }

    return {
      id: r.id,
      hostname: r.hostname,
      name: r.name || "",
      iconUrl: r.iconUrl || "",
      darkIconUrl: r.darkIconUrl || "",
      kind,
      upstream: r.upstream || "",
      redirectUrl: r.redirectUrl || "",
      redirectPreservePath: bool(r.redirectPreservePath, true),
      redirectStatusCode: Number(r.redirectStatusCode) || 302,
      authMode,
      protectMode: (r.protectMode ?? "all") as ProtectMode,
      pathPatterns: JSON.parse(r.pathPatternsJson || "[]") as string[],
      pocketIdClientId: r.pocketIdClientId,
      allowedGroups: JSON.parse(r.allowedGroupsJson || "[]") as string[],
      caddyRouteId: r.caddyRouteId,
      sslEnabled: bool(r.sslEnabled, true),
      certMode,
      certSubjects,
      enabled: bool(r.enabled, true),
      websockets: bool(r.websockets, true),
      forceSsl: bool(r.forceSsl, true),
      hsts: bool(r.hsts, false),
      rootRedirect: r.rootRedirect || "",
      customHeaders: parseCustomHeadersJson(r.customHeadersJson),
      headerDebugEnabled: bool(
        (r as { headerDebugEnabled?: boolean }).headerDebugEnabled,
        false,
      ),
      needsOidcProvisioning: authMode === "forward_auth" && !r.pocketIdClientId,
      updatedAt: r.updatedAt,
    };
  }

  async listCombined(caddy: CaddyClient | null) {
    const config = caddy ? await caddy.getConfig().catch(() => null) : null;
    return { offline: !config, sites: this.combineSites(config ?? {}) };
  }

  private combineSites(config: Record<string, unknown>) {
    const fromCaddy = listSiteSummaries(config);
    const meta = this.listMeta();
    const byId = new Map(meta.map((m) => [m.id, m]));
    const byHost = new Map(meta.map((m) => [m.hostname, m]));
    const claimed = new Set<string>();

    const managed = meta.map((m) => {
      claimed.add(m.id);
      claimed.add(m.hostname);
      const caddySite =
        fromCaddy.find((s) => s.id === m.id) ||
        fromCaddy.find((s) => s.hosts.includes(m.hostname));

      return {
        id: m.id,
        hosts: caddySite?.hosts?.length ? caddySite.hosts : [m.hostname],
        handlers: caddySite?.handlers ?? [],
        meta: m,
      };
    });

    const unmanaged = fromCaddy
      .filter((s) => {
        if (s.id && (byId.has(s.id) || claimed.has(s.id))) return false;
        if (s.hosts.some((h) => byHost.has(h) || claimed.has(h))) return false;

        return true;
      })
      .map((s) => ({ ...s, meta: null }));

    const label = (s: {
      hosts: string[];
      meta: { hostname?: string } | null;
    }) => (s.meta?.hostname || s.hosts[0] || "").toLowerCase();

    return [...managed, ...unmanaged].sort((a, b) =>
      label(a).localeCompare(label(b)),
    );
  }

  async createSite(opts: {
    caddy: CaddyClient;
    pocketId?: PocketIdClient | null;
    pocketIdIssuer?: string;
    settings?: SettingsStore;
    input: CreateSiteInput;
    actor?: string;
  }) {
    const siteId = `site_${randomBytes(6).toString("hex")}`;
    const input = opts.input;
    const kind: SiteKind = input.kind === "redirect" ? "redirect" : "proxy";
    const siteName = (input.name ?? "").trim();
    const iconUrl = (input.iconUrl ?? "").trim();
    const darkIconUrl = (input.darkIconUrl ?? "").trim();
    const flags = normalizeFlags(input);
    const rootRedirect =
      kind === "redirect" ? "" : normalizeRootRedirect(input.rootRedirect);

    const customHeaders =
      kind === "redirect" ? [] : normalizeCustomHeaders(input.customHeaders);

    const authMode: AuthMode =
      kind === "redirect" ? "none" : (input.authMode ?? "none");

    const headerDebugEnabled =
      kind === "proxy" &&
      authMode === "forward_auth" &&
      Boolean(input.headerDebugEnabled);

    const upstream = kind === "redirect" ? "" : (input.upstream ?? "").trim();

    if (kind === "proxy" && !upstream) {
      throw new Error("Upstream is required for proxy sites");
    }

    const redirectUrl =
      kind === "redirect" ? normalizeRedirectUrl(input.redirectUrl) : "";

    const redirectPreservePath = input.redirectPreservePath !== false;
    const redirectStatusCode =
      kind === "redirect"
        ? normalizeRedirectStatusCode(input.redirectStatusCode ?? 302)
        : 302;

    let pocketIdClientId: string | null = null;
    let createdOidcSecret: string | null = null;
    let handlers: unknown[] =
      kind === "redirect"
        ? buildRedirectHandlers({
            redirectUrl,
            preservePath: redirectPreservePath,
            statusCode: redirectStatusCode,
            enabled: flags.enabled,
            hsts: flags.hsts,
          })
        : withRootRedirect(
            buildPlainProxyHandlers({
              upstream,
              ...flags,
              customHeaders,
            }),
            rootRedirect,
          );

    const oidcName = siteOidcClientName({
      name: siteName,
      oidcClientName: input.oidcClientName,
      hostname: input.hostname,
      authMode,
    });

    if (kind === "proxy" && authMode === "app_oidc" && input.bootstrapOidc) {
      if (!opts.pocketId) {
        throw new Error("Pocket ID is required to bootstrap an OIDC client");
      }

      const callbacks = input.oidcCallbackURLs?.length
        ? input.oidcCallbackURLs
        : [`https://${input.hostname}/oauth/callback`];

      const client = await opts.pocketId.createOidcClient({
        name: oidcName,
        callbackURLs: callbacks,
        launchURL: `https://${input.hostname}`,
        ...(iconUrl ? { logoUrl: iconUrl } : {}),
        ...(darkIconUrl ? { darkLogoUrl: darkIconUrl } : {}),
      });

      pocketIdClientId = client.id;
      if (client.createdSecret?.secret) {
        createdOidcSecret = client.createdSecret.secret;
      } else {
        const secret = await opts.pocketId.createClientSecret(client.id);
        createdOidcSecret = secret.secret;
      }

      opts.settings?.setSecret(siteOidcSecretKey(siteId), createdOidcSecret);
      if (input.allowedGroupIds?.length) {
        await opts.pocketId.updateAllowedGroups(
          client.id,
          input.allowedGroupIds,
        );
      }
    }

    if (kind === "proxy" && authMode === "forward_auth") {
      if (!opts.pocketId || !opts.pocketIdIssuer) {
        throw new Error("Pocket ID is required for forward auth");
      }

      const resolved = await resolveForwardAuthClient({
        pocketId: opts.pocketId,
        settings: opts.settings,
        siteId,
        hostname: input.hostname,
        clientName: oidcName,
        existingClientId: input.pocketIdClientId,
        rotateSecret: true,
      });

      pocketIdClientId = resolved.clientId;
      const clientSecret = resolved.clientSecret;
      if (input.allowedGroupIds?.length) {
        await opts.pocketId.updateAllowedGroups(
          resolved.clientId,
          input.allowedGroupIds,
        );
      }

      if (iconUrl || darkIconUrl || input.pocketIdClientId) {
        await syncSiteOidcLogos({
          pocketId: opts.pocketId,
          clientId: resolved.clientId,
          iconUrl,
          darkIconUrl,
        });
      }

      if (flags.enabled) {
        const built = buildForwardAuthHandlers({
          siteId,
          hostname: input.hostname,
          upstream,
          pocketIdIssuer: opts.pocketIdIssuer,
          clientId: resolved.clientId,
          clientSecret,
          protectMode: input.protectMode ?? "all",
          pathPatterns: input.pathPatterns ?? [],
          customHeaders,
          rootRedirect,
          headerDebugEnabled,
        });

        handlers = withRootRedirect(built.routeHandlers, rootRedirect);

        const before = await opts.caddy.getConfig();
        this.snapshot(before, `before create ${input.hostname}`, opts.actor);
        let after = upsertHostRoute(before, {
          id: siteId,
          hostname: input.hostname,
          upstream,
          handlers,
          sslEnabled: flags.sslEnabled,
          forceSsl: flags.forceSsl,
        });

        after = mergeSecurityGlobal(after, built.globalSecurity);
        const certApplied = this.applyCertModeToConfig(after, {
          hostname: input.hostname,
          sslEnabled: flags.sslEnabled,
          certMode: input.certMode,
          certSubjects: input.certSubjects,
          dnsProvider: input.dnsProvider,
          acmeEmail: input.acmeEmail,
        });

        after = certApplied.config;
        after = this.applyHttpsPolicy(after);
        const diff = summarizeConfigDiff(before, after);
        await opts.caddy.loadConfig(after);
        this.saveMeta({
          id: siteId,
          hostname: input.hostname,
          name: siteName,
          iconUrl,
          darkIconUrl,
          kind,
          upstream,
          redirectUrl,
          redirectPreservePath,
          redirectStatusCode,
          authMode,
          protectMode: input.protectMode ?? "all",
          pathPatterns: input.pathPatterns ?? [],
          pocketIdClientId,
          allowedGroups: input.allowedGroupIds ?? [],
          caddyRouteId: siteId,
          rootRedirect,
          customHeaders,
          headerDebugEnabled,
          certMode: certApplied.certMode,
          certSubjects: certApplied.certSubjects,
          ...flags,
        });

        this.audit.record(
          "site.create",
          { hostname: input.hostname, authMode, kind, siteId },
          opts.actor,
        );

        return {
          siteId,
          pocketIdClientId,
          oidcClientSecret: createdOidcSecret,
          diff,
        };
      }
    }

    const before = await opts.caddy.getConfig();
    this.snapshot(before, `before create ${input.hostname}`, opts.actor);
    let after = upsertHostRoute(before, {
      id: siteId,
      hostname: input.hostname,
      upstream: kind === "redirect" ? "127.0.0.1:9" : upstream,
      handlers,
      sslEnabled: flags.sslEnabled,
      forceSsl: flags.forceSsl,
    });

    const certApplied = this.applyCertModeToConfig(after, {
      hostname: input.hostname,
      sslEnabled: flags.sslEnabled,
      certMode: input.certMode,
      certSubjects: input.certSubjects,
      dnsProvider: input.dnsProvider,
      acmeEmail: input.acmeEmail,
    });

    after = certApplied.config;
    after = this.applyHttpsPolicy(after);
    const diff = summarizeConfigDiff(before, after);
    await opts.caddy.loadConfig(after);
    this.saveMeta({
      id: siteId,
      hostname: input.hostname,
      name: siteName,
      iconUrl,
      darkIconUrl,
      kind,
      upstream,
      redirectUrl,
      redirectPreservePath,
      redirectStatusCode,
      authMode,
      certMode: certApplied.certMode,
      certSubjects: certApplied.certSubjects,
      protectMode: kind === "redirect" ? "all" : (input.protectMode ?? "all"),
      pathPatterns: kind === "redirect" ? [] : (input.pathPatterns ?? []),
      pocketIdClientId,
      allowedGroups: kind === "redirect" ? [] : (input.allowedGroupIds ?? []),
      caddyRouteId: siteId,
      rootRedirect,
      customHeaders,
      headerDebugEnabled,
      ...flags,
    });

    this.audit.record(
      "site.create",
      { hostname: input.hostname, authMode, kind, siteId },
      opts.actor,
    );

    return {
      siteId,
      pocketIdClientId,
      oidcClientSecret: createdOidcSecret,
      diff,
    };
  }

  /**
   * Batch-create sites with a single Caddy config load (NPM import).
   * Optionally maps Authentik-detected hosts to forward_auth and provisions OIDC.
   */
  async importPlainSites(opts: {
    caddy: CaddyClient;
    inputs: Array<
      CreateSiteInput & {
        authentikForwardAuth?: boolean;
      }
    >;
    skipExisting?: boolean;
    /** Mark Authentik hosts as forward_auth */
    mapAuthentikToForwardAuth?: boolean;
    /** Find/create Pocket ID OIDC clients for those forward_auth hosts */
    autoProvisionForwardAuthOidc?: boolean;
    pocketId?: PocketIdClient | null;
    pocketIdIssuer?: string;
    settings?: SettingsStore;
    actor?: string;
  }): Promise<{
    imported: Array<{
      siteId: string;
      hostname: string;
      upstream: string;
      authMode: AuthMode;
      needsOidcProvisioning: boolean;
      oidcMatched?: boolean;
      oidcCreated?: boolean;
    }>;
    skipped: Array<{ hostname: string; reason: string }>;
    needsOidcProvisioning: number;
  }> {
    const existing = new Set(
      this.listMeta().map((m) => m.hostname.trim().toLowerCase()),
    );

    const imported: Array<{
      siteId: string;
      hostname: string;
      upstream: string;
      authMode: AuthMode;
      needsOidcProvisioning: boolean;
      oidcMatched?: boolean;
      oidcCreated?: boolean;
    }> = [];

    const skipped: Array<{ hostname: string; reason: string }> = [];
    const toCreate: Array<{
      siteId: string;
      input: CreateSiteInput & { authentikForwardAuth?: boolean };
      flags: ReturnType<typeof normalizeFlags>;
      authMode: AuthMode;
      pocketIdClientId: string | null;
      clientSecret: string | null;
      oidcMatched?: boolean;
      oidcCreated?: boolean;
    }> = [];

    const mapAuth = Boolean(opts.mapAuthentikToForwardAuth);
    const autoOidc = Boolean(opts.autoProvisionForwardAuthOidc);
    let oidcClients: Awaited<
      ReturnType<PocketIdClient["listOidcClients"]>
    > | null = null;

    for (const input of opts.inputs) {
      const hostname = input.hostname.trim().toLowerCase();
      const kind: SiteKind = input.kind === "redirect" ? "redirect" : "proxy";
      if (!hostname) {
        skipped.push({
          hostname: input.hostname || "(empty)",
          reason: "Missing hostname",
        });

        continue;
      }

      if (kind === "proxy" && !(input.upstream ?? "").trim()) {
        skipped.push({
          hostname: input.hostname || "(empty)",
          reason: "Missing hostname or upstream",
        });

        continue;
      }

      if (kind === "redirect") {
        try {
          normalizeRedirectUrl(input.redirectUrl);
          normalizeRedirectStatusCode(input.redirectStatusCode ?? 302);
        } catch (err) {
          skipped.push({
            hostname,
            reason: err instanceof Error ? err.message : String(err),
          });

          continue;
        }
      }

      if (opts.skipExisting !== false && existing.has(hostname)) {
        skipped.push({ hostname, reason: "Hostname already exists" });
        continue;
      }

      if (toCreate.some((c) => c.input.hostname === hostname)) {
        skipped.push({ hostname, reason: "Duplicate in import batch" });
        continue;
      }

      const siteId = `site_${randomBytes(6).toString("hex")}`;
      const flags = normalizeFlags(input);
      const wantsForward =
        kind === "proxy" && mapAuth && Boolean(input.authentikForwardAuth);

      let authMode: AuthMode = wantsForward ? "forward_auth" : "none";
      let pocketIdClientId: string | null = null;
      let clientSecret: string | null = null;
      let oidcMatched = false;
      let oidcCreated = false;

      if (wantsForward && autoOidc) {
        if (!opts.pocketId || !opts.pocketIdIssuer) {
          skipped.push({
            hostname,
            reason: "Pocket ID required to auto-provision forward auth OIDC",
          });

          continue;
        }

        if (!oidcClients) {
          oidcClients = await opts.pocketId.listOidcClients();
        }

        const matched = findOidcClientForHostname(oidcClients, hostname);
        if (matched) {
          const resolved = await resolveForwardAuthClient({
            pocketId: opts.pocketId,
            settings: opts.settings,
            siteId,
            hostname,
            existingClientId: matched.id,
            rotateSecret: true,
          });

          pocketIdClientId = resolved.clientId;
          clientSecret = resolved.clientSecret;
          oidcMatched = true;
        } else {
          const resolved = await resolveForwardAuthClient({
            pocketId: opts.pocketId,
            settings: opts.settings,
            siteId,
            hostname,
            rotateSecret: true,
          });

          pocketIdClientId = resolved.clientId;
          clientSecret = resolved.clientSecret;
          oidcCreated = true;
          oidcClients = [
            ...oidcClients,
            {
              id: resolved.clientId,
              name: `Forward ${hostname}`,
              callbackURLs: [],
            },
          ];
        }
      }

      toCreate.push({
        siteId,
        input: {
          ...input,
          hostname,
          kind,
          authMode,
          upstream: kind === "redirect" ? "" : input.upstream,
        },
        flags,
        authMode,
        pocketIdClientId,
        clientSecret,
        oidcMatched,
        oidcCreated,
      });

      existing.add(hostname);
    }

    if (!toCreate.length) {
      return { imported, skipped, needsOidcProvisioning: 0 };
    }

    const before = await opts.caddy.getConfig();
    this.snapshot(
      before,
      `before npm import (${toCreate.length} sites)`,
      opts.actor,
    );

    let after = before as Record<string, unknown>;

    for (const item of toCreate) {
      const kind: SiteKind =
        item.input.kind === "redirect" ? "redirect" : "proxy";

      const rootRedirect =
        kind === "redirect"
          ? ""
          : normalizeRootRedirect(item.input.rootRedirect);

      // Authentik-imported forward_auth sites get X-Forwarded-* identity headers
      // (NPM may only have had X-authentik-* detection, not parsed header lines).
      const rawHeaders =
        kind === "redirect"
          ? []
          : item.input.customHeaders?.length
            ? item.input.customHeaders
            : item.authMode === "forward_auth"
              ? FORWARD_AUTH_CLAIM_HEADERS
              : [];

      const customHeaders = normalizeCustomHeaders(rawHeaders);
      let handlers: unknown[];

      if (kind === "redirect") {
        handlers = buildRedirectHandlers({
          redirectUrl: normalizeRedirectUrl(item.input.redirectUrl),
          preservePath: item.input.redirectPreservePath !== false,
          statusCode: normalizeRedirectStatusCode(
            item.input.redirectStatusCode ?? 302,
          ),
          enabled: item.flags.enabled,
          hsts: item.flags.hsts,
        });
      } else {
        handlers = buildPlainProxyHandlers({
          upstream: item.input.upstream ?? "",
          ...item.flags,
          customHeaders,
        });

        if (
          item.flags.enabled &&
          item.authMode === "forward_auth" &&
          item.pocketIdClientId &&
          item.clientSecret &&
          opts.pocketIdIssuer
        ) {
          const built = buildForwardAuthHandlers({
            siteId: item.siteId,
            hostname: item.input.hostname,
            upstream: item.input.upstream ?? "",
            pocketIdIssuer: opts.pocketIdIssuer,
            clientId: item.pocketIdClientId,
            clientSecret: item.clientSecret,
            protectMode: "all",
            pathPatterns: [],
            customHeaders,
            rootRedirect,
          });

          handlers = built.routeHandlers;
          after = mergeSecurityGlobal(after, built.globalSecurity);
        }

        handlers = withRootRedirect(handlers, rootRedirect);
      }

      after = upsertHostRoute(after, {
        id: item.siteId,
        hostname: item.input.hostname,
        upstream:
          kind === "redirect" ? "127.0.0.1:9" : (item.input.upstream ?? ""),
        handlers,
        sslEnabled: item.flags.sslEnabled,
        forceSsl: item.flags.forceSsl,
      });

      // Keep meta headers in sync with what we actually applied
      item.input.customHeaders = customHeaders;
    }

    after = this.applyHttpsPolicy(after);
    await opts.caddy.loadConfig(after);

    let needsOidcProvisioning = 0;
    for (const item of toCreate) {
      const needsOidc =
        item.authMode === "forward_auth" && !item.pocketIdClientId;

      if (needsOidc) needsOidcProvisioning += 1;
      const kind: SiteKind =
        item.input.kind === "redirect" ? "redirect" : "proxy";

      this.saveMeta({
        id: item.siteId,
        hostname: item.input.hostname,
        name: (item.input.name ?? "").trim(),
        iconUrl: (item.input.iconUrl ?? "").trim(),
        darkIconUrl: (item.input.darkIconUrl ?? "").trim(),
        kind,
        upstream: kind === "redirect" ? "" : (item.input.upstream ?? ""),
        redirectUrl:
          kind === "redirect"
            ? normalizeRedirectUrl(item.input.redirectUrl)
            : "",
        redirectPreservePath: item.input.redirectPreservePath !== false,
        redirectStatusCode:
          kind === "redirect"
            ? normalizeRedirectStatusCode(item.input.redirectStatusCode ?? 302)
            : 302,
        authMode: item.authMode,
        protectMode: "all",
        pathPatterns: [],
        pocketIdClientId: item.pocketIdClientId,
        allowedGroups: [],
        caddyRouteId: item.siteId,
        rootRedirect:
          kind === "redirect"
            ? ""
            : normalizeRootRedirect(item.input.rootRedirect),
        customHeaders: normalizeCustomHeaders(item.input.customHeaders),
        ...item.flags,
      });

      imported.push({
        siteId: item.siteId,
        hostname: item.input.hostname,
        upstream: kind === "redirect" ? "" : (item.input.upstream ?? ""),
        authMode: item.authMode,
        needsOidcProvisioning: needsOidc,
        oidcMatched: item.oidcMatched,
        oidcCreated: item.oidcCreated,
      });
    }

    this.audit.record(
      "sites.import_npm",
      {
        imported: imported.length,
        skipped: skipped.length,
        needsOidcProvisioning,
        hostnames: imported.map((i) => i.hostname),
      },
      opts.actor,
    );

    return { imported, skipped, needsOidcProvisioning };
  }

  async updateSite(opts: {
    caddy: CaddyClient;
    siteId: string;
    input: UpdateSiteInput;
    pocketId?: PocketIdClient | null;
    pocketIdIssuer?: string;
    settings?: SettingsStore;
    actor?: string;
  }) {
    const existing = this.getMeta(opts.siteId);
    if (!existing) throw new Error("Site not found");

    const hostname = opts.input.hostname?.trim() || existing.hostname;
    const siteName =
      opts.input.name !== undefined
        ? opts.input.name.trim()
        : existing.name || "";

    const iconUrl =
      opts.input.iconUrl !== undefined
        ? opts.input.iconUrl.trim()
        : existing.iconUrl || "";

    const darkIconUrl =
      opts.input.darkIconUrl !== undefined
        ? opts.input.darkIconUrl.trim()
        : existing.darkIconUrl || "";

    const iconChanged =
      opts.input.iconUrl !== undefined || opts.input.darkIconUrl !== undefined;

    const flags = normalizeFlags({
      sslEnabled: opts.input.sslEnabled ?? existing.sslEnabled,
      enabled: opts.input.enabled ?? existing.enabled,
      websockets: opts.input.websockets ?? existing.websockets,
      forceSsl: opts.input.forceSsl ?? existing.forceSsl,
      hsts: opts.input.hsts ?? existing.hsts,
    });

    const kind: SiteKind =
      opts.input.kind === "redirect" || opts.input.kind === "proxy"
        ? opts.input.kind
        : existing.kind;

    const authMode: AuthMode =
      kind === "redirect" ? "none" : (opts.input.authMode ?? existing.authMode);

    const protectMode =
      kind === "redirect"
        ? "all"
        : (opts.input.protectMode ?? existing.protectMode);

    const pathPatterns =
      kind === "redirect"
        ? []
        : (opts.input.pathPatterns ?? existing.pathPatterns);

    const allowedGroups =
      kind === "redirect"
        ? []
        : (opts.input.allowedGroupIds ?? existing.allowedGroups);

    const rootRedirect =
      kind === "redirect"
        ? ""
        : opts.input.rootRedirect !== undefined
          ? normalizeRootRedirect(opts.input.rootRedirect)
          : normalizeRootRedirect(existing.rootRedirect);

    const customHeaders =
      kind === "redirect"
        ? []
        : opts.input.customHeaders !== undefined
          ? normalizeCustomHeaders(opts.input.customHeaders)
          : normalizeCustomHeaders(existing.customHeaders);

    const headerDebugEnabled =
      kind === "proxy" &&
      authMode === "forward_auth" &&
      (opts.input.headerDebugEnabled !== undefined
        ? Boolean(opts.input.headerDebugEnabled)
        : existing.headerDebugEnabled);

    const redirectUrl =
      kind === "redirect"
        ? normalizeRedirectUrl(
            opts.input.redirectUrl !== undefined
              ? opts.input.redirectUrl
              : existing.redirectUrl,
          )
        : "";

    const redirectPreservePath =
      opts.input.redirectPreservePath !== undefined
        ? Boolean(opts.input.redirectPreservePath)
        : existing.redirectPreservePath !== false;

    const redirectStatusCode =
      kind === "redirect"
        ? normalizeRedirectStatusCode(
            opts.input.redirectStatusCode !== undefined
              ? opts.input.redirectStatusCode
              : existing.redirectStatusCode,
          )
        : 302;

    let pocketIdClientId =
      kind === "redirect" ? null : existing.pocketIdClientId;

    let createdOidcSecret: string | null = null;
    const oidcName = siteOidcClientName({
      name: siteName,
      oidcClientName: opts.input.oidcClientName,
      hostname,
      authMode,
    });

    const before = await opts.caddy.getConfig();
    let upstream =
      kind === "redirect"
        ? ""
        : opts.input.upstream?.trim() || existing.upstream;

    if (kind === "proxy" && !upstream) {
      upstream =
        findUpstreamDial(
          before,
          existing.caddyRouteId || existing.id,
          existing.hostname,
        ) || "";
    }

    // Disabling does not need a dial; enabling/rebuilding a live proxy does.
    if (kind === "proxy" && !upstream && flags.enabled) {
      throw new Error(
        "Upstream is required — open Manage and set the upstream, then try again.",
      );
    }

    const dial =
      kind === "redirect" ? "127.0.0.1:9" : upstream || "127.0.0.1:9";

    let handlers: unknown[];
    let securityGlobal: Record<string, unknown> | null = null;

    if (kind === "redirect") {
      handlers = buildRedirectHandlers({
        redirectUrl,
        preservePath: redirectPreservePath,
        statusCode: redirectStatusCode,
        enabled: flags.enabled,
        hsts: flags.hsts,
      });
    } else {
      handlers = buildPlainProxyHandlers({
        upstream: dial,
        ...flags,
        customHeaders,
      });
    }

    if (kind === "proxy" && flags.enabled && authMode === "forward_auth") {
      if (!opts.pocketId || !opts.pocketIdIssuer) {
        throw new Error("Pocket ID is required for forward auth");
      }

      const selectedClientId =
        opts.input.pocketIdClientId !== undefined
          ? opts.input.pocketIdClientId.trim() || undefined
          : existing.pocketIdClientId || undefined;

      const clientChanged =
        Boolean(selectedClientId) &&
        selectedClientId !== (existing.pocketIdClientId || undefined);

      const resolved = await resolveForwardAuthClient({
        pocketId: opts.pocketId,
        settings: opts.settings,
        siteId: existing.id,
        hostname,
        clientName: oidcName,
        existingClientId: selectedClientId,
        storedSecret:
          opts.settings?.getSecret(siteOidcSecretKey(existing.id)) ||
          extractForwardAuthClientSecret(before, existing.id),
        rotateSecret:
          Boolean(opts.input.rotateClientSecret) ||
          clientChanged ||
          !selectedClientId,
      });

      pocketIdClientId = resolved.clientId;
      const clientSecret = resolved.clientSecret;

      if (opts.input.allowedGroupIds !== undefined) {
        await opts.pocketId.updateAllowedGroups(
          pocketIdClientId,
          allowedGroups,
        );
      }

      const built = buildForwardAuthHandlers({
        siteId: existing.id,
        hostname,
        upstream: dial,
        pocketIdIssuer: opts.pocketIdIssuer,
        clientId: pocketIdClientId,
        clientSecret,
        protectMode,
        pathPatterns,
        customHeaders,
        rootRedirect,
        headerDebugEnabled,
      });

      handlers = built.routeHandlers;
      securityGlobal = built.globalSecurity;
    } else if (authMode === "app_oidc") {
      if (opts.input.bootstrapOidc && !pocketIdClientId && opts.pocketId) {
        const callbacks = opts.input.oidcCallbackURLs?.length
          ? opts.input.oidcCallbackURLs
          : [`https://${hostname}/oauth/callback`];

        const client = await opts.pocketId.createOidcClient({
          name: oidcName,
          callbackURLs: callbacks,
          launchURL: `https://${hostname}`,
          ...(iconUrl ? { logoUrl: iconUrl } : {}),
          ...(darkIconUrl ? { darkLogoUrl: darkIconUrl } : {}),
        });

        pocketIdClientId = client.id;
        createdOidcSecret =
          client.createdSecret?.secret ||
          (await opts.pocketId.createClientSecret(client.id)).secret;

        opts.settings?.setSecret(
          siteOidcSecretKey(existing.id),
          createdOidcSecret,
        );
      } else if (pocketIdClientId && opts.pocketId) {
        await opts.pocketId.syncOidcClientName(
          pocketIdClientId,
          oidcName,
          `https://${hostname}`,
        );
      }

      if (
        opts.input.allowedGroupIds !== undefined &&
        pocketIdClientId &&
        opts.pocketId
      ) {
        await opts.pocketId.updateAllowedGroups(
          pocketIdClientId,
          allowedGroups,
        );
      }

      handlers = buildPlainProxyHandlers({
        upstream: dial,
        ...flags,
        customHeaders,
      });
    } else if (
      opts.input.allowedGroupIds !== undefined &&
      pocketIdClientId &&
      opts.pocketId
    ) {
      await opts.pocketId.updateAllowedGroups(pocketIdClientId, allowedGroups);
    }

    if (
      authMode !== "forward_auth" &&
      authMode !== "app_oidc" &&
      pocketIdClientId &&
      opts.pocketId
    ) {
      await opts.pocketId.syncOidcClientName(
        pocketIdClientId,
        oidcName,
        `https://${hostname}`,
      );
    }

    const oidcClientChanged =
      Boolean(pocketIdClientId) &&
      pocketIdClientId !== existing.pocketIdClientId;

    if (
      pocketIdClientId &&
      opts.pocketId &&
      (iconChanged || oidcClientChanged)
    ) {
      await syncSiteOidcLogos({
        pocketId: opts.pocketId,
        clientId: pocketIdClientId,
        iconUrl,
        darkIconUrl,
        // Force push when attaching a different OIDC client
        previousIconUrl: oidcClientChanged ? undefined : existing.iconUrl,
        previousDarkIconUrl: oidcClientChanged
          ? undefined
          : existing.darkIconUrl,
      });
    }

    handlers = withRootRedirect(handlers, rootRedirect);

    this.snapshot(before, `before update ${hostname}`, opts.actor);

    // Remove old hostname SSL skip / redirect if hostname changed
    let after = before;
    if (hostname !== existing.hostname) {
      after = removeHostRoute(after, existing.caddyRouteId || existing.id);

      after = removeHostRoute(after, `${existing.id}__force_ssl`);
      after = syncAutomaticHttpsSkip(after, existing.hostname, true);
    }

    after = upsertHostRoute(after, {
      id: existing.caddyRouteId || existing.id,
      hostname,
      upstream: dial,
      handlers,
      sslEnabled: flags.sslEnabled,
      forceSsl: flags.forceSsl,
    });

    if (securityGlobal) {
      after = mergeSecurityGlobal(after, securityGlobal);
    }

    // Certificate changes are explicit (edit cert card / create). Routine saves
    // omit certMode so we do not re-issue or flip TLS policies on every update.
    let certMode: CertMode =
      existing.certMode && isCertMode(existing.certMode)
        ? existing.certMode
        : ("new_host" as CertMode);

    let certSubjects = Array.isArray(existing.certSubjects)
      ? existing.certSubjects
      : [];

    if (opts.input.certMode !== undefined) {
      const certApplied = this.applyCertModeToConfig(after, {
        hostname,
        sslEnabled: flags.sslEnabled,
        certMode: opts.input.certMode,
        certSubjects:
          opts.input.certSubjects !== undefined
            ? opts.input.certSubjects
            : existing.certSubjects,
        dnsProvider: opts.input.dnsProvider,
        acmeEmail: opts.input.acmeEmail,
      });

      after = certApplied.config;
      certMode = certApplied.certMode;
      certSubjects = certApplied.certSubjects;
    } else if (!flags.sslEnabled) {
      certSubjects = [];
    }

    // Persist meta first so policy uses new values (backfill upstream when found)
    this.saveMeta({
      id: existing.id,
      hostname,
      name: siteName,
      iconUrl,
      darkIconUrl,
      kind,
      upstream: kind === "redirect" ? "" : upstream || existing.upstream,
      redirectUrl,
      redirectPreservePath,
      redirectStatusCode,
      authMode,
      protectMode,
      pathPatterns,
      pocketIdClientId,
      allowedGroups,
      caddyRouteId: existing.caddyRouteId || existing.id,
      rootRedirect,
      customHeaders,
      headerDebugEnabled,
      certMode,
      certSubjects,
      ...flags,
    });

    after = this.applyHttpsPolicy(after);
    const diff = summarizeConfigDiff(before, after);
    await opts.caddy.loadConfig(after);
    this.audit.record(
      "site.update",
      { siteId: existing.id, hostname, authMode, kind },
      opts.actor,
    );

    return {
      siteId: existing.id,
      diff,
      meta: this.getMeta(existing.id),
      oidcClientSecret: createdOidcSecret,
    };
  }

  async deleteSite(opts: {
    caddy: CaddyClient;
    siteId: string;
    actor?: string;
  }) {
    const meta = this.getMeta(opts.siteId);
    const before = await opts.caddy.getConfig();
    this.snapshot(before, `before delete ${opts.siteId}`, opts.actor);
    let after = removeHostRoute(
      before,
      meta?.caddyRouteId || meta?.hostname || opts.siteId,
    );

    after = removeHostRoute(after, `${opts.siteId}__force_ssl`);
    if (meta?.hostname) {
      after = syncAutomaticHttpsSkip(after, meta.hostname, true);
    }

    this.db.delete(sitesMeta).where(eq(sitesMeta.id, opts.siteId)).run();
    after = this.applyHttpsPolicy(after);
    await opts.caddy.loadConfig(after);
    this.audit.record("site.delete", { siteId: opts.siteId }, opts.actor);
  }

  /** Dev helper: remove every managed site in one Caddy reload. */
  async deleteAllSites(opts: {
    caddy: CaddyClient;
    actor?: string;
  }): Promise<{ deleted: number; hostnames: string[] }> {
    const all = this.listMeta();
    if (!all.length) return { deleted: 0, hostnames: [] };

    const before = await opts.caddy.getConfig();
    this.snapshot(
      before,
      `before delete all sites (${all.length})`,
      opts.actor,
    );

    let after = before as Record<string, unknown>;
    const hostnames: string[] = [];

    for (const meta of all) {
      hostnames.push(meta.hostname);
      after = removeHostRoute(
        after,
        meta.caddyRouteId || meta.hostname || meta.id,
      );

      after = removeHostRoute(after, `${meta.id}__force_ssl`);
      if (meta.hostname) {
        after = syncAutomaticHttpsSkip(after, meta.hostname, true);
      }

      this.db.delete(sitesMeta).where(eq(sitesMeta.id, meta.id)).run();
    }

    after = this.applyHttpsPolicy(after);
    await opts.caddy.loadConfig(after);
    this.audit.record(
      "sites.delete_all",
      { deleted: hostnames.length, hostnames },
      opts.actor,
    );

    return { deleted: hostnames.length, hostnames };
  }

  async rollback(opts: {
    caddy: CaddyClient;
    snapshotId: number;
    actor?: string;
  }) {
    const snap = this.db
      .select()
      .from(configSnapshots)
      .where(eq(configSnapshots.id, opts.snapshotId))
      .get();

    if (!snap) throw new Error("Snapshot not found");

    const current = await opts.caddy.getConfig();
    this.snapshot(
      current,
      `before rollback to #${opts.snapshotId}`,
      opts.actor,
    );

    await opts.caddy.loadConfig(JSON.parse(snap.configJson));
    this.audit.record(
      "config.rollback",
      { snapshotId: opts.snapshotId },
      opts.actor,
    );
  }

  latestSnapshot() {
    const row = this.db
      .select()
      .from(configSnapshots)
      .orderBy(desc(configSnapshots.id))
      .limit(1)
      .get();

    if (!row) return null;

    return {
      id: row.id,
      createdAt: row.createdAt,
      config: JSON.parse(row.configJson),
    };
  }

  listSnapshots(limit = 20) {
    return this.db
      .select()
      .from(configSnapshots)
      .all()
      .sort((a, b) => b.id - a.id)
      .slice(0, limit)
      .map((s) => ({
        id: s.id,
        label: s.label,
        createdAt: s.createdAt,
        createdBy: s.createdBy,
      }));
  }

  private applyHttpsPolicy(config: Record<string, unknown>) {
    return syncHttpsPolicyFromSites(
      config,
      this.listMeta().map((m) => ({
        hostname: m.hostname,
        sslEnabled: m.sslEnabled,
        forceSsl: m.forceSsl,
        enabled: m.enabled,
      })),
    );
  }

  /**
   * Register / refresh a plain reverse-proxy site (e.g. Pocket ID bootstrap).
   * Idempotent on `siteId` so re-running provision updates hostname/upstream
   * instead of leaving orphan unmanaged routes.
   */
  rememberPlainProxy(meta: {
    siteId: string;
    hostname: string;
    upstream: string;
    name?: string;
    certMode?: CertMode;
    certSubjects?: string[];
  }) {
    this.saveMeta({
      id: meta.siteId,
      hostname: meta.hostname.trim().toLowerCase(),
      name: meta.name?.trim() || "Pocket ID",
      upstream: meta.upstream.trim(),
      authMode: "none",
      protectMode: "all",
      pathPatterns: [],
      pocketIdClientId: null,
      allowedGroups: [],
      caddyRouteId: meta.siteId,
      sslEnabled: true,
      certMode: meta.certMode ?? "new_host",
      certSubjects: meta.certSubjects ?? [],
      enabled: true,
      websockets: true,
      forceSsl: true,
      hsts: false,
    });
  }

  /**
   * Apply cert mode to Caddy TLS automation when SSL is enabled.
   * Returns subjects stored for the site meta row.
   */
  applyCertModeToConfig(
    config: Record<string, unknown>,
    opts: {
      hostname: string;
      sslEnabled: boolean;
      certMode?: CertMode | null;
      certSubjects?: string[] | null;
      dnsProvider?: Record<string, unknown> | null;
      acmeEmail?: string | null;
    },
  ): {
    config: Record<string, unknown>;
    certMode: CertMode;
    certSubjects: string[];
  } {
    const certMode: CertMode =
      opts.certMode && isCertMode(opts.certMode) ? opts.certMode : "new_host";

    if (!opts.sslEnabled) {
      return { config, certMode, certSubjects: [] };
    }

    const result = ensureTlsPolicyForMode(config, {
      hostname: opts.hostname,
      mode: certMode,
      dnsProvider: opts.dnsProvider,
      email: opts.acmeEmail,
      certSubjects: opts.certSubjects,
    });

    return {
      config: result.config,
      certMode: result.mode,
      certSubjects: result.subjects,
    };
  }

  private snapshot(config: unknown, label: string, createdBy?: string) {
    this.db
      .insert(configSnapshots)
      .values({
        label,
        configJson: JSON.stringify(config),
        createdAt: new Date(),
        createdBy: createdBy ?? null,
      })
      .run();
  }

  private saveMeta(meta: {
    id: string;
    hostname: string;
    name?: string;
    iconUrl?: string;
    darkIconUrl?: string;
    kind?: SiteKind;
    upstream: string;
    redirectUrl?: string;
    redirectPreservePath?: boolean;
    redirectStatusCode?: number;
    authMode: AuthMode;
    protectMode: ProtectMode;
    pathPatterns: string[];
    pocketIdClientId: string | null;
    allowedGroups: string[];
    caddyRouteId: string;
    sslEnabled: boolean;
    certMode?: CertMode;
    certSubjects?: string[];
    enabled: boolean;
    websockets: boolean;
    forceSsl: boolean;
    hsts: boolean;
    rootRedirect?: string;
    customHeaders?: CustomHeader[];
    headerDebugEnabled?: boolean;
  }) {
    const name = (meta.name ?? "").trim();
    const iconUrl = (meta.iconUrl ?? "").trim();
    const darkIconUrl = (meta.darkIconUrl ?? "").trim();
    const kind: SiteKind = meta.kind === "redirect" ? "redirect" : "proxy";
    const redirectUrl =
      kind === "redirect"
        ? normalizeRedirectUrl(meta.redirectUrl)
        : (meta.redirectUrl ?? "").trim();

    const redirectPreservePath = meta.redirectPreservePath !== false;
    const redirectStatusCode =
      kind === "redirect"
        ? normalizeRedirectStatusCode(meta.redirectStatusCode ?? 302)
        : Number(meta.redirectStatusCode) || 302;

    const rootRedirect = normalizeRootRedirect(meta.rootRedirect);
    const customHeaders = normalizeCustomHeaders(meta.customHeaders);
    const headerDebugEnabled =
      kind === "proxy" &&
      meta.authMode === "forward_auth" &&
      Boolean(meta.headerDebugEnabled);

    const certMode: CertMode =
      meta.certMode && isCertMode(meta.certMode) ? meta.certMode : "new_host";

    const certSubjects = Array.isArray(meta.certSubjects)
      ? meta.certSubjects.map((s) => String(s).trim()).filter(Boolean)
      : [];

    const certSubjectsJson = JSON.stringify(certSubjects);

    this.db
      .insert(sitesMeta)
      .values({
        id: meta.id,
        hostname: meta.hostname,
        name,
        iconUrl,
        darkIconUrl,
        kind,
        upstream: meta.upstream,
        redirectUrl,
        redirectPreservePath,
        redirectStatusCode,
        authMode: meta.authMode,
        protectMode: meta.protectMode,
        pathPatternsJson: JSON.stringify(meta.pathPatterns),
        pocketIdClientId: meta.pocketIdClientId,
        allowedGroupsJson: JSON.stringify(meta.allowedGroups),
        caddyRouteId: meta.caddyRouteId,
        sslEnabled: meta.sslEnabled,
        certMode,
        certSubjectsJson,
        enabled: meta.enabled,
        websockets: meta.websockets,
        forceSsl: meta.forceSsl,
        hsts: meta.hsts,
        rootRedirect,
        customHeadersJson: JSON.stringify(customHeaders),
        headerDebugEnabled,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: sitesMeta.id,
        set: {
          hostname: meta.hostname,
          name,
          iconUrl,
          darkIconUrl,
          kind,
          upstream: meta.upstream,
          redirectUrl,
          redirectPreservePath,
          redirectStatusCode,
          authMode: meta.authMode,
          protectMode: meta.protectMode,
          pathPatternsJson: JSON.stringify(meta.pathPatterns),
          pocketIdClientId: meta.pocketIdClientId,
          allowedGroupsJson: JSON.stringify(meta.allowedGroups),
          caddyRouteId: meta.caddyRouteId,
          sslEnabled: meta.sslEnabled,
          certMode,
          certSubjectsJson,
          enabled: meta.enabled,
          websockets: meta.websockets,
          forceSsl: meta.forceSsl,
          hsts: meta.hsts,
          rootRedirect,
          customHeadersJson: JSON.stringify(customHeaders),
          headerDebugEnabled,
          updatedAt: new Date(),
        },
      })
      .run();
  }
}

function parseCustomHeadersJson(
  raw: string | null | undefined,
): CustomHeader[] {
  try {
    return normalizeCustomHeaders(JSON.parse(raw || "[]"));
  } catch {
    return [];
  }
}

async function syncSiteOidcLogos(opts: {
  pocketId: PocketIdClient;
  clientId: string;
  iconUrl: string;
  darkIconUrl: string;
  previousIconUrl?: string;
  previousDarkIconUrl?: string;
}): Promise<void> {
  const iconUrl = opts.iconUrl.trim();
  const darkIconUrl = opts.darkIconUrl.trim();
  const prevIcon = (opts.previousIconUrl ?? "").trim();
  const prevDark = (opts.previousDarkIconUrl ?? "").trim();
  if (iconUrl === prevIcon && darkIconUrl === prevDark) return;

  await opts.pocketId.syncOidcClientLogos(opts.clientId, {
    logoUrl: iconUrl || null,
    darkLogoUrl: darkIconUrl || null,
  });
}

function normalizeFlags(input: SiteProxyOptions): {
  sslEnabled: boolean;
  enabled: boolean;
  websockets: boolean;
  forceSsl: boolean;
  hsts: boolean;
} {
  const sslEnabled = input.sslEnabled !== false;
  return {
    sslEnabled,
    enabled: input.enabled !== false,
    websockets: input.websockets !== false,
    forceSsl: sslEnabled ? input.forceSsl !== false : false,
    hsts: sslEnabled ? Boolean(input.hsts) : false,
  };
}

function findRouteHandlers(
  config: Record<string, unknown>,
  siteId: string,
): unknown[] | null {
  const apps = (config.apps ?? {}) as Record<string, unknown>;
  const http = (apps.http ?? {}) as {
    servers?: Record<string, { routes?: unknown[] }>;
  };

  for (const server of Object.values(http.servers ?? {})) {
    for (const r of server.routes ?? []) {
      if (!r || typeof r !== "object") continue;

      const route = r as { "@id"?: string; handle?: unknown[] };
      if (route["@id"] === siteId && Array.isArray(route.handle)) {
        return route.handle;
      }
    }
  }

  return null;
}

function findUpstreamDial(
  config: Record<string, unknown>,
  siteId: string,
  hostname: string,
): string | null {
  const apps = (config.apps ?? {}) as Record<string, unknown>;
  const http = (apps.http ?? {}) as {
    servers?: Record<string, { routes?: unknown[] }>;
  };

  for (const server of Object.values(http.servers ?? {})) {
    for (const r of server.routes ?? []) {
      if (!r || typeof r !== "object") continue;

      const route = r as {
        "@id"?: string;
        match?: Array<{ host?: string[] }>;
        handle?: unknown[];
      };

      const idMatch = route["@id"] === siteId;
      const hostMatch = (route.match ?? []).some((m) =>
        m.host?.includes(hostname),
      );

      if (!idMatch && !hostMatch) continue;

      const dial = digDial(route.handle ?? []);
      if (dial) return dial;
    }
  }

  return null;
}

function digDial(handlers: unknown[]): string | null {
  for (const h of handlers) {
    if (!h || typeof h !== "object") continue;

    const obj = h as {
      handler?: string;
      upstreams?: Array<{ dial?: string }>;
      handle?: unknown[];
      routes?: Array<{ handle?: unknown[] }>;
    };

    if (obj.handler === "reverse_proxy" && obj.upstreams?.[0]?.dial) {
      return obj.upstreams[0].dial;
    }

    if (Array.isArray(obj.handle)) {
      const nested = digDial(obj.handle);
      if (nested) return nested;
    }

    if (Array.isArray(obj.routes)) {
      for (const r of obj.routes) {
        const nested = digDial(r.handle ?? []);
        if (nested) return nested;
      }
    }
  }

  return null;
}

function findOidcClientForHostname(
  clients: Array<{
    id: string;
    name: string;
    callbackURLs?: string[] | null;
  }>,
  hostname: string,
): { id: string; name: string } | null {
  const host = hostname.toLowerCase();
  for (const c of clients) {
    const name = (c.name || "").toLowerCase();
    if (name.includes(host) || name.includes(`forward ${host}`)) {
      return c;
    }

    for (const url of c.callbackURLs ?? []) {
      const u = url.toLowerCase();
      if (
        u.includes(`://${host}/`) ||
        u.includes(`://${host}?`) ||
        u.endsWith(`://${host}`) ||
        u.includes(`${host}/caddy-security`) ||
        u.includes(`${host}/oauth`)
      ) {
        return c;
      }
    }
  }

  return null;
}

async function resolveForwardAuthClient(opts: {
  pocketId: PocketIdClient;
  settings?: SettingsStore;
  siteId: string;
  hostname: string;
  /** Pocket ID OIDC client display name (defaults to Forward {hostname}). */
  clientName?: string;
  /** When set, reuse this Pocket ID client instead of creating one. */
  existingClientId?: string;
  storedSecret?: string | null;
  /** Always mint a new secret (needed when attaching an existing client). */
  rotateSecret?: boolean;
}): Promise<{ clientId: string; clientSecret: string }> {
  const realm = `pocketid_${opts.siteId.replace(/[^a-zA-Z0-9_]/g, "_")}`;
  const callback = forwardAuthCallbackUrl(opts.hostname, realm);
  const secretKey = siteOidcSecretKey(opts.siteId);
  const clientName = (
    opts.clientName?.trim() || `Forward ${opts.hostname}`
  ).slice(0, 50);

  const launchURL = `https://${opts.hostname}`;
  let clientId = opts.existingClientId?.trim() || "";
  if (!clientId) {
    const created = await opts.pocketId.createOidcClient({
      name: clientName,
      callbackURLs: [callback],
      launchURL,
    });

    clientId = created.id;
    const secret =
      created.createdSecret?.secret ||
      (await opts.pocketId.createClientSecret(clientId)).secret;

    opts.settings?.setSecret(secretKey, secret);
    return { clientId, clientSecret: secret };
  }

  await opts.pocketId.ensureCallbackUrl(
    clientId,
    callback,
    launchURL,
    clientName,
  );

  if (!opts.rotateSecret && opts.storedSecret) {
    return { clientId, clientSecret: opts.storedSecret };
  }

  const minted = await opts.pocketId.createClientSecret(clientId);
  opts.settings?.setSecret(secretKey, minted.secret);
  return { clientId, clientSecret: minted.secret };
}

function extractForwardAuthClientSecret(
  config: Record<string, unknown>,
  siteId: string,
): string | null {
  const realmNeedle = `pocketid_${siteId.replace(/[^a-zA-Z0-9_]/g, "_")}`;
  const apps = (config.apps ?? {}) as Record<string, unknown>;
  const security = (apps.security ?? {}) as Record<string, unknown>;
  const cfg = (security.config ?? security) as Record<string, unknown>;
  const providers = (cfg.identity_providers as unknown[]) || [];

  for (const p of providers) {
    if (!p || typeof p !== "object") continue;

    const row = p as {
      name?: string;
      params?: { realm?: string; client_secret?: string };
      realm?: string;
      client_secret?: string;
    };

    const realm = row.params?.realm ?? row.realm;
    const secret = row.params?.client_secret ?? row.client_secret;
    if (realm === realmNeedle && secret) return secret;
  }

  return null;
}

function mergeSecurityGlobal(
  config: Record<string, unknown>,
  securityGlobal: Record<string, unknown>,
): Record<string, unknown> {
  const clone = JSON.parse(JSON.stringify(config)) as Record<string, unknown>;
  if (!clone.apps || typeof clone.apps !== "object") clone.apps = {};
  const apps = clone.apps as Record<string, unknown>;
  const existing = (apps.security ?? {}) as Record<string, unknown>;
  const existingCfg = (existing.config ?? {}) as Record<string, unknown>;
  const incomingCfg = (securityGlobal.config ?? securityGlobal) as Record<
    string,
    unknown
  >;

  const arrayKeys = [
    "identity_providers",
    "authentication_portals",
    "authorization_policies",
  ] as const;

  const nextCfg: Record<string, unknown> = { ...existingCfg };
  for (const key of arrayKeys) {
    nextCfg[key] = upsertNamedObjects(
      (existingCfg[key] as unknown[]) || [],
      (incomingCfg[key] as unknown[]) || [],
    );
  }

  apps.security = {
    ...existing,
    ...securityGlobal,
    config: nextCfg,
  };

  return clone;
}

function upsertNamedObjects(
  existing: unknown[],
  incoming: unknown[],
): unknown[] {
  const out = [...existing];
  for (const item of incoming) {
    if (!item || typeof item !== "object") {
      out.push(item);
      continue;
    }

    const name = (item as { name?: string }).name;
    if (!name) {
      out.push(item);
      continue;
    }

    const idx = out.findIndex(
      (x) =>
        x && typeof x === "object" && (x as { name?: string }).name === name,
    );

    if (idx >= 0) out[idx] = item;
    else out.push(item);
  }

  return out;
}
