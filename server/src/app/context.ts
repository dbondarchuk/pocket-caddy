import { AuditService } from "../audit/log.js";
import { SessionService } from "../auth/session.js";
import { UserPrefsService } from "../auth/userPrefs.js";
import { CaddyClient } from "../caddy/client.js";
import type { Env } from "../config/env.js";
import { SettingsStore } from "../config/settings.js";
import type { AppDb } from "../db/client.js";
import { DnsService } from "../dns/service.js";
import { OnboardingService } from "../onboarding/service.js";
import { PocketIdClient } from "../pocketid/client.js";
import { SitesService } from "../sites/service.js";

export type AppContext = {
  env: Env;
  db: AppDb;
  settings: SettingsStore;
  audit: AuditService;
  onboarding: OnboardingService;
  sessions: SessionService;
  userPrefs: UserPrefsService;
  sites: SitesService;
  dns: DnsService;
};

export function createCaddyFromSettings(
  settings: SettingsStore,
): CaddyClient | null {
  const s = settings.getAll();
  const cert = settings.getSecret("caddy_client_cert");
  const key = settings.getSecret("caddy_client_key");
  if (!s.caddyAdminUrl || !cert || !key) return null;

  return new CaddyClient({
    adminUrl: s.caddyAdminUrl,
    clientCertPem: cert,
    clientKeyPem: key,
    caCertPem: settings.getSecret("caddy_ca_cert"),
  });
}

export function createPocketIdFromSettings(
  settings: SettingsStore,
): PocketIdClient | null {
  const s = settings.getAll();
  const key = settings.getSecret("pocket_id_api_key");
  if (!s.pocketIdUrl || !key) return null;

  return new PocketIdClient(s.pocketIdUrl, key);
}
