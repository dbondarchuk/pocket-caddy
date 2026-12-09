import { randomBytes } from "node:crypto";
import { normalizeDial } from "../caddy/config.js";

export type ProtectMode = "all" | "include" | "exclude";

/** Upstream request header (value may include Caddy placeholders). */
export type CustomHeader = { name: string; value: string };

/** Auth-gated JSON dump of proxied identity headers (opt-in per site). */
export const HEADER_DEBUG_PATH = "/.pocket-caddy/headers";

/**
 * Forward-auth identity headers for upstream apps (Frigate, etc.).
 * Values are `{http.auth.user.*}` placeholders in the UI; for forward auth we
 * convert them to authorization `inject header … from claim`.
 */
export const FORWARD_AUTH_CLAIM_HEADERS: CustomHeader[] = [
  { name: "X-Forwarded-User", value: "{http.auth.user.username}" },
  { name: "X-Forwarded-Groups", value: "{http.auth.user.groups}" },
  { name: "X-Forwarded-Email", value: "{http.auth.user.email}" },
  { name: "X-Forwarded-Name", value: "{http.auth.user.name}" },
];

/**
 * Legacy Authentik header names — still recognized when importing NPM configs
 * that set `proxy_set_header X-authentik-*`. Prefer FORWARD_AUTH_CLAIM_HEADERS
 * for new sites.
 */
export const AUTHENTIK_CLAIM_HEADERS: CustomHeader[] = [
  { name: "X-authentik-username", value: "{http.auth.user.username}" },
  { name: "X-authentik-groups", value: "{http.auth.user.groups}" },
  { name: "X-authentik-email", value: "{http.auth.user.email}" },
  { name: "X-authentik-name", value: "{http.auth.user.name}" },
  { name: "X-authentik-uid", value: "{http.auth.user.sub}" },
];

const AUTH_USER_PLACEHOLDER = /^\{http\.auth\.user\.([a-z0-9_|]+)\}$/i;

/** Map UI placeholders → authcrunch claim fields for `inject header`. */
function claimFieldFromPlaceholder(value: string): string | null {
  const m = value.trim().match(AUTH_USER_PLACEHOLDER);
  if (!m) return null;

  const key = m[1].toLowerCase();
  const map: Record<string, string> = {
    email: "email",
    name: "name",
    sub: "sub",
    id: "sub",
    // go-authcrunch extracts IdP `groups` from userinfo into portal `roles`
    // (and deletes userinfo.groups). Inject roles so Frigate / Homarr / etc.
    // get a comma-separated membership list. Includes authp/* portal roles.
    groups: "roles",
    roles: "roles",
    // Pocket ID username via userinfo
    username: "userinfo|preferred_username",
    preferred_username: "userinfo|preferred_username",
    realm: "realm",
    origin: "origin",
  };

  return map[key] ?? key;
}

export function splitCustomHeaders(headers: CustomHeader[] | undefined): {
  /** Injected by authorization policy from JWT claims */
  claimInjections: Array<{ header: string; field: string }>;
  /** Static (or non-claim) headers for reverse_proxy */
  proxyHeaders: CustomHeader[];
} {
  const claimInjections: Array<{ header: string; field: string }> = [];
  const proxyHeaders: CustomHeader[] = [];
  for (const h of normalizeCustomHeaders(headers)) {
    const field = claimFieldFromPlaceholder(h.value);
    if (field) {
      claimInjections.push({ header: h.name, field });
    } else {
      proxyHeaders.push(h);
    }
  }

  return { claimInjections, proxyHeaders };
}

export type ForwardAuthSiteInput = {
  siteId: string;
  hostname: string;
  upstream: string;
  pocketIdIssuer: string;
  clientId: string;
  clientSecret: string;
  protectMode: ProtectMode;
  pathPatterns: string[];
  /** Role name injected after successful auth; used in allow roles */
  roleName?: string;
  /** Shared JWT signing key; generated when omitted */
  jwtKey?: string;
  /** Extra upstream request headers (after authorize for forward auth) */
  customHeaders?: CustomHeader[];
  /** Optional post-login / portal home path (e.g. /admin) */
  rootRedirect?: string;
  /**
   * When true, expose HEADER_DEBUG_PATH after authorization so an authenticated
   * visitor can see claim/proxy headers Caddy would send upstream.
   */
  headerDebugEnabled?: boolean;
};

