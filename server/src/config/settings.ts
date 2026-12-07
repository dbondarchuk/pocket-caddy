import { eq } from "drizzle-orm";
import fs from "node:fs";
import type { AppDb } from "../db/client.js";
import { secrets, settings } from "../db/schema.js";
import { decryptSecret, encryptSecret } from "../secrets/crypto.js";
import type { Env } from "./env.js";

export type PersistedSettings = {
  caddyAdminUrl: string;
  pocketIdUrl: string;
  pocketCaddyDomain: string;
  /** Let’s Encrypt / ACME contact email for cert issuance */
  acmeEmail: string;
  authEnabled: boolean;
  authGroup: string;
  authVerified: boolean;
  oidcClientId: string;
  onboardingComplete: boolean;
  dnsAppliedProviderId: string;
};

const DEFAULTS: PersistedSettings = {
  caddyAdminUrl: "",
  pocketIdUrl: "",
  pocketCaddyDomain: "",
  acmeEmail: "",
  authEnabled: false,
  authGroup: "",
  authVerified: false,
  oidcClientId: "",
  onboardingComplete: false,
  dnsAppliedProviderId: "",
};

const SECRET_KEYS = [
  "caddy_client_cert",
  "caddy_client_key",
  "caddy_ca_cert",
  "pocket_id_api_key",
  "oidc_client_secret",
] as const;

export type SecretKey = (typeof SECRET_KEYS)[number] | (string & {});

export function siteOidcSecretKey(siteId: string): string {
  return `site_oidc_secret:${siteId}`;
}

export class SettingsStore {
  constructor(
    private db: AppDb,
    private secretKey: string,
    private env: Env,
  ) {}

  /** Seed env into DB only for keys that have never been saved. */
  seedFromEnv(): void {
    const existing = this.getAll();
    const seeds: Partial<PersistedSettings> = {};

    if (!this.hasKey("caddyAdminUrl") && this.env.CADDY_ADMIN_URL) {
      seeds.caddyAdminUrl = this.env.CADDY_ADMIN_URL;
    }

    if (!this.hasKey("pocketIdUrl") && this.env.POCKET_ID_URL) {
      seeds.pocketIdUrl = this.env.POCKET_ID_URL;
    }

    if (!this.hasKey("pocketCaddyDomain") && this.env.POCKET_CADDY_DOMAIN) {
      seeds.pocketCaddyDomain = this.env.POCKET_CADDY_DOMAIN;
    }

    if (!this.hasKey("authEnabled")) {
      seeds.authEnabled = this.env.POCKET_CADDY_AUTH_ENABLED;
    }

    if (!this.hasKey("authGroup") && this.env.POCKET_CADDY_AUTH_GROUP) {
      seeds.authGroup = this.env.POCKET_CADDY_AUTH_GROUP;
    }

    if (!this.hasKey("acmeEmail") && this.env.ACME_EMAIL) {
      seeds.acmeEmail = this.env.ACME_EMAIL;
    }

    if (Object.keys(seeds).length) {
      this.patch(seeds);
    }

    if (!this.hasSecret("caddy_client_cert") && this.env.CADDY_CLIENT_CERT) {
      this.setSecret(
        "caddy_client_cert",
        this.readMaybeFile(this.env.CADDY_CLIENT_CERT),
      );
    }

    if (!this.hasSecret("caddy_client_key") && this.env.CADDY_CLIENT_KEY) {
      this.setSecret(
        "caddy_client_key",
        this.readMaybeFile(this.env.CADDY_CLIENT_KEY),
      );
    }

    if (!this.hasSecret("caddy_ca_cert") && this.env.CADDY_CA_CERT) {
      this.setSecret(
        "caddy_ca_cert",
        this.readMaybeFile(this.env.CADDY_CA_CERT),
      );
    }

    if (!this.hasSecret("pocket_id_api_key") && this.env.POCKET_ID_API_KEY) {
      this.setSecret("pocket_id_api_key", this.env.POCKET_ID_API_KEY);
    }

    // Ensure domain default exists for UI
    if (!existing.pocketCaddyDomain && !seeds.pocketCaddyDomain) {
      this.patch({ pocketCaddyDomain: this.env.POCKET_CADDY_DOMAIN });
    }
  }

