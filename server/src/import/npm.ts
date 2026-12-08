import Database from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { CreateSiteInput } from "../sites/service.js";

export type NpmImportSite = CreateSiteInput & {
  npmProxyHostId?: number;
  npmRedirectionHostId?: number;
  sourceDomains: string[];
  /** NPM advanced_config looked like Authentik nginx forward auth */
  authentikForwardAuth: boolean;
};

export type NpmImportWarning = {
  kind:
    | "access_list"
    | "custom_locations"
    | "stream"
    | "dead_host"
    | "parse"
    | "authentik";
  message: string;
  npmId?: number;
};

export type NpmImportPreview = {
  sites: NpmImportSite[];
  warnings: NpmImportWarning[];
  summary: {
    proxyHosts: number;
    sites: number;
    skippedDeleted: number;
    redirections: number;
    streams: number;
    deadHosts: number;
    authentikForwardAuth: number;
  };
};

type ProxyHostRow = {
  id: number;
  is_deleted: number;
  domain_names: string;
  forward_host: string;
  forward_port: number;
  forward_scheme: string;
  certificate_id: number;
  ssl_forced: number;
  allow_websocket_upgrade: number;
  enabled: number;
  hsts_enabled: number;
  locations: string | null;
  access_list_id: number;
  advanced_config: string | null;
};

type RedirectionHostRow = {
  id: number;
  is_deleted: number;
  domain_names: string;
  forward_domain_name: string;
  forward_scheme: string;
  forward_http_code: number;
  preserve_path: number;
  certificate_id: number;
  ssl_forced: number;
  enabled: number;
};

/** Build absolute redirect URL from NPM redirection_host fields. */
export function buildNpmRedirectUrl(
  scheme: string,
  forwardDomain: string,
  opts?: { sslForced?: boolean; hasCert?: boolean },
): string {
  const domain = forwardDomain.trim().replace(/\/+$/, "");
  if (!domain) {
    throw new Error("Redirect forward domain is empty");
  }

  // Already absolute
  if (/^https?:\/\//i.test(domain)) {
    return domain;
  }

  let proto = (scheme || "https").toLowerCase().trim();
  if (proto === "$scheme" || proto === "auto" || !proto) {
    // NPM $scheme → https when SSL forced / cert present, else https (safe default)
    proto = opts?.sslForced || opts?.hasCert ? "https" : "https";
  }

  if (proto !== "http" && proto !== "https") {
    proto = "https";
  }

  return `${proto}://${domain}`;
}