/**
 * Build caddy-security JSON for a site (greenpau/caddy-security current modules).
 * Handlers: http.handlers.authenticator + http.handlers.authorization
 * Portal mount: /caddy-security
 */
export function buildForwardAuthHandlers(input: ForwardAuthSiteInput): {
  globalSecurity: Record<string, unknown>;
  routeHandlers: unknown[];
  jwtKey: string;
} {
  const realm = `pocketid_${sanitizeId(input.siteId)}`;
  const portal = `portal_${sanitizeId(input.siteId)}`;
  const policy = `policy_${sanitizeId(input.siteId)}`;
  const provider = `idp_${sanitizeId(input.siteId)}`;
  const role = input.roleName ?? "authp/user";
  const issuer = input.pocketIdIssuer.replace(/\/+$/, "");
  const jwtKey = input.jwtKey?.trim() || randomBytes(32).toString("hex");
  const portalBase = "/caddy-security";
  const authUrl = `${portalBase}/oauth2/${realm}`;
  const trustHost = input.hostname.trim().toLowerCase();
  const homePath = normalizeRootRedirect(input.rootRedirect) || "/";

  // Recent caddy-security rejects post-login redirects unless trusted.
  // Cover: path `/…`, empty path (https://host with no slash), optional :port.
  const trustRedirects = buildTrustedRedirectRules(trustHost);
  const { claimInjections, proxyHeaders } = splitCustomHeaders(
    input.customHeaders,
  );

  const globalSecurity = {
    config: {
      identity_providers: [
        {
          name: provider,
          kind: "oauth",
          params: {
            realm,
            driver: "generic",
            client_id: input.clientId,
            client_secret: input.clientSecret,
            scopes: ["openid", "email", "profile", "groups"],
            base_auth_url: issuer,
            metadata_url: `${issuer}/.well-known/openid-configuration`,
            delay_start: 3,
            retry_attempts: 3,
            retry_interval: 2,
            required_token_fields: ["access_token", "id_token"],
            response_type: ["code"],
            // Pull preferred_username / groups into the portal token for headers
            user_info_fields: [
              "email",
              "name",
              "preferred_username",
              "groups",
              "username",
            ],
          },
        },
      ],
      authentication_portals: [
        {
          name: portal,
          identity_providers: [provider],
          raw_crypto_key_store_config: [
            "crypto default token lifetime 3600",
            `crypto key sign-verify ${jwtKey}`,
          ],
          crypto_key_store_config: {
            token_lifetime: 3600,
            raw_key_configs: [`crypto key sign-verify ${jwtKey}`],
          },
          // Required by recent caddy-security: without this, login succeeds but
          // lands on /caddy-security/portal?redirect_url= (empty) instead of the app.
          trusted_login_redirect_uri_configs: trustRedirects,
          trusted_logout_redirect_uri_configs: trustRedirects,
          ui: {
            auto_redirect_url: homePath,
            private_links: [
              {
                title: "Open app",
                link: homePath,
                icon_name: "las la-home",
                icon_enabled: true,
              },
            ],
          },
          user_transformer_configs: [
            {
              matchers: [`exact match realm ${realm}`],
              actions: [`action add role ${role}`],
            },
          ],
        },
      ],
      authorization_policies: [
        {
          name: policy,
          auth_url_path: authUrl,
          auth_redirect_query_param: "redirect_url",
          auth_redirect_status_code: 302,
          user_identity_field: "email",
          access_list_rules: [
            {
              conditions: [`match roles ${role}`],
              action: "allow",
            },
          ],
          // Inject claim headers at authorize-time (reliable vs reverse_proxy placeholders)
          ...(claimInjections.length
            ? { header_injection_configs: claimInjections }
            : {}),
          raw_crypto_key_store_config: [`crypto key verify ${jwtKey}`],
          crypto_key_store_config: {
            raw_key_configs: [`crypto key verify ${jwtKey}`],
          },
        },
      ],
    },
  };

  const authMatcher = pathMatchers(input.protectMode, input.pathPatterns);
  const debugRoutes = input.headerDebugEnabled
    ? buildHeaderDebugRoutes({
        policy,
        claimInjections,
        proxyHeaders,
      })
    : [];

  const routeHandlers: unknown[] = [
    {
      handler: "subroute",
      routes: [
        {
          match: [{ path: [portalBase, `${portalBase}/*`] }],
          handle: [
            {
              handler: "authenticator",
              portal_name: portal,
              base_path: portalBase,
              route_matcher: "*",
            },
          ],
        },
        // Always before proxy routes so include/exclude modes cannot bypass auth.
        ...debugRoutes,
        ...buildAuthorizedProxyRoutes({
          authMatcher,
          policy,
          upstream: input.upstream,
          customHeaders: proxyHeaders,
        }),
      ],
    },
  ];

  return { globalSecurity, routeHandlers, jwtKey };
}

