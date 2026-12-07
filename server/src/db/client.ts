import Database, { type Database as SqliteDatabase } from "better-sqlite3";
import {
  drizzle,
  type BetterSQLite3Database,
} from "drizzle-orm/better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import * as schema from "./schema.js";

export type AppDb = BetterSQLite3Database<typeof schema>;

export function createDb(dataDir: string): {
  db: AppDb;
  sqlite: SqliteDatabase;
  dbPath: string;
} {
  fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, "pocket-caddy.db");
  const sqlite = new Database(dbPath);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  sqlite.pragma("synchronous = NORMAL");

  const db = drizzle(sqlite, { schema });
  return { db, sqlite, dbPath };
}