function parseJsonArray(raw: string | null | undefined): unknown[] {
  if (!raw) return [];

  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function parseDomainNames(raw: string): string[] {
  return parseJsonArray(raw)
    .map((d) => String(d).trim().toLowerCase())
    .filter(Boolean);
}

export function buildNpmUpstream(
  scheme: string,
  host: string,
  port: number,
): string {
  const cleanHost = host.trim();
  const cleanScheme = (scheme || "http").toLowerCase();
  if (cleanScheme === "https") {
    return `https://${cleanHost}:${port}`;
  }

  return `${cleanHost}:${port}`;
}

/**
 * Detect Authentik nginx forward-auth snippets commonly pasted into NPM
 * "Custom Nginx Configuration" / advanced_config.
 */
export function detectsAuthentikForwardAuth(
  advancedConfig: string | null | undefined,
): boolean {
  const cfg = advancedConfig ?? "";
  if (!cfg.trim()) return false;

  const lower = cfg.toLowerCase();
  if (
    !lower.includes("authentik") &&
    !lower.includes("outpost.goauthentik") &&
    !lower.includes("goauthentik")
  ) {
    return false;
  }

  return (
    /auth_request\s+\/outpost\.goauthentik\.io/i.test(cfg) ||
    /outpost\.goauthentik\.io\/auth\/nginx/i.test(cfg) ||
    (/auth_request/i.test(cfg) && /goauthentik|authentik/i.test(cfg)) ||
    /@goauthentik_proxy_signin/i.test(cfg) ||
    /x-authentik-/i.test(cfg)
  );
}

/**
 * Read an Nginx Proxy Manager SQLite database and map proxy hosts to
 * Pocket-Caddy site create inputs (one site per domain name).
 */
export function parseNpmSqlite(dbPath: string): NpmImportPreview {
  const db = new Database(dbPath, { readonly: true, fileMustExist: true });
  try {
    const tables = db
      .prepare(`SELECT name FROM sqlite_master WHERE type='table'`)
      .all() as Array<{ name: string }>;

    const names = new Set(tables.map((t) => t.name));
    if (!names.has("proxy_host")) {
      throw new Error(
        "Not an Nginx Proxy Manager database (missing proxy_host table)",
      );
    }

    const warnings: NpmImportWarning[] = [];
    const sites: NpmImportSite[] = [];

    const rows = db
      .prepare(
        `SELECT id, is_deleted, domain_names, forward_host, forward_port,
                forward_scheme, certificate_id, ssl_forced,
                allow_websocket_upgrade, enabled, hsts_enabled,
                locations, access_list_id, advanced_config
         FROM proxy_host`,
      )
      .all() as ProxyHostRow[];

    let skippedDeleted = 0;
    let proxyHostsActive = 0;
    let authentikForwardAuth = 0;
    for (const row of rows) {
      if (row.is_deleted) {
        skippedDeleted += 1;
        continue;
      }

      proxyHostsActive += 1;

      const domains = parseDomainNames(row.domain_names);
      if (!domains.length) {
        warnings.push({
          kind: "parse",
          npmId: row.id,
          message: `Proxy host #${row.id} has no domain names`,
        });

        continue;
      }

      if (row.access_list_id) {
        warnings.push({
          kind: "access_list",
          npmId: row.id,
          message: `${domains.join(", ")}: NPM access list #${row.access_list_id} is not imported (auth stays none unless Authentik is mapped)`,
        });
      }

      const locations = parseJsonArray(row.locations);
      if (locations.length) {
        warnings.push({
          kind: "custom_locations",
          npmId: row.id,
          message: `${domains.join(", ")}: ${locations.length} custom location(s) are not imported (root upstream only)`,
        });
      }

      const hasAuthentik = detectsAuthentikForwardAuth(row.advanced_config);
      if (hasAuthentik) {
        authentikForwardAuth += domains.length;
      }

      const upstream = buildNpmUpstream(
        row.forward_scheme,
        row.forward_host,
        row.forward_port,
      );

      const sslEnabled = Number(row.certificate_id) > 0;
      const forceSsl = sslEnabled && Boolean(row.ssl_forced);
      const hsts = sslEnabled && Boolean(row.hsts_enabled);

      for (const hostname of domains) {
        sites.push({
          npmProxyHostId: row.id,
          sourceDomains: domains,
          authentikForwardAuth: hasAuthentik,
          kind: "proxy",
          hostname,
          upstream,
          authMode: "none",
          sslEnabled,
          enabled: Boolean(row.enabled),
          websockets: Boolean(row.allow_websocket_upgrade),
          forceSsl,
          hsts,
        });
      }
    }

    if (authentikForwardAuth) {
      warnings.push({
        kind: "authentik",
        message: `${authentikForwardAuth} host(s) look like Authentik forward auth (NPM advanced config). Optionally map them to Pocket ID forward auth during import.`,
      });
    }

    let redirections = 0;
    if (names.has("redirection_host")) {
      const redirectRows = db
        .prepare(
          `SELECT id, is_deleted, domain_names, forward_domain_name,
                  forward_scheme, forward_http_code, preserve_path,
                  certificate_id, ssl_forced, enabled
           FROM redirection_host`,
        )
        .all() as RedirectionHostRow[];

      for (const row of redirectRows) {
        if (row.is_deleted) {
          skippedDeleted += 1;
          continue;
        }

        const domains = parseDomainNames(row.domain_names);
        if (!domains.length) {
          warnings.push({
            kind: "parse",
            npmId: row.id,
            message: `Redirection host #${row.id} has no domain names`,
          });

          continue;
        }

        const hasCert = Number(row.certificate_id) > 0;
        const sslForced = Boolean(row.ssl_forced);
        let redirectUrl: string;
        try {
          redirectUrl = buildNpmRedirectUrl(
            row.forward_scheme,
            row.forward_domain_name || "",
            { sslForced, hasCert },
          );
        } catch (err) {
          warnings.push({
            kind: "parse",
            npmId: row.id,
            message: `Redirection host #${row.id}: ${err instanceof Error ? err.message : String(err)}`,
          });

          continue;
        }

        const statusRaw = Number(row.forward_http_code) || 302;
        const redirectStatusCode = [301, 302, 307, 308].includes(statusRaw)
          ? statusRaw
          : 302;

        redirections += 1;
        for (const hostname of domains) {
          sites.push({
            npmRedirectionHostId: row.id,
            sourceDomains: domains,
            authentikForwardAuth: false,
            kind: "redirect",
            hostname,
            upstream: "",
            redirectUrl,
            redirectPreservePath: row.preserve_path !== 0,
            redirectStatusCode,
            authMode: "none",
            sslEnabled: hasCert,
            enabled: Boolean(row.enabled),
            websockets: false,
            forceSsl: hasCert && sslForced,
            hsts: false,
          });
        }
      }
    }

    const streams = names.has("stream")
      ? (
          db
            .prepare(`SELECT COUNT(*) AS c FROM stream WHERE is_deleted=0`)
            .get() as { c: number }
        ).c
      : 0;

    const deadHosts = names.has("dead_host")
      ? (
          db
            .prepare(`SELECT COUNT(*) AS c FROM dead_host WHERE is_deleted=0`)
            .get() as { c: number }
        ).c
      : 0;

    if (streams) {
      warnings.push({
        kind: "stream",
        message: `${streams} TCP/UDP stream(s) were skipped (not supported yet)`,
      });
    }

    if (deadHosts) {
      warnings.push({
        kind: "dead_host",
        message: `${deadHosts} 404/dead host(s) were skipped (not supported yet)`,
      });
    }

    return {
      sites,
      warnings,
      summary: {
        proxyHosts: proxyHostsActive,
        sites: sites.length,
        skippedDeleted,
        redirections,
        streams,
        deadHosts,
        authentikForwardAuth,
      },
    };
  } finally {
    db.close();
  }
}

/** Write buffer to a temp file, parse, then delete. */
export function parseNpmSqliteBuffer(buf: Buffer): NpmImportPreview {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pocket-caddy-npm-"));
  const file = path.join(dir, "database.sqlite");
  try {
    fs.writeFileSync(file, buf);
    return parseNpmSqlite(file);
  } finally {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}
