import { describe, expect, it } from "vitest";
import { buildAcmeIssuer } from "../src/caddy/acme.js";

describe("buildAcmeIssuer", () => {
  it("builds a plain ACME issuer with email", () => {
    expect(buildAcmeIssuer({ email: "ops@example.com" })).toEqual({
      module: "acme",
      email: "ops@example.com",
    });
  });

  it("prefers DNS-01 and disables HTTP / TLS-ALPN when a provider is set", () => {
    const issuer = buildAcmeIssuer({
      email: "ops@example.com",
      dnsProvider: { name: "cloudflare", api_token: "tok" },
    });

    expect(issuer).toEqual({
      module: "acme",
      email: "ops@example.com",
      challenges: {
        dns: {
          provider: { name: "cloudflare", api_token: "tok" },
        },
        http: { disabled: true },
        "tls-alpn": { disabled: true },
      },
    });
  });
});
