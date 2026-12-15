import { X509Certificate } from "node:crypto";
import fs from "node:fs";
import { Agent, request as undiciRequest } from "undici";

export type CaddyConnectionOptions = {
  adminUrl: string;
  clientCertPem: string;
  clientKeyPem: string;
  caCertPem?: string | null;
  timeoutMs?: number;
};

export type CaddyDiagnostics = {
  ok: boolean;
  version?: string;
  modules?: string[];
  /**
   * true = found in module list or live config
   * false = module list was available and security was absent
   * undefined = cannot tell (stock Caddy has no /modules; security not in config yet)
   */
  hasCaddySecurity?: boolean;
  dnsModules?: string[];
  error?: string;
  configSummary?: {
    servers: number;
    routes: number;
  };
};

function normalizeAdminUrl(url: string): string {
  return url.replace(/\/+$/, "");
}

export class CaddyClient {
  private agent: Agent;
  private baseUrl: string;
  private timeoutMs: number;

  constructor(opts: CaddyConnectionOptions) {
    this.baseUrl = normalizeAdminUrl(opts.adminUrl);
    this.timeoutMs = opts.timeoutMs ?? 15_000;

    // Only pass `ca` when the user supplies Caddy's *server* trust anchor.
    // Never use the Pocket-Caddy client-signing CA here — that replaces the
    // default trust store and makes server verification fail with "fetch failed".
    const serverCa = opts.caCertPem?.trim() ? opts.caCertPem : undefined;

    this.agent = new Agent({
      connect: {
        cert: opts.clientCertPem,
        key: opts.clientKeyPem,
        ...(serverCa ? { ca: serverCa } : {}),
        rejectUnauthorized: true,
        servername: extractHostname(this.baseUrl),
      },
      keepAliveTimeout: 1_000,
    });
  }

  static fromFiles(opts: {
    adminUrl: string;
    clientCertPath: string;
    clientKeyPath: string;
    caCertPath?: string;
  }): CaddyClient {
    return new CaddyClient({
      adminUrl: opts.adminUrl,
      clientCertPem: fs.readFileSync(opts.clientCertPath, "utf8"),
      clientKeyPem: fs.readFileSync(opts.clientKeyPath, "utf8"),
      caCertPem: opts.caCertPath
        ? fs.readFileSync(opts.caCertPath, "utf8")
        : null,
    });
  }

