import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

export const DEFAULT_CADDY_CONFIG: Record<string, unknown> = {
  admin: {
    listen: "localhost:2019",
  },
  apps: {
    http: {
      servers: {
        srv0: {
          listen: [":443", ":80"],
          routes: [],
        },
      },
    },
    tls: {
      automation: {},
    },
  },
};

export type CaddyStore = {
  dbPath: string;
  getConfig: () => Record<string, unknown>;
  setConfig: (config: Record<string, unknown>) => void;
  close: () => void;
};

export function openCaddyStore(opts: {
  dbPath: string;
  initialConfig?: Record<string, unknown>;
}): CaddyStore {
  const dbPath = opts.dbPath;
  if (dbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.exec(`
    CREATE TABLE IF NOT EXISTS kv (
      key TEXT PRIMARY KEY NOT NULL,
      value TEXT NOT NULL
    );
  `);

  const getStmt = db.prepare("SELECT value FROM kv WHERE key = ?");
  const setStmt = db.prepare(
    "INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  );

  const existing = getStmt.get("config") as { value: string } | undefined;
  if (!existing) {
    setStmt.run(
      "config",
      JSON.stringify(opts.initialConfig ?? DEFAULT_CADDY_CONFIG),
    );
  }

  return {
    dbPath,
    getConfig: () => {
      const row = getStmt.get("config") as { value: string } | undefined;
      if (!row) return structuredClone(DEFAULT_CADDY_CONFIG);

      return JSON.parse(row.value) as Record<string, unknown>;
    },
    setConfig: (config) => {
      setStmt.run("config", JSON.stringify(config));
    },
    close: () => {
      db.close();
    },
  };
}