/**
 * Auth-gated header dump. Claim injections run in authorize; static/proxy
 * headers are applied with a headers handler so the JSON matches upstream.
 */
export function buildHeaderDebugRoutes(opts: {
  policy: string;
  claimInjections: Array<{ header: string; field: string }>;
  proxyHeaders: CustomHeader[];
}): unknown[] {
  const headerNames = [
    ...opts.claimInjections.map((c) => c.header),
    ...opts.proxyHeaders.map((h) => h.name),
  ];

  const uniqueNames = [
    ...new Set(headerNames.map((n) => n.trim()).filter((n) => Boolean(n))),
  ];

  const headersObject = uniqueNames.length
    ? uniqueNames
        .map(
          (name) =>
            `    ${JSON.stringify(name)}: "{http.request.header.${name}}"`,
        )
        .join(",\n")
    : "";

  const body = `{
  "ok": true,
  "path": ${JSON.stringify(HEADER_DEBUG_PATH)},
  "note": "Headers after forward-auth. Empty string means unset. Turn this off when finished debugging.",
  "headers": {${headersObject ? `\n${headersObject}\n  ` : ""}},
  "auth": {
    "email": "{http.auth.user.email}",
    "username": "{http.auth.user.username}",
    "name": "{http.auth.user.name}",
    "roles": "{http.auth.user.roles}"
  }
}
`;

  const handle: unknown[] = [
    {
      handler: "authorization",
      gatekeeper_name: opts.policy,
      route_matcher: "*",
    },
  ];

  if (opts.proxyHeaders.length) {
    const set: Record<string, string[]> = {};
    for (const h of opts.proxyHeaders) {
      set[h.name] = [h.value];
    }

    handle.push({
      handler: "headers",
      request: { set },
    });
  }

  handle.push({
    handler: "static_response",
    status_code: 200,
    headers: {
      "Content-Type": ["application/json; charset=utf-8"],
      "Cache-Control": ["no-store"],
    },
    body,
  });

  return [
    {
      match: [{ path: [HEADER_DEBUG_PATH] }],
      handle,
    },
  ];
}

function buildAuthorizedProxyRoutes(opts: {
  authMatcher: { protectAll: boolean; include?: string[]; exclude?: string[] };
  policy: string;
  upstream: string;
  customHeaders?: CustomHeader[];
}): unknown[] {
  const proxy = buildReverseProxyHandler(opts.upstream, opts.customHeaders);
  const authorize = {
    handler: "authorization",
    gatekeeper_name: opts.policy,
    route_matcher: "*",
  };

  if (opts.authMatcher.protectAll) {
    return [
      {
        handle: [authorize, proxy],
      },
    ];
  }

  if (opts.authMatcher.include?.length) {
    return [
      {
        match: [{ path: opts.authMatcher.include }],
        handle: [authorize, proxy],
      },
      {
        handle: [proxy],
      },
    ];
  }

  if (opts.authMatcher.exclude?.length) {
    return [
      {
        match: [{ not: [{ path: opts.authMatcher.exclude }] }],
        handle: [authorize, proxy],
      },
      {
        match: [{ path: opts.authMatcher.exclude }],
        handle: [proxy],
      },
    ];
  }

  return [
    {
      handle: [authorize, proxy],
    },
  ];
}

