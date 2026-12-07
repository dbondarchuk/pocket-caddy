import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadEnv } from "../src/config/env.js";
import { SettingsStore } from "../src/config/settings.js";
import { createDb } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";

describe("secret leakage", () => {
  it("publicView never includes secret material", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pc-"));
    const { db, sqlite } = createDb(dir);
    runMigrations(sqlite);
    const env = loadEnv({
      ...process.env,
      POCKET_CADDY_SECRET_KEY: "dev-only-change-me-please",
    });

    const store = new SettingsStore(db, env.POCKET_CADDY_SECRET_KEY, env);
    store.setSecret("pocket_id_api_key", "super-secret-key-value");
    store.setSecret(
      "caddy_client_key",
      "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----",
    );

    const view = JSON.stringify(store.publicView());
    expect(view).not.toContain("super-secret-key-value");
    expect(view).not.toContain("BEGIN PRIVATE KEY");
    expect(store.publicView().secrets.pocketIdApiKey).toBe(true);
    sqlite.close();
  });
});
