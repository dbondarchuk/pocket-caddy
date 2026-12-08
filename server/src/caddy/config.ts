/**
 * Helpers for surgically updating Caddy JSON without destroying unknown fields.
 */

export type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

export function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function getByPath(obj: unknown, path: string): unknown {
  const parts = path.split("/").filter(Boolean);
  let cur: unknown = obj;
  for (const part of parts) {
    if (cur == null || typeof cur !== "object") return undefined;

    cur = (cur as Record<string, unknown>)[part];
  }

  return cur;
}

export function setByPath(
  obj: Record<string, unknown>,
  path: string,
  value: unknown,
): Record<string, unknown> {
  const clone = deepClone(obj);
  const parts = path.split("/").filter(Boolean);
  let cur: Record<string, unknown> = clone;
  for (let i = 0; i < parts.length - 1; i++) {
    const p = parts[i];
    if (cur[p] == null || typeof cur[p] !== "object") {
      cur[p] = {};
    }

    cur = cur[p] as Record<string, unknown>;
  }

  cur[parts[parts.length - 1]] = value;
  return clone;
}

export function findHttpServers(
  config: Record<string, unknown>,
): Record<string, { routes?: unknown[]; listen?: string[] }> {
  const apps = (config.apps ?? {}) as Record<string, unknown>;
  const http = (apps.http ?? {}) as {
    servers?: Record<string, { routes?: unknown[]; listen?: string[] }>;
  };

  return http.servers ?? {};
}

export function ensureHttpServer(
  config: Record<string, unknown>,
  serverName = "srv0",
): Record<string, unknown> {
  const clone = deepClone(config);
  if (!clone.apps || typeof clone.apps !== "object") clone.apps = {};
  const apps = clone.apps as Record<string, unknown>;
  if (!apps.http || typeof apps.http !== "object") apps.http = {};
  const http = apps.http as Record<string, unknown>;
  if (!http.servers || typeof http.servers !== "object") http.servers = {};
  const servers = http.servers as Record<string, unknown>;
  if (!servers[serverName]) {
    servers[serverName] = { listen: [":443", ":80"], routes: [] };
  }

  return clone;
}

export type SiteRouteInput = {
  id: string;
  hostname: string;
  upstream: string;
  handlers?: unknown[];
  /** When false, skip automatic HTTPS for this hostname */
  sslEnabled?: boolean;
  /** When false with SSL on, do not HTTP→HTTPS redirect this host */
  forceSsl?: boolean;
};

export type SiteHttpsPolicy = {
  hostname: string;
  sslEnabled: boolean;
  forceSsl: boolean;
  enabled: boolean;
};

export function upsertHostRoute(
  config: Record<string, unknown>,
  site: SiteRouteInput,
  serverName = "srv0",
): Record<string, unknown> {
  let next = ensureHttpServer(config, serverName);
  const servers = findHttpServers(next);
  const server = servers[serverName];
  let routes = Array.isArray(server.routes) ? [...server.routes] : [];

  // Drop previous managed HTTPS-redirect helper for this site
  routes = routes.filter(
    (r) =>
      !(
        r &&
        typeof r === "object" &&
        (r as { "@id"?: string })["@id"] === `${site.id}__force_ssl`
      ),
  );

  const route = {
    "@id": site.id,
    match: [{ host: [site.hostname] }],
    handle: site.handlers?.length
      ? site.handlers
      : [
          (() => {
            const handler: Record<string, unknown> = {
              handler: "reverse_proxy",
              upstreams: [{ dial: normalizeDial(site.upstream) }],
            };

            if (/^\s*https:\/\//i.test(site.upstream)) {
              handler.transport = {
                protocol: "http",
                tls: { insecure_skip_verify: true },
              };
            }

            return handler;
          })(),
        ],
    terminal: true,
  };

  const idx = routes.findIndex(
    (r) =>
      r &&
      typeof r === "object" &&
      ((r as { "@id"?: string })["@id"] === site.id ||
        hostMatches(r, site.hostname)),
  );

  if (idx >= 0) {
    const existing = routes[idx] as Record<string, unknown>;
    routes[idx] = {
      ...existing,
      ...route,
      match: route.match,
      handle: route.handle,
    };
  } else {
    routes.push(route);
  }

  // Explicit HTTP→HTTPS redirect when force SSL is on (used when server has
  // disable_redirects because some other host needs HTTP without redirect).
  // Exclude ACME HTTP-01 paths — redirecting them breaks certificate issuance.
  if (site.sslEnabled !== false && site.forceSsl !== false) {
    routes.unshift({
      "@id": `${site.id}__force_ssl`,
      match: [
        {
          host: [site.hostname],
          protocol: "http",
          not: [{ path: ["/.well-known/acme-challenge/*"] }],
        },
      ],
      handle: [
        {
          handler: "static_response",
          status_code: 301,
          headers: {
            Location: ["https://{http.request.host}{http.request.uri}"],
          },
        },
      ],
      terminal: true,
    });
  }

  next = setByPath(
    next,
    `apps/http/servers/${serverName}/routes`,
    routes,
  ) as Record<string, unknown>;

  next = syncAutomaticHttpsSkip(
    next,
    site.hostname,
    site.sslEnabled !== false,
    serverName,
  );

  return next;
}

