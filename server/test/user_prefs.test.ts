import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { isSupportedLocale, UserPrefsService } from "../src/auth/userPrefs.js";
import { createDb } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});

function tempDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pc-prefs-"));
  dirs.push(dir);
  const { db, sqlite } = createDb(dir);
  runMigrations(sqlite);
  return { db, sqlite, prefs: new UserPrefsService(db) };
}

describe("isSupportedLocale", () => {
  it("accepts en and uk only", () => {
    expect(isSupportedLocale("en")).toBe(true);
    expect(isSupportedLocale("uk")).toBe(true);
    expect(isSupportedLocale("de")).toBe(false);
    expect(isSupportedLocale("")).toBe(false);
  });
});

describe("UserPrefsService", () => {
  it("returns null when no prefs row exists", () => {
    const { prefs, sqlite } = tempDb();
    expect(prefs.getLocale("user-1")).toBeNull();
    sqlite.close();
  });

  it("persists and reads locale per user_sub", () => {
    const { prefs, sqlite } = tempDb();
    expect(prefs.setLocale("user-a", "uk")).toBe("uk");
    expect(prefs.getLocale("user-a")).toBe("uk");
    expect(prefs.getLocale("user-b")).toBeNull();
    sqlite.close();
  });

  it("updates locale on conflict for the same user", () => {
    const { prefs, sqlite } = tempDb();
    prefs.setLocale("user-a", "en");
    prefs.setLocale("user-a", "uk");
    expect(prefs.getLocale("user-a")).toBe("uk");
    sqlite.close();
  });

  it("survives reopen of the database", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pc-prefs-"));
    dirs.push(dir);

    const first = createDb(dir);
    runMigrations(first.sqlite);
    new UserPrefsService(first.db).setLocale("user-a", "uk");
    first.sqlite.close();

    const second = createDb(dir);
    runMigrations(second.sqlite);
    expect(new UserPrefsService(second.db).getLocale("user-a")).toBe("uk");
    second.sqlite.close();
  });
});
