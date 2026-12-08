import type { IncomingMessage, ServerResponse } from "node:http";
import { createServer as createHttpsServer, type Server } from "node:https";
import type { AddressInfo } from "node:net";
import { readJson, sendJson, sendText } from "../http.js";
import { ensureMockTlsMaterial, type MockTlsMaterial } from "../tls.js";
import { openCaddyStore, type CaddyStore } from "./store.js";

export type CaddyMockOptions = {
  /** Directory for CA/server/client PEMs (created if missing). */
  tlsDir: string;
  /** SQLite path for persisted Admin config (`:memory:` allowed). */
  dbPath: string;
  host?: string;
  port?: number;
  /** Seeded only when the DB has no config row yet. */
  initialConfig?: Record<string, unknown>;
};

export type CaddyMockServer = {
  server: Server;
  url: string;
  host: string;
  port: number;
  dbPath: string;
  tls: MockTlsMaterial;
  getConfig: () => Record<string, unknown>;
  setConfig: (config: Record<string, unknown>) => void;
  close: () => Promise<void>;
};

const MOCK_MODULES = [
  "http",
  "http.handlers.reverse_proxy",
  "http.handlers.headers",
  "http.handlers.subroute",
  "tls",
  "tls.issuance.acme",
  "tls.issuance.internal",
  "dns.providers.cloudflare",
  "dns.providers.porkbun",
  "dns.providers.route53",
  "http.handlers.authenticator",
  "http.handlers.authorize",
  "http.authentication.providers.authorizer",
  "security",
  "caddy-security",
];

export async function startCaddyMockServer(
  opts: CaddyMockOptions,
): Promise<CaddyMockServer> {
  const host = opts.host ?? "127.0.0.1";
  const port = opts.port ?? 0;
  const tls = ensureMockTlsMaterial(opts.tlsDir);
  const store = openCaddyStore({
    dbPath: opts.dbPath,
    initialConfig: opts.initialConfig,
  });

  const server = createHttpsServer(
    {
      key: tls.serverKeyPem,
      cert: tls.serverCertPem,
      ca: tls.caCertPem,
      requestCert: true,
      rejectUnauthorized: false,
    },
    (req, res) => {
      void handleRequest(req, res, store);
    },
  );

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => resolve());
  });

  const addr = server.address() as AddressInfo;
  const url = `https://${host}:${addr.port}`;

  return {
    server,
    url,
    host,
    port: addr.port,
    dbPath: store.dbPath,
    tls,
    getConfig: () => store.getConfig(),
    setConfig: (next) => store.setConfig(next),
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => {
          try {
            store.close();
          } catch {
            // ignore
          }

          if (err) reject(err);
          else resolve();
        });
      }),
  };
}

async function handleRequest(
  req: IncomingMessage,
  res: ServerResponse,
  store: CaddyStore,
): Promise<void> {
  const method = (req.method ?? "GET").toUpperCase();
  const url = new URL(req.url ?? "/", "https://mock.local");
  const pathname = decodeURIComponent(url.pathname);

  try {
    if (
      method === "GET" &&
      (pathname === "/config" || pathname === "/config/")
    ) {
      return sendJson(res, 200, store.getConfig());
    }

    if (method === "POST" && pathname === "/load") {
      const body = await readJson(req);
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        return sendText(res, 400, "POST /load expects a JSON object");
      }

      store.setConfig(body as Record<string, unknown>);
      return sendText(res, 200, "");
    }

    if (method === "GET" && pathname === "/info") {
      return sendJson(res, 200, {
        version: "v2.9.0-mock",
        Version: "v2.9.0-mock",
      });
    }

    if (method === "GET" && pathname === "/version") {
      return sendText(res, 200, "v2.9.0-mock");
    }

    if (method === "GET" && pathname === "/modules") {
      return sendJson(res, 200, MOCK_MODULES);
    }

    const configPathMatch = pathname.match(/^\/config\/(.+)$/);
    if (configPathMatch) {
      const pathParts = configPathMatch[1].split("/").filter(Boolean);
      if (method === "GET") {
        const value = getByPath(store.getConfig(), pathParts);
        if (value === undefined) {
          return sendText(res, 404, "not found");
        }

        return sendJson(res, 200, value);
      }

      if (method === "POST" || method === "PUT") {
        const body = await readJson(req);
        store.setConfig(setByPath(store.getConfig(), pathParts, body));
        return sendText(res, 200, "");
      }

      if (method === "DELETE") {
        store.setConfig(deleteByPath(store.getConfig(), pathParts));
        return sendText(res, 200, "");
      }
    }

    if (method === "GET" && pathname.startsWith("/id/")) {
      const id = pathname.slice("/id/".length);
      const found = findById(store.getConfig(), id);
      if (found === undefined) {
        return sendText(res, 404, "not found");
      }

      return sendJson(res, 200, found);
    }

    return sendText(res, 404, `mock caddy: ${method} ${pathname}`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return sendText(res, 500, message);
  }
}

function getByPath(obj: unknown, parts: string[]): unknown {
  let cur: unknown = obj;
  for (const part of parts) {
    if (cur == null || typeof cur !== "object") return undefined;

    cur = (cur as Record<string, unknown>)[part];
  }

  return cur;
}

function setByPath(
  obj: Record<string, unknown>,
  parts: string[],
  value: unknown,
): Record<string, unknown> {
  const clone = structuredClone(obj);
  let cur: Record<string, unknown> = clone;
  for (let i = 0; i < parts.length - 1; i++) {
    const p = parts[i];
    if (cur[p] == null || typeof cur[p] !== "object") cur[p] = {};

    cur = cur[p] as Record<string, unknown>;
  }

  cur[parts[parts.length - 1]] = value;
  return clone;
}

function deleteByPath(
  obj: Record<string, unknown>,
  parts: string[],
): Record<string, unknown> {
  const clone = structuredClone(obj);
  let cur: Record<string, unknown> = clone;
  for (let i = 0; i < parts.length - 1; i++) {
    const p = parts[i];
    if (cur[p] == null || typeof cur[p] !== "object") return clone;

    cur = cur[p] as Record<string, unknown>;
  }

  delete cur[parts[parts.length - 1]];
  return clone;
}

function findById(value: unknown, id: string): unknown {
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findById(item, id);
      if (found !== undefined) return found;
    }

    return undefined;
  }

  if (value && typeof value === "object") {
    const rec = value as Record<string, unknown>;
    if (rec["@id"] === id) return value;

    for (const child of Object.values(rec)) {
      const found = findById(child, id);
      if (found !== undefined) return found;
    }
  }

  return undefined;
}
