import path from "node:path";
import { fileURLToPath } from "node:url";

const packageRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

/** Runtime data for the mocks app (DBs, TLS, env.snippet). */
export const MOCKS_DATA_DIR =
  process.env.MOCK_DATA_DIR || path.join(packageRoot, "data");

export const MOCKS_TLS_DIR =
  process.env.MOCK_TLS_DIR || path.join(MOCKS_DATA_DIR, "tls");

export const CADDY_DB_PATH =
  process.env.MOCK_CADDY_DB || path.join(MOCKS_DATA_DIR, "caddy.db");

export const POCKETID_DB_PATH =
  process.env.MOCK_POCKETID_DB || path.join(MOCKS_DATA_DIR, "pocketid.db");

export { packageRoot as MOCKS_PACKAGE_ROOT };
