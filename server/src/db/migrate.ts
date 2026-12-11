import type Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function runMigrations(sqlite: Database.Database) {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      applied_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
    );
  `);

  // Source is server/src/db, the esbuild bundle is server/dist/index.js.
  const candidates = [
    path.resolve(__dirname, "../../../migrations"),
    path.resolve(__dirname, "../../migrations"),
    path.resolve(process.cwd(), "migrations"),
    path.resolve(process.cwd(), "../migrations"),
  ];

  const migrationsDir = candidates.find((p) => fs.existsSync(p));
  if (!migrationsDir) {
    applyBootstrapSchema(sqlite);
    return;
  }

  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  if (files.length === 0) {
    applyBootstrapSchema(sqlite);
    return;
  }

  const applied = new Set(
    (
      sqlite.prepare("SELECT id FROM schema_migrations").all() as Array<{
        id: string;
      }>
    ).map((r) => r.id),
  );

  for (const file of files) {
    if (applied.has(file)) continue;

    const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
    const tx = sqlite.transaction(() => {
      sqlite.exec(sql);
      sqlite.prepare("INSERT INTO schema_migrations (id) VALUES (?)").run(file);
    });

    tx();
  }
}

function applyBootstrapSchema(sqlite: Database.Database) {
  const id = "0000_bootstrap.sql";
  const exists = sqlite
    .prepare("SELECT 1 AS ok FROM schema_migrations WHERE id = ?")
    .get(id);

  if (exists) return;

  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
    );
    CREATE TABLE IF NOT EXISTS secrets (
      key TEXT PRIMARY KEY,
      ciphertext TEXT NOT NULL,
      updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
    );
    CREATE TABLE IF NOT EXISTS onboarding (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      step TEXT NOT NULL DEFAULT 'welcome',
      status TEXT NOT NULL DEFAULT 'in_progress',
      data_json TEXT NOT NULL DEFAULT '{}',
      updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
    );
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_sub TEXT NOT NULL,
      email TEXT,
      name TEXT,
      groups_json TEXT NOT NULL DEFAULT '[]',
      csrf_token TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
    );
    CREATE TABLE IF NOT EXISTS user_prefs (
      user_sub TEXT PRIMARY KEY,
      locale TEXT NOT NULL DEFAULT 'en',
      updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
    );
    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      action TEXT NOT NULL,
      actor TEXT,
      detail_json TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
    );
    CREATE TABLE IF NOT EXISTS config_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      label TEXT NOT NULL,
      config_json TEXT NOT NULL,
      created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
      created_by TEXT
    );
    CREATE TABLE IF NOT EXISTS sites_meta (
      id TEXT PRIMARY KEY,
      hostname TEXT NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      icon_url TEXT NOT NULL DEFAULT '',
      dark_icon_url TEXT NOT NULL DEFAULT '',
      upstream TEXT NOT NULL DEFAULT '',
      auth_mode TEXT NOT NULL DEFAULT 'none',
      protect_mode TEXT DEFAULT 'all',
      path_patterns_json TEXT DEFAULT '[]',
      pocket_id_client_id TEXT,
      allowed_groups_json TEXT DEFAULT '[]',
      caddy_route_id TEXT,
      ssl_enabled INTEGER NOT NULL DEFAULT 1,
      cert_mode TEXT NOT NULL DEFAULT 'new_host',
      cert_subjects_json TEXT NOT NULL DEFAULT '[]',
      enabled INTEGER NOT NULL DEFAULT 1,
      websockets INTEGER NOT NULL DEFAULT 1,
      force_ssl INTEGER NOT NULL DEFAULT 1,
      hsts INTEGER NOT NULL DEFAULT 0,
      root_redirect TEXT NOT NULL DEFAULT '',
      custom_headers_json TEXT NOT NULL DEFAULT '[]',
      header_debug_enabled INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
    );
    CREATE TABLE IF NOT EXISTS dns_providers (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL DEFAULT '',
      name TEXT NOT NULL,
      module TEXT NOT NULL,
      config_json TEXT NOT NULL DEFAULT '{}',
      has_secrets INTEGER NOT NULL DEFAULT 0,
      is_default INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
    );
  `);

  sqlite.prepare("INSERT INTO schema_migrations (id) VALUES (?)").run(id);
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (
  invokedPath === fileURLToPath(import.meta.url) &&
  path.basename(invokedPath).startsWith("migrate.")
) {
  const { loadEnv } = await import("../config/env.js");
  const { createDb } = await import("./client.js");
  const env = loadEnv();
  const { sqlite } = createDb(env.APP_DATA_DIR);
  runMigrations(sqlite);
  console.log("Migrations applied");
}
