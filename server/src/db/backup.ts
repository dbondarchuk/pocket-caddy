import type Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

export async function backupDatabase(
  sqlite: Database.Database,
  dataDir: string,
): Promise<{ path: string; size: number }> {
  const backupDir = path.join(dataDir, "backups");
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const dest = path.join(backupDir, `pocket-caddy-${stamp}.db`);
  await sqlite.backup(dest);
  const size = fs.statSync(dest).size;
  return { path: dest, size };
}

export function listBackups(dataDir: string) {
  const backupDir = path.join(dataDir, "backups");
  if (!fs.existsSync(backupDir)) return [];

  return fs
    .readdirSync(backupDir)
    .filter((f) => f.endsWith(".db"))
    .map((f) => {
      const p = path.join(backupDir, f);
      const st = fs.statSync(p);
      return { name: f, path: p, size: st.size, mtime: st.mtime };
    })
    .sort((a, b) => b.mtime.getTime() - a.mtime.getTime());
}
