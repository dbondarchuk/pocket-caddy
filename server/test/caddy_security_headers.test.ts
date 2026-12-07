import { describe, expect, it } from "vitest";
import {
  AUTHENTIK_CLAIM_HEADERS,
  buildForwardAuthHandlers,
  normalizeCustomHeaders,
  normalizeRootRedirect,
  splitCustomHeaders,
  withRootRedirect,
} from "../src/security/caddySecurity.js";

describe("splitCustomHeaders", () => {
  it("maps Authentik username to preferred_username claim inject", () => {
    const { claimInjections, proxyHeaders } = splitCustomHeaders(
      AUTHENTIK_CLAIM_HEADERS,
    );

    expect(proxyHeaders).toEqual([]);
    expect(claimInjections).toEqual(
      expect.arrayContaining([
        {
          header: "X-authentik-username",
          field: "userinfo|preferred_username",
        },
        { header: "X-authentik-email", field: "email" },
        { header: "X-authentik-groups", field: "roles" },
        { header: "X-authentik-name", field: "name" },
        { header: "X-authentik-uid", field: "sub" },
      ]),
    );
  });

  it("keeps static headers for reverse_proxy", () => {
    const { claimInjections, proxyHeaders } = splitCustomHeaders([
      { name: "X-Custom", value: "static" },
      { name: "X-User", value: "{http.auth.user.email}" },
    ]);

    expect(claimInjections).toEqual([{ header: "X-User", field: "email" }]);
    expect(proxyHeaders).toEqual([{ name: "X-Custom", value: "static" }]);
  });
});

describe("normalizeCustomHeaders", () => {
  it("rejects duplicates and invalid names", () => {
    expect(() =>
      normalizeCustomHeaders([
        { name: "X-A", value: "1" },
        { name: "x-a", value: "2" },
      ]),
    ).toThrow(/Duplicate/i);

    expect(() =>
      normalizeCustomHeaders([{ name: "Bad Name", value: "1" }]),
    ).toThrow(/Invalid header name/i);
  });
});

describe("normalizeRootRedirect", () => {
  it("accepts relative paths and rejects absolute URLs", () => {
    expect(normalizeRootRedirect("")).toBe("");
    expect(normalizeRootRedirect("/")).toBe("");
    expect(normalizeRootRedirect("/admin")).toBe("/admin");
    expect(() => normalizeRootRedirect("https://evil.example")).toThrow(
      /relative path/i,
    );
    expect(() => normalizeRootRedirect("//evil.example")).toThrow(
      /relative path/i,
    );
  });
});

describe("withRootRedirect", () => {
  it("wraps handlers with an exact-/ redirect", () => {
    const handlers = withRootRedirect([{ handler: "reverse_proxy" }], "/admin");

    expect(handlers).toHaveLength(1);
    expect(handlers[0]).toMatchObject({
      handler: "subroute",
      routes: [
        {
          match: [{ path: ["/"] }],
          handle: [
            {
              handler: "static_response",
              status_code: 302,
              headers: { Location: ["/admin"] },
            },
          ],
        },
        { handle: [{ handler: "reverse_proxy" }] },
      ],
    });
  });
});

describe("buildForwardAuthHandlers", () => {
  it("injects claim headers and trusts redirects for the site host", () => {
    const { globalSecurity } = buildForwardAuthHandlers({
      siteId: "site_1",
      hostname: "app.example.com",
      upstream: "app:3000",
      pocketIdIssuer: "https://id.example.com",
      clientId: "cid",
      clientSecret: "secret",
      protectMode: "all",
      pathPatterns: [],
      jwtKey: "test-jwt-key-0123456789abcdef",
      rootRedirect: "/admin",
      customHeaders: AUTHENTIK_CLAIM_HEADERS,
    });

    const config = globalSecurity.config as {
      identity_providers: Array<{ params: { user_info_fields: string[] } }>;
      authentication_portals: Array<{
        trusted_login_redirect_uri_configs: string[];
        ui: { auto_redirect_url: string };
      }>;
      authorization_policies: Array<{
        header_injection_configs: Array<{ header: string; field: string }>;
      }>;
    };

    expect(config.identity_providers[0].params.user_info_fields).toContain(
      "preferred_username",
    );
    expect(config.authentication_portals[0].ui.auto_redirect_url).toBe(
      "/admin",
    );
    expect(
      config.authentication_portals[0].trusted_login_redirect_uri_configs
        .length,
    ).toBeGreaterThan(0);
    expect(
      config.authorization_policies[0].header_injection_configs,
    ).toEqual(
      expect.arrayContaining([
        {
          header: "X-authentik-username",
          field: "userinfo|preferred_username",
        },
      ]),
    );
  });
});
