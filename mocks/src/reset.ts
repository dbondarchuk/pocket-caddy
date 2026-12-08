#!/usr/bin/env node
/**
 * Delete mock SQLite DBs (and optional TLS) so the next start re-seeds defaults.
 *
 *   npm run reset -w @pocket-caddy/mocks
 *   npm run mocks:reset
 *
 * Env:
 *   MOCK_RESET_TLS=1  also remove TLS material under data/tls
 */
import fs from "node:fs";
import path from "node:path";
import {
  CADDY_DB_PATH,
  MOCKS_DATA_DIR,
  MOCKS_TLS_DIR,
  POCKETID_DB_PATH,
} from "./paths.js";

function rmQuiet(filePath: string): void {
  for (const p of [
    filePath,
    `${filePath}-wal`,
    `${filePath}-shm`,
    `${filePath}-journal`,
  ]) {
    try {
      fs.unlinkSync(p);
      console.log(`removed ${p}`);
    } catch {
      // missing is fine
    }
  }
}

rmQuiet(CADDY_DB_PATH);
rmQuiet(POCKETID_DB_PATH);

if (process.env.MOCK_RESET_TLS === "1") {
  try {
    fs.rmSync(MOCKS_TLS_DIR, { recursive: true, force: true });
    console.log(`removed ${MOCKS_TLS_DIR}`);
  } catch {
    // ignore
  }
}

const snippet = path.join(MOCKS_DATA_DIR, "env.snippet");
try {
  fs.unlinkSync(snippet);
  console.log(`removed ${snippet}`);
} catch {
  // ignore
}

console.log("Mock state cleared. Next `npm run mocks` will re-seed empty DBs.");