  async request<T = unknown>(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<T> {
    const url = `${this.baseUrl}${path.startsWith("/") ? path : `/${path}`}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      // Use undici.request (not fetch). undici's fetch adds Sec-Fetch-Mode,
      // which makes Caddy's remote admin run origin checks with an empty
      // Origin and reject with: client is not allowed to access from origin ''.
      const { statusCode, body: resBody } = await undiciRequest(url, {
        method,
        headers: body
          ? { "content-type": "application/json", accept: "application/json" }
          : { accept: "application/json" },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        dispatcher: this.agent,
        signal: controller.signal,
        headersTimeout: this.timeoutMs,
        bodyTimeout: this.timeoutMs,
      });

      const text = await resBody.text();
      if (statusCode < 200 || statusCode >= 300) {
        throw new Error(
          `Caddy Admin API ${method} ${path} failed (${statusCode}): ${sanitizeError(text)}`,
        );
      }

      if (!text) return undefined as T;

      try {
        return JSON.parse(text) as T;
      } catch {
        return text as T;
      }
    } catch (err) {
      throw new Error(formatConnectError(err, this.baseUrl));
    } finally {
      clearTimeout(timer);
    }
  }

  getConfig(): Promise<Record<string, unknown>> {
    return this.request("GET", "/config/");
  }

  loadConfig(config: unknown): Promise<void> {
    return this.request("POST", "/load", config);
  }

  patchConfig(path: string, value: unknown): Promise<void> {
    return this.request("POST", `/config/${path.replace(/^\//, "")}`, value);
  }

  putConfig(path: string, value: unknown): Promise<void> {
    return this.request("PUT", `/config/${path.replace(/^\//, "")}`, value);
  }

  deleteConfig(path: string): Promise<void> {
    return this.request("DELETE", `/config/${path.replace(/^\//, "")}`);
  }

  getId<T = unknown>(id: string): Promise<T> {
    return this.request("GET", `/id/${id}`);
  }

  async getVersion(): Promise<string> {
    // Stock Caddy has no /version Admin API. Prefer optional /info (newer builds),
    // then fall back to "connected" once /config/ succeeds.
    try {
      const info = await this.request<{ version?: string; Version?: string }>(
        "GET",
        "/info",
      );

      if (info && typeof info === "object") {
        const v = info.version ?? info.Version;
        if (typeof v === "string" && v.trim()) return v.trim();
      }
    } catch {
      // ignore — endpoint usually missing
    }

    try {
      const result = await this.request<string | { version?: string }>(
        "GET",
        "/version",
      );

      if (
        typeof result === "string" &&
        result.trim() &&
        !result.includes("404")
      ) {
        return result.trim();
      }

      if (result && typeof result === "object" && result.version) {
        return result.version;
      }
    } catch {
      // ignore — stock Caddy returns 404
    }

    return "unknown";
  }

  async listModules(): Promise<string[]> {
    try {
      const mods = await this.request<string[] | Record<string, unknown>>(
        "GET",
        "/modules",
      );

      if (Array.isArray(mods)) return mods;
      if (mods && typeof mods === "object") return Object.keys(mods);

      return [];
    } catch {
      // Stock Caddy does not expose /modules
      return [];
    }
  }

  async diagnose(): Promise<CaddyDiagnostics> {
    try {
      // /config/ is the real connectivity + auth check. Version/modules are optional.
      const config = await this.getConfig();
      const [version, modules] = await Promise.all([
        this.getVersion(),
        this.listModules(),
      ]);

      const apps = (config.apps ?? {}) as Record<string, unknown>;
      const http = (apps.http ?? {}) as {
        servers?: Record<string, { routes?: unknown[] }>;
      };

      const servers = Object.values(http.servers ?? {});
      const routes = servers.reduce(
        (n, s) => n + (Array.isArray(s.routes) ? s.routes.length : 0),
        0,
      );

      const configJson = JSON.stringify(config);
      const dnsModules = modules.filter(
        (m) =>
          m.includes("dns.providers") ||
          m.startsWith("dns.providers.") ||
          m.includes("caddy-dns"),
      );

      const securityInModules = modules.some(
        (m) =>
          /caddy-security/i.test(m) ||
          /greenpau/i.test(m) ||
          m === "http.handlers.authenticator" ||
          m === "http.handlers.authorization" ||
          m === "http.handlers.authenticate" ||
          m === "http.handlers.authorize" ||
          m === "http.authentication.providers.authorizer" ||
          m.startsWith("http.authentication.") ||
          m === "security" ||
          m.startsWith("security."),
      );

      const securityInConfig =
        configJson.includes("caddy-security") ||
        configJson.includes('"authenticator"') ||
        configJson.includes('"authorization"') ||
        configJson.includes('"authenticate"') ||
        configJson.includes('"authorize"') ||
        Boolean((apps as { security?: unknown }).security);

      // Stock Caddy has no /modules — empty list means "unknown", not "missing".
      // Only report false when we actually received a module inventory.
      let hasCaddySecurity: boolean | undefined;
      if (securityInModules || securityInConfig) {
        hasCaddySecurity = true;
      } else if (modules.length > 0) {
        hasCaddySecurity = false;
      } else {
        hasCaddySecurity = undefined;
      }

      return {
        ok: true,
        version: version === "unknown" ? "reachable" : version,
        modules,
        hasCaddySecurity,
        dnsModules,
        configSummary: { servers: servers.length, routes },
      };
    } catch (err) {
      return {
        ok: false,
        // request() already formats connect errors
        error:
          err instanceof Error
            ? err.message
            : formatConnectError(err, this.baseUrl),
      };
    }
  }

  close(): void {
    void this.agent.close();
  }
}

function extractHostname(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "localhost";
  }
}

function sanitizeError(text: string): string {
  return text
    .slice(0, 500)
    .replace(/-----BEGIN[\s\S]+?-----END[^-]+-----/g, "[redacted]");
}

export function formatConnectError(err: unknown, adminUrl: string): string {
  const parts: string[] = [];
  let cur: unknown = err;
  let depth = 0;
  while (cur && depth < 6) {
    if (cur instanceof Error) {
      if (cur.message && !parts.includes(cur.message)) parts.push(cur.message);
      const code = (cur as NodeJS.ErrnoException).code;
      if (code && !parts.includes(String(code))) parts.push(String(code));
      cur = (cur as Error & { cause?: unknown }).cause;
    } else if (typeof cur === "object" && cur && "code" in cur) {
      parts.push(String((cur as { code: unknown }).code));
      break;
    } else {
      parts.push(String(cur));
      break;
    }

    depth++;
  }

  const joined = parts.filter(Boolean).join(" — ") || "Connection failed";
  const host = extractHostname(adminUrl);
  const hints: string[] = [];

  const lower = joined.toLowerCase();
  if (lower.includes("expired") && lower.includes("cert")) {
    hints.push(
      "Check client expiry in Config → Remote admin bootstrap. If the server chain expired, check Caddy renewal logs and use the local admin recovery command.",
    );
  }

  if (
    lower.includes("unable_to_verify") ||
    lower.includes("self_signed") ||
    lower.includes("self-signed") ||
    lower.includes("unable to verify") ||
    (lower.includes("cert") && lower.includes("auth"))
  ) {
    hints.push(
      "TLS trust failed: paste Caddy’s admin/server CA certificate (not the Pocket-Caddy client CA).",
    );
  }

  if (
    lower.includes("enotfound") ||
    lower.includes("getaddrinfo") ||
    lower.includes("err_tls") ||
    host.endsWith(".local")
  ) {
    if (host.endsWith(".local")) {
      hints.push(
        `.local names often fail in Node (no mDNS). Try the LAN IP in the Admin API URL, e.g. https://192.168.x.x:2021, or add caddy.local to /etc/hosts.`,
      );
    }
  }

  if (lower.includes("econnrefused")) {
    hints.push(
      "Nothing is accepting connections on that host:port. After a Caddy reboot, remote admin (:2021) is often missing unless the process resumes the autosaved JSON (or your unit always loads bootstrap.json with admin.remote). On the Caddy host: ss -lntp | grep 2021; curl -s http://127.0.0.1:2019/config/admin",
    );
  }

  if (lower.includes("not allowed to access from origin")) {
    hints.push(
      "Caddy rejected the request Origin. Pocket-Caddy should not send Sec-Fetch / Origin headers to remote admin — restart the server after updating.",
    );
  }

  if (lower.includes("client identity not authorized")) {
    hints.push(
      "Client cert public key is not in admin.remote.access_control. Re-apply bootstrap.json with the matching public_keys entry.",
    );
  }

  if (lower.includes("fetch failed") && hints.length === 0) {
    hints.push(
      "Usually TLS trust, DNS, or the remote admin port. Check Admin API URL, firewall, and CA certificate.",
    );
  }

  return hints.length ? `${joined}. ${hints.join(" ")}` : joined;
}

export function validateClientCertPem(pem: string): {
  ok: boolean;
  error?: string;
  subject?: string;
} {
  try {
    const cert = new X509Certificate(pem);
    if (Date.parse(cert.validTo) <= Date.now()) {
      return {
        ok: false,
        error:
          "Client certificate expired. Replace the client credentials and update Caddy’s remote admin ACL.",
      };
    }

    return { ok: true, subject: cert.subject };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Invalid certificate",
    };
  }
}
