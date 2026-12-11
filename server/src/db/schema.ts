import { sql } from "drizzle-orm";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
});

export const secrets = sqliteTable("secrets", {
  key: text("key").primaryKey(),
  ciphertext: text("ciphertext").notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
});

export const onboarding = sqliteTable("onboarding", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  step: text("step").notNull().default("welcome"),
  status: text("status").notNull().default("in_progress"), // in_progress | completed
  dataJson: text("data_json").notNull().default("{}"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
});

export const sessions = sqliteTable("sessions", {
  id: text("id").primaryKey(),
  userSub: text("user_sub").notNull(),
  email: text("email"),
  name: text("name"),
  groupsJson: text("groups_json").notNull().default("[]"),
  csrfToken: text("csrf_token").notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
});

/** Per Pocket ID user preferences (locale, etc.) */
export const userPrefs = sqliteTable("user_prefs", {
  userSub: text("user_sub").primaryKey(),
  locale: text("locale").notNull().default("en"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
});

export const auditLog = sqliteTable("audit_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  action: text("action").notNull(),
  actor: text("actor"),
  detailJson: text("detail_json").notNull().default("{}"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
});

export const configSnapshots = sqliteTable("config_snapshots", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  label: text("label").notNull(),
  configJson: text("config_json").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
  createdBy: text("created_by"),
});

export const sitesMeta = sqliteTable("sites_meta", {
  id: text("id").primaryKey(),
  hostname: text("hostname").notNull(),
  /** Optional display name; also used for Pocket ID OIDC client naming */
  name: text("name").notNull().default(""),
  /** Selected icon URL (selfh.st / custom); synced to Pocket ID OIDC logo */
  iconUrl: text("icon_url").notNull().default(""),
  darkIconUrl: text("dark_icon_url").notNull().default(""),
  upstream: text("upstream").notNull().default(""),
  /** proxy = reverse proxy; redirect = host-level HTTP redirect */
  kind: text("kind").notNull().default("proxy"), // proxy | redirect
  /** Absolute redirect target base (redirect sites only) */
  redirectUrl: text("redirect_url").notNull().default(""),
  /** Append request path+query onto redirectUrl */
  redirectPreservePath: integer("redirect_preserve_path", { mode: "boolean" })
    .notNull()
    .default(true),
  /** 301 | 302 | 307 | 308 */
  redirectStatusCode: integer("redirect_status_code").notNull().default(302),
  authMode: text("auth_mode").notNull().default("none"), // none | app_oidc | forward_auth
  protectMode: text("protect_mode").default("all"), // all | include | exclude
  pathPatternsJson: text("path_patterns_json").default("[]"),
  pocketIdClientId: text("pocket_id_client_id"),
  allowedGroupsJson: text("allowed_groups_json").default("[]"),
  caddyRouteId: text("caddy_route_id"),
  sslEnabled: integer("ssl_enabled", { mode: "boolean" })
    .notNull()
    .default(true),
  /** new_host | existing_host | new_wildcard | existing_wildcard */
  certMode: text("cert_mode").notNull().default("new_host"),
  /** Subjects from the chosen TLS automation policy (JSON string[]) */
  certSubjectsJson: text("cert_subjects_json").notNull().default("[]"),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  websockets: integer("websockets", { mode: "boolean" })
    .notNull()
    .default(true),
  forceSsl: integer("force_ssl", { mode: "boolean" }).notNull().default(true),
  hsts: integer("hsts", { mode: "boolean" }).notNull().default(false),
  /** When set (e.g. /admin), HTTP requests to / 302-redirect here before proxying */
  rootRedirect: text("root_redirect").notNull().default(""),
  /** Upstream request headers: [{ name, value }] — values may use Caddy placeholders */
  customHeadersJson: text("custom_headers_json").notNull().default("[]"),
  /** Opt-in /.pocket-caddy/headers dump (forward auth only; always behind authorize) */
  headerDebugEnabled: integer("header_debug_enabled", { mode: "boolean" })
    .notNull()
    .default(false),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
});

export const dnsProviders = sqliteTable("dns_providers", {
  id: text("id").primaryKey(),
  /** Catalog id: cloudflare, porkbun, … */
  kind: text("kind").notNull().default(""),
  /** User-facing label. Several rows may share a kind. */
  name: text("name").notNull(),
  module: text("module").notNull(),
  configJson: text("config_json").notNull().default("{}"),
  hasSecrets: integer("has_secrets", { mode: "boolean" })
    .notNull()
    .default(false),
  isDefault: integer("is_default", { mode: "boolean" })
    .notNull()
    .default(false),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
});
