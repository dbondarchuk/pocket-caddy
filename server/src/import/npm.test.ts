import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildNpmUpstream,
  detectsAuthentikForwardAuth,
  parseNpmSqlite,
} from "./npm.js";

const SAMPLE =
  process.env.NPM_SAMPLE_DB ||
  path.join(process.env.HOME || "/tmp", "Downloads/database.sqlite");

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
  it("parses a real NPM database when present", async () => {
    const fs = await import("node:fs");
    if (!fs.existsSync(SAMPLE)) {
      return;
    }

    try {
      const preview = parseNpmSqlite(SAMPLE);
      expect(preview.summary.proxyHosts).toBeGreaterThan(0);
      expect(preview.sites.length).toBeGreaterThan(0);
      expect(preview.sites.every((s) => s.hostname && s.upstream)).toBe(true);
      const https = preview.sites.filter((s) =>
        s.upstream.startsWith("https://"),
      );

      expect(https.length).toBeGreaterThan(0);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("NODE_MODULE_VERSION")) return;

      throw err;
    }
  });
});
