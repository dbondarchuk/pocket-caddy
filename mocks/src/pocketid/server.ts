import { randomBytes, randomUUID } from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { readJson, sendJson, sendText } from "../http.js";
import { openPocketIdStore, type PocketIdStore } from "./store.js";
import type {
  PocketIdGroup,
  PocketIdLogoPreset,
  PocketIdOidcClient,
  StoredClient,
} from "./types.js";

export type PocketIdApiVersion = "v2" | "v3";

export type PocketIdMockOptions = {
  /** SQLite path for groups/clients (`:memory:` allowed). */
  dbPath: string;
  host?: string;
  port?: number;
  apiKey?: string;
  groups?: PocketIdGroup[];
  clients?: PocketIdOidcClient[];
  /**
   * Admin API generation to expose.
   * v2: `/api/oidc/clients`, `/api/user-groups` (PUT updates).
   * v3: `/api/admin/clients`, `/api/admin/user-groups` (PATCH merge updates).
   */
  apiVersion?: PocketIdApiVersion;
};

export type PocketIdMockServer = {
  server: Server;
  url: string;
  host: string;
  port: number;
  apiKey: string;
  apiVersion: PocketIdApiVersion;
  dbPath: string;
  close: () => Promise<void>;
};

const DEFAULT_PRESETS: PocketIdLogoPreset[] = [
  {
    name: "Pocket-Caddy",
    reference: "pocket-caddy",
    logoUrl:
      "https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/png/caddy.png",
    darkLogoUrl:
      "https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/png/caddy.png",
  },
  {
    name: "Nginx",
    reference: "nginx",
    logoUrl:
      "https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/png/nginx.png",
  },
];

