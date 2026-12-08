import { describe, expect, it } from "vitest";
import {
  listSiteSummaries,
  removeHostRoute,
  upsertHostRoute,
} from "../src/caddy/config.js";
import {
  normalizePathPattern,
  pathMatchers,
} from "../src/security/caddySecurity.js";

describe("caddy config patch", () => {
  it("preserves unrelated fields when upserting a site", () => {
    const config = {
      admin: { listen: "localhost:2019" },
      apps: {
        http: {
          servers: {
            srv0: {
              listen: [":443"],
              routes: [
                {
                  "@id": "other",
                  match: [{ host: ["other.example.com"] }],
                  handle: [{ handler: "static_response", body: "ok" }],
                  mystery: true,
                },
              ],
            },
          },
        },
        tls: { mysteryTls: 1 },
      },
    };

    const next = upsertHostRoute(config, {
      id: "site_a",
      hostname: "a.example.com",
      upstream: "app:3000",
    });

    expect((next.apps as { tls: unknown }).tls).toEqual({ mysteryTls: 1 });
    const routes = (
      next.apps as {
        http: { servers: { srv0: { routes: Array<Record<string, unknown>> } } };
      }
    ).http.servers.srv0.routes;

    // Existing site + new site + HTTP→HTTPS helper for the new site
    expect(routes).toHaveLength(3);
    expect(routes.find((r) => r.mystery === true)).toBeTruthy();
    expect(routes.some((r) => r["@id"] === "site_a")).toBe(true);
    const forceSsl = routes.find((r) => r["@id"] === "site_a__force_ssl");
    expect(forceSsl).toBeTruthy();
    expect(forceSsl?.match).toEqual([
      {
        host: ["a.example.com"],
        protocol: "http",
        not: [{ path: ["/.well-known/acme-challenge/*"] }],
      },
    ]);
  });

  it("hides __force_ssl helpers from site summaries", () => {
    const config = upsertHostRoute(
      {},
      {
        id: "pocketid_proxy",
        hostname: "id.example.com",
        upstream: "pocket-id:1411",
      },
    );

    const summaries = listSiteSummaries(config);
    expect(summaries).toHaveLength(1);
    expect(summaries[0]?.id).toBe("pocketid_proxy");
    expect(summaries[0]?.hosts).toEqual(["id.example.com"]);
  });

  it("removes by id without dropping others", () => {
    let config = upsertHostRoute(
      {},
      {
        id: "a",
        hostname: "a.example.com",
        upstream: "a:1",
      },
    );

    config = upsertHostRoute(config, {
      id: "b",
      hostname: "b.example.com",
      upstream: "b:1",
    });

    const next = removeHostRoute(config, "a");
    const routes = (
      next.apps as {
        http: { servers: { srv0: { routes: Array<{ "@id"?: string }> } } };
      }
    ).http.servers.srv0.routes;

    expect(routes.some((r) => r["@id"] === "a")).toBe(false);
    expect(routes.some((r) => r["@id"] === "a__force_ssl")).toBe(false);
    expect(routes.some((r) => r["@id"] === "b")).toBe(true);
    expect(routes.some((r) => r["@id"] === "b__force_ssl")).toBe(true);
  });
});

describe("forward auth path patterns", () => {
  it("normalizes wildcards", () => {
    expect(normalizePathPattern("api/*")).toBe("/api/*");
    expect(normalizePathPattern("/admin/**")).toBe("/admin/*");
  });

  it("builds include/exclude matchers", () => {
    expect(pathMatchers("all", [])).toEqual({ protectAll: true });
    expect(pathMatchers("include", ["/api/*"])).toEqual({
      protectAll: false,
      include: ["/api/*"],
    });

    expect(pathMatchers("exclude", ["/assets/*"])).toEqual({
      protectAll: false,
      exclude: ["/assets/*"],
    });
  });
});
