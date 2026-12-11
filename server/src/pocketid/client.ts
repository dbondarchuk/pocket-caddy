export type PocketIdApiVersion = "v2" | "v3";

export type PocketIdGroup = {
  id: string;
  name: string;
  friendlyName?: string;
  userCount?: number;
};

export type PocketIdOidcClient = {
  id: string;
  name: string;
  callbackURLs?: string[] | null;
  launchURL?: string | null;
  isPublic?: boolean;
  pkceEnabled?: boolean;
  skipConsent?: boolean;
  hasLogo?: boolean;
  hasDarkLogo?: boolean;
  createdSecret?: { secret?: string; id?: string; prefix?: string };
  isGroupRestricted?: boolean;
  disabled?: boolean;
};

export type PocketIdLogoPreset = {
  name: string;
  reference: string;
  logoUrl: string;
  darkLogoUrl?: string | null;
};

export type CreateOidcClientInput = {
  name: string;
  callbackURLs: string[];
  /** App home / launch URL shown in Pocket ID */
  launchURL?: string;
  /** Remote image URL; Pocket ID downloads and stores as the light logo */
  logoUrl?: string;
  darkLogoUrl?: string;
  isPublic?: boolean;
  pkceEnabled?: boolean;
  skipConsent?: boolean;
};

type ListResponse<T> = {
  data?: T[];
  items?: T[];
  pagination?: { totalPages?: number; currentPage?: number };
};

