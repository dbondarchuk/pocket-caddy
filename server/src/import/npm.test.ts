import Database from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildNpmRedirectUrl,
  buildNpmUpstream,
  detectsAuthentikForwardAuth,
  parseNpmSqlite,
} from "./npm.js";

const SAMPLE =
  process.env.NPM_SAMPLE_DB ||
  path.join(process.env.HOME || "/tmp", "Downloads/database.sqlite");

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
});

function writeNpmFixture(opts?: {
  withRedirect?: boolean;
  preservePath?: boolean;
}): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pocket-caddy-npm-test-"));
  tempDirs.push(dir);
  const file = path.join(dir, "database.sqlite");
  const db = new Database(file);
  try {
    db.exec(`
      CREATE TABLE proxy_host (
        id INTEGER PRIMARY KEY,
        is_deleted INTEGER NOT NULL DEFAULT 0,
        domain_names TEXT NOT NULL,
        forward_host TEXT NOT NULL,
        forward_port INTEGER NOT NULL,
        forward_scheme TEXT NOT NULL,
        certificate_id INTEGER NOT NULL DEFAULT 0,
        ssl_forced INTEGER NOT NULL DEFAULT 0,
        allow_websocket_upgrade INTEGER NOT NULL DEFAULT 1,
        enabled INTEGER NOT NULL DEFAULT 1,
        hsts_enabled INTEGER NOT NULL DEFAULT 0,
        locations TEXT,
        access_list_id INTEGER NOT NULL DEFAULT 0,
        advanced_config TEXT
      );
      CREATE TABLE redirection_host (
        id INTEGER PRIMARY KEY,
        is_deleted INTEGER NOT NULL DEFAULT 0,
        domain_names TEXT NOT NULL,
        forward_domain_name TEXT NOT NULL,
        forward_scheme TEXT NOT NULL,
        forward_http_code INTEGER NOT NULL DEFAULT 302,
        preserve_path INTEGER NOT NULL DEFAULT 1,
        certificate_id INTEGER NOT NULL DEFAULT 0,
        ssl_forced INTEGER NOT NULL DEFAULT 0,
        enabled INTEGER NOT NULL DEFAULT 1
      );
    `);

    db.prepare(
      `INSERT INTO proxy_host (
         id, domain_names, forward_host, forward_port, forward_scheme,
         certificate_id, ssl_forced, allow_websocket_upgrade, enabled
       ) VALUES (1, ?, 'app', 3000, 'http', 1, 1, 1, 1)`,
    ).run(JSON.stringify(["app.example.com"]));

    if (opts?.withRedirect !== false) {
      db.prepare(
        `INSERT INTO redirection_host (
           id, domain_names, forward_domain_name, forward_scheme,
           forward_http_code, preserve_path, certificate_id, ssl_forced, enabled
         ) VALUES (10, ?, 'new.example.com/docs', '$scheme', 301, ?, 1, 1, 1)`,
      ).run(
        JSON.stringify(["old.example.com"]),
        opts?.preservePath === false ? 0 : 1,
      );
    }
  } finally {
    db.close();
  }

  return file;
}

describe("buildNpmUpstream", () => {
  it("keeps http as host:port", () => {
    expect(buildNpmUpstream("http", "192.168.0.1", 80)).toBe("192.168.0.1:80");
  });

  it("prefixes https scheme for TLS upstreams", () => {
    expect(buildNpmUpstream("https", "192.168.0.158", 8971)).toBe(
      "https://192.168.0.158:8971",
    );
  });
});

describe("buildNpmRedirectUrl", () => {
  it("maps $scheme to https", () => {
    expect(
      buildNpmRedirectUrl("$scheme", "new.example.com", {
        sslForced: true,
        hasCert: true,
      }),
    ).toBe("https://new.example.com");
  });

  it("keeps an absolute forward domain", () => {
    expect(
      buildNpmRedirectUrl("http", "https://already.example.com/path"),
    ).toBe("https://already.example.com/path");
  });
});

describe("detectsAuthentikForwardAuth", () => {
  it("detects auth_request outpost snippets", () => {
    expect(
      detectsAuthentikForwardAuth(`
        auth_request /outpost.goauthentik.io/auth/nginx;
        error_page 401 = @goauthentik_proxy_signin;
      `),
    ).toBe(true);
  });

  it("ignores unrelated advanced config", () => {
    expect(
      detectsAuthentikForwardAuth(
        "proxy_buffers 8 16k;\nproxy_buffer_size 32k;",
      ),
    ).toBe(false);
  });
});

describe("parseNpmSqlite", () => {
  it("imports redirection_host rows as redirect sites", () => {
    const file = writeNpmFixture({ withRedirect: true, preservePath: true });
    const preview = parseNpmSqlite(file);

    expect(preview.summary.proxyHosts).toBe(1);
    expect(preview.summary.redirections).toBe(1);
    expect(preview.summary.sites).toBe(2);
    expect(
      preview.warnings.some((w) =>
        w.message.toLowerCase().includes("redirection host"),
      ),
    ).toBe(false);

    const proxy = preview.sites.find((s) => s.hostname === "app.example.com");
    expect(proxy).toMatchObject({
      kind: "proxy",
      upstream: "app:3000",
      authMode: "none",
    });

    const redirect = preview.sites.find(
      (s) => s.hostname === "old.example.com",
    );

    expect(redirect).toMatchObject({
      kind: "redirect",
      upstream: "",
      redirectUrl: "https://new.example.com/docs",
      redirectPreservePath: true,
      redirectStatusCode: 301,
      authMode: "none",
      npmRedirectionHostId: 10,
    });
  });

  it("honors preserve_path=0 on redirection hosts", () => {
    const file = writeNpmFixture({ preservePath: false });
    const preview = parseNpmSqlite(file);
    const redirect = preview.sites.find(
      (s) => s.hostname === "old.example.com",
    );

    expect(redirect?.redirectPreservePath).toBe(false);
  });

  it("parses a real NPM database when present", async () => {
    if (!fs.existsSync(SAMPLE)) {
      return;
    }

    try {
      const preview = parseNpmSqlite(SAMPLE);
      expect(preview.summary.proxyHosts).toBeGreaterThan(0);
      expect(preview.sites.length).toBeGreaterThan(0);
      expect(
        preview.sites
          .filter((s) => (s.kind ?? "proxy") === "proxy")
          .every((s) => s.hostname && s.upstream),
      ).toBe(true);

      const https = preview.sites.filter((s) =>
        (s.upstream || "").startsWith("https://"),
      );

      expect(https.length).toBeGreaterThan(0);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("NODE_MODULE_VERSION")) return;

      throw err;
    }
  });
});
