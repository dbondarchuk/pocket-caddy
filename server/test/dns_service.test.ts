import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createDb } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { DnsService } from "../src/dns/service.js";

function makeDns() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pc-dns-"));
  const { db, sqlite } = createDb(dir);
  runMigrations(sqlite);
  let applied = "";
  const dns = new DnsService(
    db,
    "test-secret",
    () => applied,
    (id) => {
      applied = id;
    },
  );

  return {
    dns,
    sqlite,
    applied: () => applied,
    setApplied: (id: string) => {
      applied = id;
    },
  };
}

describe("dns provider accounts", () => {
  it("stores several accounts and keeps exactly one default", () => {
    const { dns, sqlite } = makeDns();
    const first = dns.create({
      kind: "cloudflare",
      name: "Home",
      values: { api_token: "home-token" },
    });

    const second = dns.create({
      kind: "cloudflare",
      name: "Work",
      values: { api_token: "work-token" },
    });

    expect(first.isDefault).toBe(true);
    expect(second.isDefault).toBe(false);

    const listed = dns.listWithStatus([]);
    expect(listed.map((p) => p.name)).toEqual(["Home", "Work"]);
    expect(listed.filter((p) => p.isDefault)).toHaveLength(1);
    expect(listed[0].values).toEqual({});
    expect(listed[0].secretFieldsSet).toEqual(["api_token"]);
    expect(dns.getResolvedConfig(first.id)).toEqual({
      name: "cloudflare",
      api_token: "home-token",
    });

    dns.setDefault(second.id);
    const after = dns.listWithStatus([]);
    expect(after.find((p) => p.isDefault)?.id).toBe(second.id);
    expect(after.filter((p) => p.isDefault)).toHaveLength(1);

    dns.delete(second.id);
    const left = dns.listWithStatus([]);
    expect(left).toHaveLength(1);
    expect(left[0].id).toBe(first.id);
    expect(left[0].isDefault).toBe(true);
    sqlite.close();
  });

  it("keeps a blank secret and only marks the default as unapplied", () => {
    const { dns, sqlite, setApplied } = makeDns();
    const home = dns.create({
      kind: "porkbun",
      name: "Porkbun",
      values: { api_key: "key", api_secret_key: "secret" },
    });

    dns.create({
      kind: "gandi",
      name: "Gandi",
      values: { api_token: "gandi" },
    });

    dns.update(home.id, {
      name: "Porkbun home",
      values: { api_key: "", api_secret_key: "" },
    });

    expect(dns.getResolvedConfig(home.id)).toMatchObject({
      api_key: "key",
      api_secret_key: "secret",
    });

    expect(dns.listUnapplied().map((item) => item.id)).toEqual([
      `dns:${home.id}`,
    ]);

    setApplied(home.id);
    expect(dns.listUnapplied()).toEqual([]);
    sqlite.close();
  });

  it("discard restores the account Caddy already has", () => {
    const { dns, sqlite, setApplied } = makeDns();
    const home = dns.create({
      kind: "cloudflare",
      name: "Home",
      values: { api_token: "home" },
    });

    const work = dns.create({
      kind: "cloudflare",
      name: "Work",
      values: { api_token: "work" },
    });

    setApplied(home.id);
    dns.setDefault(work.id);
    expect(dns.listUnapplied()).toHaveLength(1);

    dns.discardUnapplied();
    expect(dns.listWithStatus([]).find((p) => p.isDefault)?.id).toBe(home.id);
    expect(dns.listUnapplied()).toEqual([]);
    sqlite.close();
  });
});