  private readMaybeFile(value: string): string {
    if (!value) return "";
    if (value.includes("BEGIN ") || value.length > 200) return value;

    try {
      if (fs.existsSync(value)) return fs.readFileSync(value, "utf8");
    } catch {
      /* treat as inline */
    }

    return value;
  }

  hasKey(key: keyof PersistedSettings): boolean {
    const row = this.db
      .select()
      .from(settings)
      .where(eq(settings.key, key))
      .get();

    return Boolean(row);
  }

  getAll(): PersistedSettings {
    const rows = this.db.select().from(settings).all();
    const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    return {
      caddyAdminUrl: map.caddyAdminUrl ?? DEFAULTS.caddyAdminUrl,
      pocketIdUrl: map.pocketIdUrl ?? DEFAULTS.pocketIdUrl,
      pocketCaddyDomain:
        map.pocketCaddyDomain ??
        this.env.POCKET_CADDY_DOMAIN ??
        DEFAULTS.pocketCaddyDomain,
      acmeEmail: map.acmeEmail ?? this.env.ACME_EMAIL ?? DEFAULTS.acmeEmail,
      authEnabled: (map.authEnabled ?? String(DEFAULTS.authEnabled)) === "true",
      authGroup: map.authGroup ?? DEFAULTS.authGroup,
      authVerified: (map.authVerified ?? "false") === "true",
      oidcClientId: map.oidcClientId ?? DEFAULTS.oidcClientId,
      onboardingComplete: (map.onboardingComplete ?? "false") === "true",
      dnsAppliedProviderId:
        map.dnsAppliedProviderId ?? DEFAULTS.dnsAppliedProviderId,
    };
  }

  patch(partial: Partial<PersistedSettings>): PersistedSettings {
    for (const [key, value] of Object.entries(partial)) {
      if (value === undefined) continue;

      const stored =
        typeof value === "boolean" ? String(value) : String(value ?? "");

      this.db
        .insert(settings)
        .values({ key, value: stored, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: settings.key,
          set: { value: stored, updatedAt: new Date() },
        })
        .run();
    }

    return this.getAll();
  }

  hasSecret(key: SecretKey): boolean {
    return Boolean(
      this.db.select().from(secrets).where(eq(secrets.key, key)).get(),
    );
  }

  setSecret(key: SecretKey, plaintext: string): void {
    const ciphertext = encryptSecret(this.secretKey, plaintext);
    this.db
      .insert(secrets)
      .values({ key, ciphertext, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: secrets.key,
        set: { ciphertext, updatedAt: new Date() },
      })
      .run();
  }

  getSecret(key: SecretKey): string | null {
    const row = this.db
      .select()
      .from(secrets)
      .where(eq(secrets.key, key))
      .get();

    if (!row) return null;

    return decryptSecret(this.secretKey, row.ciphertext);
  }

  deleteSecret(key: SecretKey): void {
    this.db.delete(secrets).where(eq(secrets.key, key)).run();
  }

  /** Public view: never includes secret values. */
  publicView() {
    const s = this.getAll();
    return {
      ...s,
      hasOidcClient: Boolean(
        s.oidcClientId && this.hasSecret("oidc_client_secret"),
      ),
      secrets: {
        caddyClientCert: this.hasSecret("caddy_client_cert"),
        caddyClientKey: this.hasSecret("caddy_client_key"),
        caddyCaCert: this.hasSecret("caddy_ca_cert"),
        pocketIdApiKey: this.hasSecret("pocket_id_api_key"),
        oidcClientSecret: this.hasSecret("oidc_client_secret"),
      },
    };
  }
}