/**
 * Keep apps.http.servers.<name>.automatic_https in sync with per-site SSL.
 * Uses disable_redirects + explicit redirect routes so Force SSL can be per-site.
 */
export function syncAutomaticHttpsSkip(
  config: Record<string, unknown>,
  hostname: string,
  sslEnabled: boolean,
  serverName = "srv0",
): Record<string, unknown> {
  let next = ensureHttpServer(config, serverName);
  const apps = next.apps as Record<string, unknown>;
  const http = apps.http as Record<string, unknown>;
  if ("automatic_https" in http) delete http.automatic_https;

  const servers = http.servers as Record<
    string,
    {
      routes?: unknown[];
      listen?: string[];
      automatic_https?: {
        skip?: string[];
        disable?: boolean;
        disable_redirects?: boolean;
      };
    }
  >;

  const server = servers[serverName] ?? { listen: [":443", ":80"], routes: [] };
  const skip = new Set(server.automatic_https?.skip ?? []);
  if (sslEnabled) skip.delete(hostname);
  else skip.add(hostname);

  servers[serverName] = {
    ...server,
    automatic_https: {
      ...(server.automatic_https ?? {}),
      // Pocket-Caddy owns redirects via __force_ssl routes for Force SSL sites.
      disable_redirects: true,
      skip: [...skip],
    },
  };

  http.servers = servers;
  return next;
}

/** Recompute skip list from all managed sites (call after create/update/delete). */
export function syncHttpsPolicyFromSites(
  config: Record<string, unknown>,
  sites: SiteHttpsPolicy[],
  serverName = "srv0",
): Record<string, unknown> {
  let next = ensureHttpServer(config, serverName);
  const apps = next.apps as Record<string, unknown>;
  const http = apps.http as Record<string, unknown>;
  if ("automatic_https" in http) delete http.automatic_https;

  const servers = http.servers as Record<
    string,
    {
      routes?: unknown[];
      listen?: string[];
      automatic_https?: {
        skip?: string[];
        disable_redirects?: boolean;
      };
    }
  >;

  const server = servers[serverName] ?? { listen: [":443", ":80"], routes: [] };
  const skip = sites.filter((s) => !s.sslEnabled).map((s) => s.hostname);

  servers[serverName] = {
    ...server,
    automatic_https: {
      ...(server.automatic_https ?? {}),
      disable_redirects: true,
      skip,
    },
  };

  http.servers = servers;
  return next;
}

export function removeHostRoute(
  config: Record<string, unknown>,
  siteIdOrHostname: string,
  serverName = "srv0",
): Record<string, unknown> {
  const servers = findHttpServers(config);
  const server = servers[serverName];
  if (!server) return config;

  const routes = (server.routes ?? []).filter((r) => {
    if (!r || typeof r !== "object") return true;

    const obj = r as { "@id"?: string };
    if (obj["@id"] === siteIdOrHostname) return false;
    if (obj["@id"] === `${siteIdOrHostname}__force_ssl`) return false;
    if (hostMatches(r, siteIdOrHostname)) return false;

    return true;
  });

  return setByPath(
    config,
    `apps/http/servers/${serverName}/routes`,
    routes,
  ) as Record<string, unknown>;
}

