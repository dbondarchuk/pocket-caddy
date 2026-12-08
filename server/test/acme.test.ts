import { describe, expect, it } from "vitest";
import {
  buildAcmeIssuer,
  coveringWildcardSubjects,
  ensureTlsPolicyForMode,
  hostnameCoveredBySubjects,
  listTlsCertOptions,
  mergeDns01TlsPolicy,
  orderTlsAutomationPolicies,
  registrableApex,
  wildcardSubject,
} from "../src/caddy/acme.js";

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

describe("registrableApex / wildcardSubject", () => {
  it("derives two-label apex from nested hostnames", () => {
    expect(registrableApex("caddy.bondarchuk.casa")).toBe("bondarchuk.casa");
    expect(registrableApex("app.dev.example.com")).toBe("example.com");
    expect(registrableApex("example.com")).toBe("example.com");
  });

  it("builds covering wildcard subjects as apex + *.apex", () => {
    expect(wildcardSubject("bondarchuk.casa")).toBe("*.bondarchuk.casa");
    expect(coveringWildcardSubjects("caddy.bondarchuk.casa")).toEqual([
      "bondarchuk.casa",
      "*.bondarchuk.casa",
    ]);
  });
});

describe("hostnameCoveredBySubjects", () => {
  it("matches exact host subjects", () => {
    expect(
      hostnameCoveredBySubjects("app.example.com", ["app.example.com"]),
    ).toBe(true);

    expect(
      hostnameCoveredBySubjects("app.example.com", ["other.example.com"]),
    ).toBe(false);
  });

  it("matches single-label wildcards under apex", () => {
    expect(
      hostnameCoveredBySubjects("caddy.example.com", [
        "example.com",
        "*.example.com",
      ]),
    ).toBe(true);

    expect(
      hostnameCoveredBySubjects("deep.sub.example.com", ["*.example.com"]),
    ).toBe(false);

    expect(hostnameCoveredBySubjects("example.com", ["*.example.com"])).toBe(
      false,
    );
  });
});

