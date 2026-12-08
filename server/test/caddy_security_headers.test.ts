import { describe, expect, it } from "vitest";
import {
  AUTHENTIK_CLAIM_HEADERS,
  FORWARD_AUTH_CLAIM_HEADERS,
  buildForwardAuthHandlers,
  buildRedirectHandlers,
  normalizeCustomHeaders,
  normalizeRedirectUrl,
  normalizeRootRedirect,
  splitCustomHeaders,
  withRootRedirect,
} from "../src/security/caddySecurity.js";

describe("splitCustomHeaders", () => {
  it("maps forwarded identity headers to Pocket ID claims", () => {
    const { claimInjections, proxyHeaders } = splitCustomHeaders(
      FORWARD_AUTH_CLAIM_HEADERS,
    );

    expect(proxyHeaders).toEqual([]);
    expect(claimInjections).toEqual(
      expect.arrayContaining([
        {
          header: "X-Forwarded-User",
          field: "userinfo|preferred_username",
        },
        { header: "X-Forwarded-Groups", field: "userinfo|groups" },
        { header: "X-Forwarded-Email", field: "email" },
        { header: "X-Forwarded-Name", field: "name" },
      ]),
    );
  });

  it("still maps legacy Authentik header placeholders to Pocket ID groups", () => {
    const { claimInjections } = splitCustomHeaders(AUTHENTIK_CLAIM_HEADERS);

    expect(claimInjections).toEqual(
      expect.arrayContaining([
        {
          header: "X-authentik-username",
          field: "userinfo|preferred_username",
        },
        { header: "X-authentik-groups", field: "userinfo|groups" },
        { header: "X-authentik-email", field: "email" },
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

describe("buildRedirectHandlers", () => {
  it("preserves path and query by default", () => {
    const handlers = buildRedirectHandlers({
      redirectUrl: "https://new.example.com/app",
      statusCode: 301,
    });

    expect(handlers).toEqual([
      {
        handler: "static_response",
        status_code: 301,
        headers: {
          Location: ["https://new.example.com/app{http.request.uri}"],
        },
      },
    ]);
  });

  it("can redirect to a fixed URL without preserving path", () => {
    const handlers = buildRedirectHandlers({
      redirectUrl: "https://new.example.com/",
      preservePath: false,
      statusCode: 302,
    });

    expect(handlers).toEqual([
      {
        handler: "static_response",
        status_code: 302,
        headers: { Location: ["https://new.example.com"] },
      },
    ]);
  });

  it("returns 503 when the site is disabled", () => {
    const handlers = buildRedirectHandlers({
      redirectUrl: "https://new.example.com",
      enabled: false,
    });

    expect(handlers).toEqual([
      {
        handler: "static_response",
        status_code: 503,
        body: "This site is temporarily disabled.",
      },
    ]);
  });

  it("normalizes trailing slashes on the base URL", () => {
    expect(normalizeRedirectUrl("https://new.example.com/app/")).toBe(
      "https://new.example.com/app",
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
  it("injects Pocket ID group claims for forwarded headers", () => {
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
      customHeaders: FORWARD_AUTH_CLAIM_HEADERS,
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
      "groups",
    );

    expect(config.authentication_portals[0].ui.auto_redirect_url).toBe(
      "/admin",
    );

    expect(config.authorization_policies[0].header_injection_configs).toEqual(
      expect.arrayContaining([
        {
          header: "X-Forwarded-User",
          field: "userinfo|preferred_username",
        },
        { header: "X-Forwarded-Groups", field: "userinfo|groups" },
      ]),
    );
  });
});