export async function startPocketIdMockServer(
  opts: PocketIdMockOptions,
): Promise<PocketIdMockServer> {
  const host = opts.host ?? "127.0.0.1";
  const port = opts.port ?? 0;
  const apiKey = opts.apiKey ?? "dev-mock-key";
  const apiVersion = opts.apiVersion ?? "v2";
  const store = openPocketIdStore({
    dbPath: opts.dbPath,
    groups: opts.groups,
    clients: opts.clients,
  });

  const server = createServer((req, res) => {
    void handleRequest(req, res, { apiKey, apiVersion, store });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => resolve());
  });

  const addr = server.address() as AddressInfo;
  const url = `http://${host}:${addr.port}`;

  return {
    server,
    url,
    host,
    port: addr.port,
    apiKey,
    apiVersion,
    dbPath: store.dbPath,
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
  state: {
    apiKey: string;
    apiVersion: PocketIdApiVersion;
    store: PocketIdStore;
  },
): Promise<void> {
  const method = (req.method ?? "GET").toUpperCase();
  const url = new URL(req.url ?? "/", "http://mock.local");
  const pathname = decodeURIComponent(url.pathname);
  const v3 = state.apiVersion === "v3";
  const groupsPath = v3 ? "/api/admin/user-groups" : "/api/user-groups";
  const presetsPath = v3 ? "/api/admin/logo-presets" : "/api/oidc/logo-presets";
  const clientsPath = v3 ? "/api/admin/clients" : "/api/oidc/clients";
  const publicLogoRe = v3
    ? /^\/api\/clients\/([^/]+)\/logo$/
    : /^\/api\/oidc\/clients\/([^/]+)\/logo$/;

  try {
    if (pathname === "/.well-known/openid-configuration" && method === "GET") {
      const issuer = `http://${req.headers.host ?? "127.0.0.1"}`;
      return sendJson(res, 200, {
        issuer,
        authorization_endpoint: `${issuer}/authorize`,
        token_endpoint: `${issuer}/api/oidc/token`,
        userinfo_endpoint: `${issuer}/api/oidc/userinfo`,
        jwks_uri: `${issuer}/.well-known/jwks.json`,
        response_types_supported: ["code"],
        subject_types_supported: ["public"],
        id_token_signing_alg_values_supported: ["RS256"],
      });
    }

    // The other generation's admin prefix does not exist, and v2 checks that
    // before auth so a missing route is 404 rather than 401.
    if (!v3 && pathname.startsWith("/api/admin/")) {
      return sendText(res, 404, "not found");
    }

    if (
      v3 &&
      (pathname === "/api/user-groups" || pathname.startsWith("/api/oidc/"))
    ) {
      return sendText(res, 404, "not found");
    }

    const logoGet = pathname.match(publicLogoRe);
    if (method === "GET" && logoGet) {
      return sendText(res, 204, "");
    }

    if (req.headers["x-api-key"] !== state.apiKey) {
      if (v3) {
        return sendJson(res, 401, {
          title: "Unauthorized",
          status: 401,
          detail: "Invalid API key",
          code: "unauthorized",
        });
      }

      return sendText(res, 401, "unauthorized");
    }

    if (method === "GET" && pathname === groupsPath) {
      const groups = state.store.listGroups();
      if (!v3) return sendJson(res, 200, groups);

      return sendJson(res, 200, paginate(url, groups));
    }

    if (method === "GET" && pathname === presetsPath) {
      const search = (url.searchParams.get("search") ?? "").toLowerCase();
      const items = search
        ? DEFAULT_PRESETS.filter(
            (p) =>
              p.name.toLowerCase().includes(search) ||
              p.reference.toLowerCase().includes(search),
          )
        : DEFAULT_PRESETS;

      return sendJson(res, 200, items);
    }

    if (method === "GET" && pathname === clientsPath) {
      const all = state.store
        .listClients()
        .map((c) => publicClient(c))
        .sort((a, b) => a.name.localeCompare(b.name));

      return sendJson(res, 200, paginate(url, all, 100));
    }

    if (method === "POST" && pathname === clientsPath) {
      const body = (await readJson(req)) as Record<string, unknown>;
      if (v3 && !String(body.name ?? "").trim()) {
        return sendJson(res, 400, {
          title: "Bad Request",
          status: 400,
          detail: "Name is required",
          code: "validation_failed",
        });
      }

      const id = randomUUID();
      const secret = `mock-secret-${randomBytes(8).toString("hex")}`;
      const secretId = randomUUID();
      const stored: StoredClient = {
        id,
        name: String(body.name ?? "unnamed").slice(0, 50),
        callbackURLs: Array.isArray(body.callbackURLs)
          ? (body.callbackURLs as string[])
          : [],
        launchURL: typeof body.launchURL === "string" ? body.launchURL : null,
        isPublic: Boolean(body.isPublic),
        pkceEnabled: Boolean(body.pkceEnabled),
        skipConsent: body.skipConsent !== false,
        hasLogo: Boolean(body.logoUrl),
        hasDarkLogo: Boolean(body.darkLogoUrl),
        isGroupRestricted: false,
        disabled: false,
        createdSecret: { secret, id: secretId, prefix: secret.slice(0, 8) },
        allowedUserGroupIds: [],
        secrets: [{ id: secretId, secret, prefix: secret.slice(0, 8) }],
      };

      state.store.upsertClient(stored);
      return sendJson(res, 201, publicClient(stored, true));
    }

    const clientMatch = pathname.match(new RegExp(`^${clientsPath}/([^/]+)$`));
    if (clientMatch) {
      const id = decodeURIComponent(clientMatch[1]);
      const client = state.store.getClient(id);
      if (!client) {
        return v3
          ? sendJson(res, 404, {
              title: "Not Found",
              status: 404,
              detail: "Client not found",
            })
          : sendText(res, 404, "client not found");
      }

      if (method === "GET") {
        return sendJson(res, 200, publicClient(client));
      }

      if (method === "PUT" || method === "PATCH") {
        if (v3 && method === "PUT") {
          return sendJson(res, 405, {
            title: "Method Not Allowed",
            status: 405,
            detail: "Use PATCH to update a client",
          });
        }

        if (!v3 && method === "PATCH") {
          return sendText(res, 405, "method not allowed");
        }

        const body = (await readJson(req)) as Record<string, unknown>;
        if (typeof body.name === "string") client.name = body.name.slice(0, 50);
        if (body.callbackURLs !== undefined) {
          client.callbackURLs = Array.isArray(body.callbackURLs)
            ? (body.callbackURLs as string[])
            : [];
        }

        if (body.launchURL !== undefined) {
          client.launchURL =
            typeof body.launchURL === "string" && body.launchURL
              ? body.launchURL
              : null;
        }

        if (body.logoUrl !== undefined) {
          client.hasLogo = Boolean(
            typeof body.logoUrl === "string" && body.logoUrl.trim(),
          );
        }

        if (body.darkLogoUrl !== undefined) {
          client.hasDarkLogo = Boolean(
            typeof body.darkLogoUrl === "string" && body.darkLogoUrl.trim(),
          );
        }

        if (typeof body.isPublic === "boolean") client.isPublic = body.isPublic;
        if (typeof body.pkceEnabled === "boolean")
          client.pkceEnabled = body.pkceEnabled;

        if (typeof body.skipConsent === "boolean")
          client.skipConsent = body.skipConsent;

        if (typeof body.isGroupRestricted === "boolean") {
          client.isGroupRestricted = body.isGroupRestricted;
        }

        state.store.upsertClient(client);
        return sendJson(res, 200, publicClient(client));
      }
    }

    const logoMatch = pathname.match(
      new RegExp(`^${clientsPath}/([^/]+)/logo$`),
    );

    if (method === "DELETE" && logoMatch) {
      const id = decodeURIComponent(logoMatch[1]);
      const client = state.store.getClient(id);
      if (!client) return sendText(res, 404, "client not found");

      const light = url.searchParams.get("light") !== "false";
      if (light) client.hasLogo = false;
      else client.hasDarkLogo = false;

      state.store.upsertClient(client);
      return sendText(res, 204, "");
    }

    const groupsMatch = pathname.match(
      new RegExp(`^${clientsPath}/([^/]+)/allowed-user-groups$`),
    );

    if (method === "PUT" && groupsMatch) {
      const id = decodeURIComponent(groupsMatch[1]);
      const client = state.store.getClient(id);
      if (!client) return sendText(res, 404, "client not found");

      const body = (await readJson(req)) as { userGroupIds?: string[] };
      client.allowedUserGroupIds = Array.isArray(body.userGroupIds)
        ? body.userGroupIds
        : [];

      client.isGroupRestricted = client.allowedUserGroupIds.length > 0;
      state.store.upsertClient(client);
      return sendJson(res, 200, { ok: true });
    }

    const secretsMatch = pathname.match(
      new RegExp(`^${clientsPath}/([^/]+)/secrets$`),
    );

    if (method === "POST" && secretsMatch) {
      const id = decodeURIComponent(secretsMatch[1]);
      const client = state.store.getClient(id);
      if (!client) return sendText(res, 404, "client not found");

      const secret = `mock-secret-${randomBytes(8).toString("hex")}`;
      const secretId = randomUUID();
      client.secrets.push({
        id: secretId,
        secret,
        prefix: secret.slice(0, 8),
      });

      state.store.upsertClient(client);
      return sendJson(res, 201, {
        id: secretId,
        secret,
        prefix: secret.slice(0, 8),
      });
    }

    return sendText(res, 404, `mock pocket-id: ${method} ${pathname}`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return sendText(res, 500, message);
  }
}

function paginate<T>(
  url: URL,
  items: T[],
  fallbackLimit = 20,
): {
  data: T[];
  pagination: {
    currentPage: number;
    totalPages: number;
    totalItems: number;
    itemsPerPage: number;
  };
} {
  const page = Math.max(
    1,
    Number(url.searchParams.get("pagination[page]") ?? 1) || 1,
  );

  const limit = Math.max(
    1,
    Math.min(
      100,
      Number(url.searchParams.get("pagination[limit]") ?? fallbackLimit) ||
        fallbackLimit,
    ),
  );

  const totalPages = Math.max(1, Math.ceil(items.length / limit));
  const start = (page - 1) * limit;

  return {
    data: items.slice(start, start + limit),
    pagination: {
      currentPage: page,
      totalPages,
      totalItems: items.length,
      itemsPerPage: limit,
    },
  };
}

function publicClient(
  client: StoredClient,
  includeCreated = false,
): PocketIdOidcClient {
  return {
    id: client.id,
    name: client.name,
    callbackURLs: client.callbackURLs,
    launchURL: client.launchURL,
    isPublic: client.isPublic,
    pkceEnabled: client.pkceEnabled,
    skipConsent: client.skipConsent,
    hasLogo: client.hasLogo,
    hasDarkLogo: client.hasDarkLogo,
    isGroupRestricted: client.isGroupRestricted,
    disabled: client.disabled,
    ...(includeCreated && client.createdSecret
      ? { createdSecret: client.createdSecret }
      : {}),
  };
}
