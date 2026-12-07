import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadEnv } from "../src/config/env.js";
import { SettingsStore } from "../src/config/settings.js";
import { createDb } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { OnboardingService } from "../src/onboarding/service.js";

describe("onboarding persistence", () => {
  it("resumes after restart", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pc-"));
    const { db, sqlite } = createDb(dir);
    runMigrations(sqlite);
    const onboarding = new OnboardingService(db);
    onboarding.update({ step: "caddy", data: { foo: 1 } });
    sqlite.close();

    const again = createDb(dir);
    runMigrations(again.sqlite);
    const resumed = new OnboardingService(again.db).get();
    expect(resumed.step).toBe("caddy");
    expect(resumed.data.foo).toBe(1);
    again.sqlite.close();
  });

  it("does not overwrite saved settings from env on every seed", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pc-"));
    const { db, sqlite } = createDb(dir);
    runMigrations(sqlite);
    const env = loadEnv({
      ...process.env,
      POCKET_CADDY_SECRET_KEY: "dev-only-change-me-please",
      CADDY_ADMIN_URL: "https://env.example:2021",
    });

    const store = new SettingsStore(db, env.POCKET_CADDY_SECRET_KEY, env);
    store.seedFromEnv();
    store.patch({ caddyAdminUrl: "https://saved.example:2021" });
    store.seedFromEnv();
    expect(store.getAll().caddyAdminUrl).toBe("https://saved.example:2021");
    sqlite.close();
  });
});