describe("ensureTlsPolicyForMode", () => {
  const dnsProvider = { name: "porkbun", api_key: "k", api_secret_key: "s" };

  function configWithPolicies(
    policies: Array<{ subjects: string[] }>,
  ): Record<string, unknown> {
    return {
      apps: {
        tls: {
          automation: { policies },
        },
      },
    };
  }

  it("merges a host-specific DNS-01 policy for new_host when DNS is set", () => {
    const config = configWithPolicies([]);
    const result = ensureTlsPolicyForMode(config, {
      hostname: "caddy.example.com",
      mode: "new_host",
      dnsProvider,
      email: "ops@example.com",
    });

    expect(result.changed).toBe(true);
    expect(result.subjects).toEqual(["caddy.example.com"]);

    const policies = (
      result.config.apps as {
        tls: { automation: { policies: Array<{ subjects?: string[] }> } };
      }
    ).tls.automation.policies;

    expect(policies.some((p) => p.subjects?.[0] === "caddy.example.com")).toBe(
      true,
    );
  });

  it("keeps subject-specific policies before a catch-all (Caddy first-match)", () => {
    const config = configWithPolicies([]);
    const apps = config.apps as {
      tls: { automation: { policies: Array<Record<string, unknown>> } };
    };

    apps.tls.automation.policies = [
      {
        "@id": "pocket-caddy-dns-default",
        issuers: [{ module: "acme", challenges: { http: { disabled: true } } }],
      },
    ];

    const result = ensureTlsPolicyForMode(config, {
      hostname: "id.example.com",
      mode: "new_host",
      dnsProvider: null,
      email: "http@example.com",
    });

    const policies = (
      result.config.apps as {
        tls: {
          automation: {
            policies: Array<{
              "@id"?: string;
              subjects?: string[];
              issuers?: Array<{ challenges?: unknown }>;
            }>;
          };
        };
      }
    ).tls.automation.policies;

    expect(policies.map((p) => p["@id"] ?? p.subjects?.[0])).toEqual([
      "pocket-caddy-host-id-example-com",
      "pocket-caddy-dns-default",
    ]);

    expect(policies[0]?.issuers?.[0]?.challenges).toBeUndefined();
  });

  it("orderTlsAutomationPolicies moves catch-alls to the end", () => {
    expect(
      orderTlsAutomationPolicies([
        { "@id": "default", subjects: [] },
        { "@id": "host", subjects: ["a.example.com"] },
        { subjects: undefined },
        { "@id": "wild", subjects: ["*.example.com"] },
      ]).map((p) => p["@id"] ?? "anon"),
    ).toEqual(["host", "wild", "default", "anon"]);
  });

  it("writes an HTTP-01 host policy (no DNS challenges) for new_host without DNS provider", () => {
    const config = configWithPolicies([]);
    const result = ensureTlsPolicyForMode(config, {
      hostname: "caddy.example.com",
      mode: "new_host",
      email: "override@example.com",
    });

    expect(result.changed).toBe(true);
    expect(result.subjects).toEqual(["caddy.example.com"]);

    const policies = (
      result.config.apps as {
        tls: {
          automation: {
            policies: Array<{
              subjects?: string[];
              issuers?: Array<{
                email?: string;
                challenges?: { http?: { disabled?: boolean } };
              }>;
            }>;
          };
        };
      }
    ).tls.automation.policies;

    expect(policies).toHaveLength(1);
    expect(policies[0]?.subjects).toEqual(["caddy.example.com"]);
    expect(policies[0]?.issuers?.[0]?.email).toBe("override@example.com");
    expect(policies[0]?.issuers?.[0]?.challenges?.http?.disabled).not.toBe(
      true,
    );
  });

  it("replaces an existing DNS-01 host policy when applying HTTP-01 new_host", () => {
    const config = configWithPolicies([
      {
        subjects: ["id.example.com"],
        // stale DNS-01 shape — ensureTlsPolicyForMode only needs subjects for overlap
      },
    ]);

    // Seed a real DNS-01 issuer so we can assert HTTP is no longer disabled.
    const apps = config.apps as {
      tls: {
        automation: {
          policies: Array<Record<string, unknown>>;
        };
      };
    };

    apps.tls.automation.policies[0] = {
      "@id": "pocket-caddy-host-id-example-com",
      subjects: ["id.example.com"],
      issuers: [
        {
          module: "acme",
          email: "old@example.com",
          challenges: {
            dns: { provider: dnsProvider },
            http: { disabled: true },
            "tls-alpn": { disabled: true },
          },
        },
      ],
    };

    const result = ensureTlsPolicyForMode(config, {
      hostname: "id.example.com",
      mode: "new_host",
      dnsProvider: null,
      email: "http@example.com",
    });

    expect(result.changed).toBe(true);

    const policies = (
      result.config.apps as {
        tls: {
          automation: {
            policies: Array<{
              subjects?: string[];
              issuers?: Array<{
                email?: string;
                challenges?: {
                  dns?: unknown;
                  http?: { disabled?: boolean };
                };
              }>;
            }>;
          };
        };
      }
    ).tls.automation.policies;

    expect(policies).toHaveLength(1);
    expect(policies[0]?.subjects).toEqual(["id.example.com"]);
    expect(policies[0]?.issuers?.[0]?.email).toBe("http@example.com");
    expect(policies[0]?.issuers?.[0]?.challenges?.dns).toBeUndefined();
    expect(policies[0]?.issuers?.[0]?.challenges?.http?.disabled).not.toBe(
      true,
    );
  });

  it("stores ACME email override on the DNS-01 issuer for new_host", () => {
    const config = configWithPolicies([]);
    const result = ensureTlsPolicyForMode(config, {
      hostname: "caddy.example.com",
      mode: "new_host",
      dnsProvider,
      email: "override@example.com",
    });

    const policies = (
      result.config.apps as {
        tls: {
          automation: {
            policies: Array<{ issuers?: Array<{ email?: string }> }>;
          };
        };
      }
    ).tls.automation.policies;

    expect(policies[0]?.issuers?.[0]?.email).toBe("override@example.com");
  });

  it("merges apex + wildcard subjects for new_wildcard", () => {
    const config = configWithPolicies([]);
    const result = ensureTlsPolicyForMode(config, {
      hostname: "caddy.example.com",
      mode: "new_wildcard",
      dnsProvider,
      email: "ops@example.com",
    });

    expect(result.changed).toBe(true);
    expect(result.subjects).toEqual(["example.com", "*.example.com"]);
  });

  it("throws for new_wildcard without DNS provider", () => {
    expect(() =>
      ensureTlsPolicyForMode(configWithPolicies([]), {
        hostname: "caddy.example.com",
        mode: "new_wildcard",
      }),
    ).toThrow(/DNS-01 provider/i);
  });

  it("reuses an existing host policy without changing config", () => {
    const config = configWithPolicies([
      { subjects: ["caddy.example.com"] },
      { subjects: ["other.example.com"] },
    ]);

    const before = JSON.stringify(config);

    const result = ensureTlsPolicyForMode(config, {
      hostname: "caddy.example.com",
      mode: "existing_host",
    });

    expect(result.changed).toBe(false);
    expect(result.subjects).toEqual(["caddy.example.com"]);
    expect(JSON.stringify(result.config)).toBe(before);
  });

  it("throws when existing_host has no matching policy", () => {
    expect(() =>
      ensureTlsPolicyForMode(configWithPolicies([]), {
        hostname: "caddy.example.com",
        mode: "existing_host",
      }),
    ).toThrow(/No existing TLS automation policy/i);
  });

  it("reuses an existing wildcard covering the host", () => {
    const config = configWithPolicies([
      { subjects: ["example.com", "*.example.com"] },
    ]);

    const before = JSON.stringify(config);

    const result = ensureTlsPolicyForMode(config, {
      hostname: "caddy.example.com",
      mode: "existing_wildcard",
    });

    expect(result.changed).toBe(false);
    expect(result.subjects).toEqual(["example.com", "*.example.com"]);
    expect(JSON.stringify(result.config)).toBe(before);
  });

  it("throws when existing_wildcard has no covering policy", () => {
    expect(() =>
      ensureTlsPolicyForMode(
        configWithPolicies([{ subjects: ["other.com", "*.other.com"] }]),
        {
          hostname: "caddy.example.com",
          mode: "existing_wildcard",
        },
      ),
    ).toThrow(/No existing wildcard/i);
  });
});

describe("listTlsCertOptions", () => {
  it("exposes existing host and wildcard when policies cover the hostname", () => {
    const config = {
      apps: {
        tls: {
          automation: {
            policies: [
              { subjects: ["caddy.example.com"] },
              { subjects: ["example.com", "*.example.com"] },
            ],
          },
        },
      },
    };

    const options = listTlsCertOptions(config, "caddy.example.com", {
      hasDnsProvider: true,
    });

    expect(options.find((o) => o.id === "new_host")?.available).toBe(true);
    expect(options.find((o) => o.id === "new_wildcard")?.available).toBe(true);
    expect(
      options.some(
        (o) =>
          o.mode === "existing_host" &&
          o.available &&
          o.subjects.includes("caddy.example.com"),
      ),
    ).toBe(true);

    expect(
      options.some(
        (o) =>
          o.mode === "existing_wildcard" &&
          o.available &&
          o.subjects.includes("*.example.com"),
      ),
    ).toBe(true);
  });

  it("disables new_wildcard when DNS provider is missing", () => {
    const options = listTlsCertOptions({}, "caddy.example.com", {
      hasDnsProvider: false,
    });

    const wild = options.find((o) => o.id === "new_wildcard");
    expect(wild?.available).toBe(false);
  });
});