/** Normalize a hostname or URL into an https launch URL. */
export function oidcLaunchUrl(hostnameOrUrl: string): string {
  const v = hostnameOrUrl.trim().replace(/\/+$/, "");
  if (!v) return "";
  if (/^https?:\/\//i.test(v)) return v;

  return `https://${v}`;
}

function enc(id: string): string {
  return encodeURIComponent(id);
}

/**
 * Pocket ID v3 moved admin routes under `/api/admin` and dropped `oidc`
 * from client paths. Sign-in endpoints such as `/api/oidc/token` are unchanged.
 * v2 keeps the original paths. Updates on v3 are JSON merge patches.
 */
function paths(version: PocketIdApiVersion) {
  const clients = version === "v3" ? "/api/admin/clients" : "/api/oidc/clients";

  return {
    groups: version === "v3" ? "/api/admin/user-groups" : "/api/user-groups",
    logoPresets:
      version === "v3" ? "/api/admin/logo-presets" : "/api/oidc/logo-presets",
    clients,
    client: (id: string) => `${clients}/${enc(id)}`,
    /** Public logo. v3 serves this outside the admin prefix. */
    publicLogo: (id: string) =>
      version === "v3"
        ? `/api/clients/${enc(id)}/logo`
        : `/api/oidc/clients/${enc(id)}/logo`,
    /** Authenticated logo delete. */
    adminLogo: (id: string) =>
      version === "v3"
        ? `/api/admin/clients/${enc(id)}/logo`
        : `/api/oidc/clients/${enc(id)}/logo`,
    allowedGroups: (id: string) => `${clients}/${enc(id)}/allowed-user-groups`,
    secrets: (id: string) => `${clients}/${enc(id)}/secrets`,
    updateMethod: version === "v3" ? "PATCH" : "PUT",
    updateContentType:
      version === "v3" ? "application/merge-patch+json" : "application/json",
  };
}

function unwrapList<T>(data: T[] | ListResponse<T> | undefined): T[] {
  if (Array.isArray(data)) return data;
  if (data?.data && Array.isArray(data.data)) return data.data;
  if (data?.items && Array.isArray(data.items)) return data.items;

  return [];
}

function totalPagesOf<T>(data: T[] | ListResponse<T> | undefined): number {
  if (!Array.isArray(data) && data?.pagination?.totalPages) {
    return data.pagination.totalPages;
  }

  return 1;
}

function pocketIdError(
  method: string,
  path: string,
  status: number,
  text: string,
): string {
  let detail = text.slice(0, 400);
  try {
    const parsed = JSON.parse(text) as {
      detail?: unknown;
      error?: unknown;
      message?: unknown;
    };

    const message = [parsed.detail, parsed.error, parsed.message].find(
      (value) => typeof value === "string" && value.trim(),
    );

    if (typeof message === "string") detail = message.trim();
  } catch {
    // Plain-text v2 errors stay as the response body.
  }

  return `Pocket ID ${method} ${path} failed (${status}): ${detail}`;
}

export class PocketIdClient {
  private version: PocketIdApiVersion | null = null;
  private versionPromise: Promise<PocketIdApiVersion> | null = null;

  constructor(
    private baseUrl: string,
    private apiKey: string,
    private timeoutMs = 15_000,
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    contentType?: string,
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          "X-API-KEY": this.apiKey,
          accept: "application/json",
          ...(body !== undefined
            ? { "content-type": contentType ?? "application/json" }
            : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });

      const text = await res.text();
      if (!res.ok) {
        throw new Error(pocketIdError(method, path, res.status, text));
      }

      if (!text) return undefined as T;

      return JSON.parse(text) as T;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * v3 answers `/api/admin/user-groups` (200, or 401/403 for a bad key).
   * v2 has no such route and returns 404 before auth.
   */
  private resolveVersion(): Promise<PocketIdApiVersion> {
    if (this.version) return Promise.resolve(this.version);

    if (!this.versionPromise) {
      this.versionPromise = this.detectVersion()
        .then((version) => {
          this.version = version;
          return version;
        })
        .catch((err) => {
          this.versionPromise = null;
          throw err;
        });
    }

    return this.versionPromise;
  }

  private async detectVersion(): Promise<PocketIdApiVersion> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await fetch(
        `${this.baseUrl}/api/admin/user-groups?pagination[page]=1&pagination[limit]=1`,
        {
          method: "GET",
          headers: {
            "X-API-KEY": this.apiKey,
            accept: "application/json",
          },
          signal: controller.signal,
        },
      );

      if (res.status === 404) return "v2";

      if (res.status >= 500) {
        const text = await res.text();
        throw new Error(
          pocketIdError("GET", "/api/admin/user-groups", res.status, text),
        );
      }

      return "v3";
    } finally {
      clearTimeout(timer);
    }
  }

  /** Detected Pocket ID admin API generation. */
  async apiVersion(): Promise<PocketIdApiVersion> {
    return this.resolveVersion();
  }

  async validate(): Promise<{ ok: boolean; error?: string }> {
    try {
      await this.listGroups();
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async listGroups(): Promise<PocketIdGroup[]> {
    const api = paths(await this.resolveVersion());
    return this.listPages<PocketIdGroup>(api.groups);
  }

  get base(): string {
    return this.baseUrl;
  }

  /** Public logo URL served by Pocket ID (usually unauthenticated). */
  async clientLogoUrl(clientId: string, light = true): Promise<string> {
    const api = paths(await this.resolveVersion());
    const qs = light ? "light=true" : "light=false";
    return `${this.baseUrl}${api.publicLogo(clientId)}?${qs}`;
  }

  async searchLogoPresets(search = ""): Promise<PocketIdLogoPreset[]> {
    const api = paths(await this.resolveVersion());
    const qs = new URLSearchParams();
    if (search.trim()) qs.set("search", search.trim());
    const path = qs.size
      ? `${api.logoPresets}?${qs.toString()}`
      : api.logoPresets;

    try {
      const data = await this.request<
        PocketIdLogoPreset[] | { data?: PocketIdLogoPreset[] }
      >("GET", path);

      if (Array.isArray(data)) return data;
      if (Array.isArray(data?.data)) return data.data;

      return [];
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      // Older Pocket ID builds or a disabled icon library
      if (/\(404\)|\(501\)|disabled|unavailable/i.test(message)) {
        return [];
      }

      throw err;
    }
  }

  async createOidcClient(
    input: CreateOidcClientInput,
  ): Promise<PocketIdOidcClient> {
    const api = paths(await this.resolveVersion());
    const launchURL = input.launchURL?.trim()
      ? oidcLaunchUrl(input.launchURL)
      : undefined;

    const logoUrl = input.logoUrl?.trim() || undefined;
    const darkLogoUrl = input.darkLogoUrl?.trim() || undefined;
    return this.request<PocketIdOidcClient>("POST", api.clients, {
      name: input.name,
      callbackURLs: input.callbackURLs,
      ...(launchURL ? { launchURL } : {}),
      ...(logoUrl ? { logoUrl } : {}),
      ...(darkLogoUrl ? { darkLogoUrl } : {}),
      isPublic: input.isPublic ?? false,
      pkceEnabled: input.pkceEnabled ?? false,
      skipConsent: input.skipConsent ?? true,
    });
  }

  async listOidcClients(): Promise<PocketIdOidcClient[]> {
    const api = paths(await this.resolveVersion());
    return this.listPages<PocketIdOidcClient>(api.clients, {
      "sort[column]": "name",
      "sort[direction]": "asc",
    });
  }

  async updateOidcClient(
    clientId: string,
    patch: {
      name: string;
      callbackURLs?: string[];
      launchURL?: string | null;
      logoUrl?: string | null;
      darkLogoUrl?: string | null;
      isPublic?: boolean;
      pkceEnabled?: boolean;
      skipConsent?: boolean;
      isGroupRestricted?: boolean;
    },
  ): Promise<PocketIdOidcClient> {
    const api = paths(await this.resolveVersion());
    const body: Record<string, unknown> = {
      name: patch.name,
    };

    if (patch.isPublic !== undefined) body.isPublic = patch.isPublic;
    if (patch.pkceEnabled !== undefined) body.pkceEnabled = patch.pkceEnabled;
    if (patch.skipConsent !== undefined) body.skipConsent = patch.skipConsent;

    if (patch.isGroupRestricted !== undefined) {
      body.isGroupRestricted = patch.isGroupRestricted;
    }

    if (patch.callbackURLs !== undefined)
      body.callbackURLs = patch.callbackURLs;

    if (patch.launchURL !== undefined) {
      body.launchURL = patch.launchURL ? oidcLaunchUrl(patch.launchURL) : null;
    }

    if (patch.logoUrl !== undefined) {
      body.logoUrl = patch.logoUrl?.trim() || null;
    }

    if (patch.darkLogoUrl !== undefined) {
      body.darkLogoUrl = patch.darkLogoUrl?.trim() || null;
    }

    return this.request(
      api.updateMethod,
      api.client(clientId),
      body,
      api.updateContentType,
    );
  }

  async deleteClientLogo(clientId: string, light = true): Promise<void> {
    const api = paths(await this.resolveVersion());
    const qs = light ? "light=true" : "light=false";
    await this.request("DELETE", `${api.adminLogo(clientId)}?${qs}`);
  }

  /**
   * Apply remote logo URLs (Pocket ID downloads them) or clear stored logos.
   */
  async syncOidcClientLogos(
    clientId: string,
    opts: {
      logoUrl?: string | null;
      darkLogoUrl?: string | null;
    },
  ): Promise<void> {
    const logoUrl = opts.logoUrl?.trim() || "";
    const darkLogoUrl = opts.darkLogoUrl?.trim() || "";
    const client = await this.getOidcClient(clientId);

    if (!logoUrl && !darkLogoUrl) {
      if (client.hasLogo) await this.deleteClientLogo(clientId, true);
      if (client.hasDarkLogo) await this.deleteClientLogo(clientId, false);
      return;
    }

    await this.updateOidcClient(clientId, {
      name: client.name,
      callbackURLs: Array.isArray(client.callbackURLs)
        ? client.callbackURLs
        : [],
      launchURL: client.launchURL,
      isPublic: client.isPublic ?? false,
      pkceEnabled: client.pkceEnabled ?? false,
      skipConsent: client.skipConsent ?? true,
      isGroupRestricted: client.isGroupRestricted ?? false,
      ...(logoUrl ? { logoUrl } : {}),
      ...(darkLogoUrl ? { darkLogoUrl } : {}),
    });

    // Preset without a dark variant: drop a stale dark logo
    if (logoUrl && !darkLogoUrl && client.hasDarkLogo) {
      await this.deleteClientLogo(clientId, false);
    }
  }

  /**
   * Ensure callback URL is registered; optionally set launch URL / display name.
   */
  async ensureCallbackUrl(
    clientId: string,
    callbackUrl: string,
    launchURL?: string,
    name?: string,
  ): Promise<PocketIdOidcClient> {
    const client = await this.getOidcClient(clientId);
    const existing = Array.isArray(client.callbackURLs)
      ? client.callbackURLs
      : [];

    const nextCallbacks = existing.includes(callbackUrl)
      ? existing
      : [...existing, callbackUrl];

    const desiredLaunch = launchURL?.trim()
      ? oidcLaunchUrl(launchURL)
      : undefined;

    const desiredName = name?.trim().slice(0, 50) || undefined;
    const needsLaunch =
      Boolean(desiredLaunch) &&
      (!client.launchURL || client.launchURL !== desiredLaunch);

    const needsCallbacks = nextCallbacks.length !== existing.length;
    const needsName = Boolean(desiredName) && client.name !== desiredName;

    if (!needsCallbacks && !needsLaunch && !needsName) return client;

    return this.updateOidcClient(clientId, {
      name: desiredName || client.name,
      callbackURLs: nextCallbacks,
      ...(needsLaunch ? { launchURL: desiredLaunch } : {}),
      isPublic: client.isPublic ?? false,
      pkceEnabled: client.pkceEnabled ?? false,
      skipConsent: client.skipConsent ?? true,
    });
  }

  /** Update OIDC client display name (and optional launch URL) without touching callbacks. */
  async syncOidcClientName(
    clientId: string,
    name: string,
    launchURL?: string,
  ): Promise<PocketIdOidcClient> {
    const client = await this.getOidcClient(clientId);
    const desiredName = name.trim().slice(0, 50) || client.name;
    const desiredLaunch = launchURL?.trim()
      ? oidcLaunchUrl(launchURL)
      : undefined;

    const needsName = client.name !== desiredName;
    const needsLaunch =
      Boolean(desiredLaunch) && client.launchURL !== desiredLaunch;

    if (!needsName && !needsLaunch) return client;

    return this.updateOidcClient(clientId, {
      name: desiredName,
      callbackURLs: Array.isArray(client.callbackURLs)
        ? client.callbackURLs
        : [],
      ...(needsLaunch ? { launchURL: desiredLaunch } : {}),
      isPublic: client.isPublic ?? false,
      pkceEnabled: client.pkceEnabled ?? false,
      skipConsent: client.skipConsent ?? true,
    });
  }

  async updateAllowedGroups(
    clientId: string,
    groupIds: string[],
  ): Promise<void> {
    const api = paths(await this.resolveVersion());
    await this.request("PUT", api.allowedGroups(clientId), {
      userGroupIds: groupIds,
    });
  }

  async createClientSecret(
    clientId: string,
  ): Promise<{ secret: string; id?: string }> {
    const api = paths(await this.resolveVersion());
    const data = await this.request<{ secret?: string; id?: string }>(
      "POST",
      api.secrets(clientId),
      {},
    );

    if (!data?.secret) {
      throw new Error("Pocket ID did not return a client secret");
    }

    return { secret: data.secret, id: data.id };
  }

  async getOidcClient(clientId: string): Promise<PocketIdOidcClient> {
    const api = paths(await this.resolveVersion());
    return this.request("GET", api.client(clientId));
  }

  discoveryUrl(): string {
    return `${this.baseUrl}/.well-known/openid-configuration`;
  }

  private async listPages<T>(
    path: string,
    extra?: Record<string, string>,
  ): Promise<T[]> {
    const all: T[] = [];
    let page = 1;
    const limit = 100;
    for (;;) {
      const qs = new URLSearchParams({
        "pagination[page]": String(page),
        "pagination[limit]": String(limit),
        ...extra,
      });

      const data = await this.request<T[] | ListResponse<T>>(
        "GET",
        `${path}?${qs.toString()}`,
      );

      const batch = unwrapList(data);
      all.push(...batch);
      const totalPages = totalPagesOf(data);
      if (page >= totalPages || batch.length < limit) break;

      page += 1;
      if (page > 50) break;
    }

    return all;
  }
}