function hostMatches(route: unknown, hostname: string): boolean {
  if (!route || typeof route !== "object") return false;

  const match = (route as { match?: Array<{ host?: string[] }> }).match;
  if (!Array.isArray(match)) return false;

  return match.some((m) => m.host?.includes(hostname));
}

export function normalizeDial(upstream: string): string {
  try {
    if (upstream.includes("://")) {
      const u = new URL(upstream);
      const port =
        u.port ||
        (u.protocol === "https:" ? "443" : u.protocol === "http:" ? "80" : "");

      return port ? `${u.hostname}:${port}` : u.hostname;
    }
  } catch {
    /* fall through */
  }

  return upstream.replace(/^https?:\/\//, "");
}

export function summarizeConfigDiff(
  before: unknown,
  after: unknown,
): { changed: boolean; beforePretty: string; afterPretty: string } {
  const beforePretty = JSON.stringify(before, null, 2);
  const afterPretty = JSON.stringify(after, null, 2);
  return {
    changed: beforePretty !== afterPretty,
    beforePretty,
    afterPretty,
  };
}

/**
 * Set `email` on every ACME issuer in TLS automation and admin identity.
 * Returns whether anything changed.
 */
export function setAcmeEmailInConfig(
  config: Record<string, unknown>,
  email: string,
): { config: Record<string, unknown>; changed: boolean } {
  const next = deepClone(config);
  const trimmed = email.trim();
  let changed = false;

  const patchIssuers = (issuers: unknown): unknown => {
    if (!Array.isArray(issuers)) return issuers;

    return issuers.map((issuer) => {
      if (!issuer || typeof issuer !== "object") return issuer;

      const row = issuer as Record<string, unknown>;
      if (row.module !== "acme") return issuer;

      if (trimmed) {
        if (row.email !== trimmed) {
          changed = true;
          return { ...row, email: trimmed };
        }
      } else if (row.email !== undefined) {
        changed = true;
        const { email: _drop, ...rest } = row;
        return rest;
      }

      return issuer;
    });
  };

  const apps = (next.apps ?? {}) as Record<string, unknown>;
  const tls = (apps.tls ?? {}) as {
    automation?: { policies?: Array<Record<string, unknown>> };
  };

  if (Array.isArray(tls.automation?.policies)) {
    tls.automation = {
      ...tls.automation,
      policies: tls.automation.policies.map((policy) => ({
        ...policy,
        issuers: patchIssuers(policy.issuers),
      })),
    };

    apps.tls = tls;
    next.apps = apps;
  }

  const admin = (next.admin ?? {}) as {
    identity?: { issuers?: unknown[] };
  };

  if (admin.identity?.issuers) {
    admin.identity = {
      ...admin.identity,
      issuers: patchIssuers(admin.identity.issuers) as unknown[],
    };

    next.admin = admin;
  }

  return { config: next, changed };
}

export function countSites(config: Record<string, unknown>): number {
  const servers = Object.values(findHttpServers(config));
  let n = 0;
  for (const s of servers) {
    for (const r of s.routes ?? []) {
      if (r && typeof r === "object" && (r as { match?: unknown }).match) n++;
    }
  }

  return n;
}

export function listSiteSummaries(config: Record<string, unknown>) {
  const out: Array<{
    id: string | null;
    hosts: string[];
    handlers: string[];
  }> = [];

  for (const server of Object.values(findHttpServers(config))) {
    for (const r of server.routes ?? []) {
      if (!r || typeof r !== "object") continue;

      const route = r as {
        "@id"?: string;
        match?: Array<{ host?: string[]; protocol?: string }>;
        handle?: Array<{ handler?: string }>;
      };

      // Internal HTTP→HTTPS helpers — not user-facing sites
      if (route["@id"]?.endsWith("__force_ssl")) continue;

      const hosts = (route.match ?? []).flatMap((m) => m.host ?? []);
      const handlers = (route.handle ?? [])
        .map((h) => h.handler)
        .filter(Boolean) as string[];

      out.push({
        id: route["@id"] ?? null,
        hosts,
        handlers,
      });
    }
  }

  return out;
}