export function pathMatchers(
  mode: ProtectMode,
  patterns: string[],
): { protectAll: boolean; include?: string[]; exclude?: string[] } {
  const normalized = patterns
    .map((p) => normalizePathPattern(p))
    .filter(Boolean);

  if (mode === "all" || normalized.length === 0) {
    return { protectAll: true };
  }

  if (mode === "include") {
    return { protectAll: false, include: normalized };
  }

  return { protectAll: false, exclude: normalized };
}

/** Convert user wildcards to Caddy path matchers. */
export function normalizePathPattern(pattern: string): string {
  let p = pattern.trim();
  if (!p) return "";

  if (!p.startsWith("/")) p = `/${p}`;
  p = p.replace(/\*\*/g, "*");
  return p;
}

function sanitizeId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_]/g, "_").slice(0, 40);
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Trust rules so post-login return URLs are not stripped to portal?redirect_url=. */
function buildTrustedRedirectRules(hostname: string): Array<{
  domain: string;
  domain_match_type: string;
  path: string;
  path_match_type: string;
}> {
  const host = hostname.trim().toLowerCase();
  // Empty path (https://host) or any path under /
  const anyPath = {
    path: "^(/.*)?$",
    path_match_type: "regex",
  };

  return [
    {
      domain: host,
      domain_match_type: "exact",
      ...anyPath,
    },
    {
      domain: `^${escapeRegex(host)}(:\\d+)?$`,
      domain_match_type: "regex",
      ...anyPath,
    },
  ];
}

export function forwardAuthCallbackUrl(
  hostname: string,
  realmHint = "generic",
): string {
  return `https://${hostname}/caddy-security/oauth2/${realmHint}/authorization-code-callback`;
}

export type ProxyFeatureOptions = {
  upstream: string;
  /** When false, respond 503 instead of proxying */
  enabled?: boolean;
  /** Allow WebSocket upgrades (default true) */
  websockets?: boolean;
  /** Send Strict-Transport-Security */
  hsts?: boolean;
  /** Extra upstream request headers */
  customHeaders?: CustomHeader[];
};

/** Normalize and validate custom upstream headers. */
export function normalizeCustomHeaders(raw: unknown): CustomHeader[] {
  if (!Array.isArray(raw)) return [];

  const out: CustomHeader[] = [];
  const seen = new Set<string>();
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;

    const name = String((row as { name?: unknown }).name ?? "").trim();
    const value = String((row as { value?: unknown }).value ?? "").trim();
    if (!name && !value) continue;
    if (!name) {
      throw new Error("Custom header name is required");
    }

    if (!/^[\w!#$%&'*+.^`|~-]+$/.test(name)) {
      throw new Error(`Invalid header name: ${name}`);
    }

    const key = name.toLowerCase();
    if (seen.has(key)) {
      throw new Error(`Duplicate header: ${name}`);
    }

    seen.add(key);
    out.push({ name, value });
  }

  return out;
}

/**
 * Normalize a site root redirect path (e.g. /admin).
 * Empty / "/" means no redirect. Rejects absolute or protocol-relative URLs.
 */
export function normalizeRootRedirect(raw: string | null | undefined): string {
  const v = (raw ?? "").trim();
  if (!v || v === "/") return "";
  if (
    !v.startsWith("/") ||
    v.startsWith("//") ||
    /^[a-z][a-z0-9+.-]*:/i.test(v)
  ) {
    throw new Error(
      "Root redirect must be a relative path starting with / (e.g. /admin)",
    );
  }

  return v;
}

/** Prepend an exact-/ → path redirect ahead of existing handlers. */
export function withRootRedirect(
  handlers: unknown[],
  redirectTo: string | null | undefined,
): unknown[] {
  const target = normalizeRootRedirect(redirectTo);
  if (!target) return handlers;

  return [
    {
      handler: "subroute",
      routes: [
        {
          match: [{ path: ["/"] }],
          handle: [
            {
              handler: "static_response",
              status_code: 302,
              headers: { Location: [target] },
            },
          ],
        },
        { handle: handlers },
      ],
    },
  ];
}

export type RedirectSiteOptions = {
  /** Absolute base URL, e.g. https://new.example.com or https://new.example.com/app */
  redirectUrl: string;
  /** Append {http.request.uri} (path + query) onto the base */
  preservePath?: boolean;
  /** 301 | 302 | 307 | 308 */
  statusCode?: number;
  enabled?: boolean;
  hsts?: boolean;
};

