import { describe, expect, it } from "vitest";
import { buildAcmeIssuer, mergeDns01TlsPolicy } from "../src/caddy/acme.js";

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

describe("mergeDns01TlsPolicy", () => {
  it("replaces policies for the same hostname subjects", () => {
    const config: Record<string, unknown> = {
      apps: {
        tls: {
          automation: {
            policies: [
              {
                subjects: ["caddy.example.com"],
                issuers: [{ module: "internal" }],
              },
              {
                subjects: ["other.example.com"],
                issuers: [{ module: "internal" }],
              },
            ],
          },
        },
      },
    };

    mergeDns01TlsPolicy(config, {
      hostname: "caddy.example.com",
      email: "ops@example.com",
      dnsProvider: { name: "cloudflare", api_token: "tok" },
    });

    const policies = (
      config.apps as {
        tls: { automation: { policies: Array<{ subjects?: string[] }> } };
      }
    ).tls.automation.policies;

    expect(policies).toHaveLength(2);
    expect(policies[0]?.subjects).toEqual(["other.example.com"]);
    expect(policies[1]?.subjects).toEqual(["caddy.example.com"]);
  });
});
