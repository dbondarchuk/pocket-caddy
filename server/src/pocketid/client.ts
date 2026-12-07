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

/** Normalize a hostname or URL into an https launch URL. */
export function oidcLaunchUrl(hostnameOrUrl: string): string {
  const v = hostnameOrUrl.trim().replace(/\/+$/, "");
  if (!v) return "";
  if (/^https?:\/\//i.test(v)) return v;

  return `https://${v}`;
}

export class PocketIdClient {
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
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          "X-API-KEY": this.apiKey,
          accept: "application/json",
          ...(body ? { "content-type": "application/json" } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });

      const text = await res.text();
      if (!res.ok) {
        throw new Error(
          `Pocket ID ${method} ${path} failed (${res.status}): ${text.slice(0, 400)}`,
        );
      }

      if (!text) return undefined as T;

      return JSON.parse(text) as T;
    } finally {
      clearTimeout(timer);
    }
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
    const data = await this.request<
      PocketIdGroup[] | { data?: PocketIdGroup[]; items?: PocketIdGroup[] }
    >("GET", "/api/user-groups");

    if (Array.isArray(data)) return data;
    if (data?.data && Array.isArray(data.data)) return data.data;
    if (data?.items && Array.isArray(data.items)) return data.items;

    return [];
  }

  get base(): string {
    return this.baseUrl;
  }

  /** Public logo URL served by Pocket ID (usually unauthenticated). */
  clientLogoUrl(clientId: string, light = true): string {
    const qs = light ? "light=true" : "light=false";
    return `${this.baseUrl}/api/oidc/clients/${encodeURIComponent(clientId)}/logo?${qs}`;
  }

  async searchLogoPresets(search = ""): Promise<PocketIdLogoPreset[]> {
    const qs = new URLSearchParams();
    if (search.trim()) qs.set("search", search.trim());
    const path = qs.size
      ? `/api/oidc/logo-presets?${qs.toString()}`
      : "/api/oidc/logo-presets";

    try {
      const data = await this.request<
        PocketIdLogoPreset[] | { data?: PocketIdLogoPreset[] }
      >("GET", path);

      if (Array.isArray(data)) return data;
      if (Array.isArray(data?.data)) return data.data;

      return [];
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      // Older Pocket ID builds or disabled icon library
      if (/\(404\)|\(501\)|disabled|unavailable/i.test(message)) {
        return [];
      }

      throw err;
    }
  }

  async createOidcClient(
    input: CreateOidcClientInput,
  ): Promise<PocketIdOidcClient> {
    const launchURL = input.launchURL?.trim()
      ? oidcLaunchUrl(input.launchURL)
      : undefined;

    const logoUrl = input.logoUrl?.trim() || undefined;
    const darkLogoUrl = input.darkLogoUrl?.trim() || undefined;
    return this.request<PocketIdOidcClient>("POST", "/api/oidc/clients", {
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
    const all: PocketIdOidcClient[] = [];
    let page = 1;
    const limit = 100;
    for (;;) {
      const qs = new URLSearchParams({
        "pagination[page]": String(page),
        "pagination[limit]": String(limit),
        "sort[column]": "name",
        "sort[direction]": "asc",
      });

      const data = await this.request<
        | PocketIdOidcClient[]
        | {
            data?: PocketIdOidcClient[];
            pagination?: { totalPages?: number; currentPage?: number };
          }
      >("GET", `/api/oidc/clients?${qs.toString()}`);

      const batch = Array.isArray(data)
        ? data
        : Array.isArray(data?.data)
          ? data.data
          : [];

      all.push(...batch);
      const totalPages =
        !Array.isArray(data) && data?.pagination?.totalPages
          ? data.pagination.totalPages
          : 1;

      if (page >= totalPages || batch.length < limit) break;

      page += 1;
      if (page > 50) break;
    }

    return all;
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
    const body: Record<string, unknown> = {
      name: patch.name,
      isPublic: patch.isPublic,
      pkceEnabled: patch.pkceEnabled,
      skipConsent: patch.skipConsent,
    };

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
      "PUT",
      `/api/oidc/clients/${encodeURIComponent(clientId)}`,
      body,
    );
  }

  async deleteClientLogo(clientId: string, light = true): Promise<void> {
    const qs = light ? "light=true" : "light=false";
    await this.request(
      "DELETE",
      `/api/oidc/clients/${encodeURIComponent(clientId)}/logo?${qs}`,
    );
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
    await this.request(
      "PUT",
      `/api/oidc/clients/${encodeURIComponent(clientId)}/allowed-user-groups`,
      { userGroupIds: groupIds },
    );
  }

  async createClientSecret(
    clientId: string,
  ): Promise<{ secret: string; id?: string }> {
    const data = await this.request<{ secret?: string; id?: string }>(
      "POST",
      `/api/oidc/clients/${encodeURIComponent(clientId)}/secrets`,
      {},
    );

    if (!data?.secret) {
      throw new Error("Pocket ID did not return a client secret");
    }

    return { secret: data.secret, id: data.id };
  }

  async getOidcClient(clientId: string): Promise<PocketIdOidcClient> {
    return this.request(
      "GET",
      `/api/oidc/clients/${encodeURIComponent(clientId)}`,
    );
  }

  discoveryUrl(): string {
    return `${this.baseUrl}/.well-known/openid-configuration`;
  }
}