const REDIRECT_STATUS_CODES = new Set([301, 302, 307, 308]);

/** Normalize and validate a host-level redirect target URL. */
export function normalizeRedirectUrl(raw: string | null | undefined): string {
  const v = (raw ?? "").trim();
  if (!v) {
    throw new Error("Redirect URL is required");
  }

  let parsed: URL;
  try {
    parsed = new URL(v);
  } catch {
    throw new Error("Redirect URL must be absolute (e.g. https://example.com)");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Redirect URL must use http or https");
  }

  // Keep path if present; drop trailing slash so preserve-path join is clean
  const path =
    parsed.pathname === "/"
      ? ""
      : parsed.pathname.replace(/\/+$/, "") || parsed.pathname;

  return `${parsed.protocol}//${parsed.host}${path}${parsed.search}${parsed.hash}`;
}

export function normalizeRedirectStatusCode(raw: unknown): number {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!REDIRECT_STATUS_CODES.has(n)) {
    throw new Error("Redirect status must be 301, 302, 307, or 308");
  }

  return n;
}

/** Host-level redirect (NPM redirection host). */
export function buildRedirectHandlers(opts: RedirectSiteOptions): unknown[] {
  if (opts.enabled === false) {
    return [
      {
        handler: "static_response",
        status_code: 503,
        body: "This site is temporarily disabled.",
      },
    ];
  }

  const base = normalizeRedirectUrl(opts.redirectUrl);
  const status = normalizeRedirectStatusCode(opts.statusCode ?? 302);
  const location =
    opts.preservePath === false ? base : `${base}{http.request.uri}`;

  const chain: unknown[] = [];
  if (opts.hsts) {
    chain.push({
      handler: "headers",
      response: {
        set: {
          "Strict-Transport-Security": [
            "max-age=31536000; includeSubDomains; preload",
          ],
        },
      },
    });
  }

  chain.push({
    handler: "static_response",
    status_code: status,
    headers: { Location: [location] },
  });

  return chain;
}

export function buildPlainProxyHandlers(
  upstreamOrOpts: string | ProxyFeatureOptions,
): unknown[] {
  const opts: ProxyFeatureOptions =
    typeof upstreamOrOpts === "string"
      ? { upstream: upstreamOrOpts }
      : upstreamOrOpts;

  if (opts.enabled === false) {
    return [
      {
        handler: "static_response",
        status_code: 503,
        body: "This site is temporarily disabled.",
      },
    ];
  }

  const proxy = buildReverseProxyHandler(opts.upstream, opts.customHeaders);

  const chain: unknown[] = [];
  if (opts.hsts) {
    chain.push({
      handler: "headers",
      response: {
        set: {
          "Strict-Transport-Security": [
            "max-age=31536000; includeSubDomains; preload",
          ],
        },
      },
    });
  }

  chain.push(proxy);

  if (opts.websockets === false) {
    return [
      {
        handler: "subroute",
        routes: [
          {
            match: [{ header: { Upgrade: ["*websocket*"] } }],
            handle: [
              {
                handler: "static_response",
                status_code: 403,
                body: "WebSockets are disabled for this site.",
              },
            ],
          },
          { handle: chain },
        ],
      },
    ];
  }

  return chain;
}

/** Detect https:// upstreams and enable TLS transport (NPM-style insecure skip). */
export function upstreamUsesTls(upstream: string): boolean {
  return /^\s*https:\/\//i.test(upstream);
}

export function buildReverseProxyHandler(
  upstream: string,
  customHeaders?: CustomHeader[],
): Record<string, unknown> {
  const handler: Record<string, unknown> = {
    handler: "reverse_proxy",
    upstreams: [{ dial: normalizeDial(upstream) }],
  };

  if (upstreamUsesTls(upstream)) {
    // Match typical NPM internal HTTPS backends (often self-signed).
    handler.transport = {
      protocol: "http",
      tls: { insecure_skip_verify: true },
    };
  }

  const headers = normalizeCustomHeaders(customHeaders);
  if (headers.length) {
    const set: Record<string, string[]> = {};
    for (const h of headers) {
      set[h.name] = [h.value];
    }

    handler.headers = {
      request: { set },
    };
  }

  return handler;
}
