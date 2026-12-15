import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { AuditService } from "../src/audit/log.js";
import type { CaddyClient } from "../src/caddy/client.js";
import { upsertHostRoute } from "../src/caddy/config.js";
import { createDb, type AppDb } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { sitesMeta } from "../src/db/schema.js";
import { SitesService } from "../src/sites/service.js";

function tempDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pc-sites-cert-"));
  const { db, sqlite } = createDb(dir);
  runMigrations(sqlite);
  return { dir, db, sqlite };
}

function seedSite(
  db: AppDb,
  opts?: { certMode?: string; certSubjects?: string[] },
) {
  db.insert(sitesMeta)
    .values({
      id: "site_grafana",
      hostname: "grafana.example.com",
      name: "Grafana",
      upstream: "grafana:3000",
      kind: "proxy",
      authMode: "none",
      protectMode: "all",
      pathPatternsJson: "[]",
      allowedGroupsJson: "[]",
      caddyRouteId: "site_grafana",
      sslEnabled: true,
      certMode: opts?.certMode ?? "new_host",
      certSubjectsJson: JSON.stringify(
        opts?.certSubjects ?? ["grafana.example.com"],
      ),
      enabled: true,
      websockets: true,
      forceSsl: true,
      hsts: false,
    })
    .run();
}

function mockCaddy(initial: Record<string, unknown>): {
  client: CaddyClient;
  getLive: () => Record<string, unknown>;
} {
  let live = structuredClone(initial);

  const client = {
    getConfig: async () => structuredClone(live),
    loadConfig: async (next: Record<string, unknown>) => {
      live = structuredClone(next);
    },
    close: () => undefined,
  } as unknown as CaddyClient;

  return {
    client,
    getLive: () => live,
  };
}

function tlsPolicies(config: Record<string, unknown>) {
  const apps = (config.apps ?? {}) as {
    tls?: { automation?: { policies?: unknown[] } };
  };

  return Array.isArray(apps.tls?.automation?.policies)
    ? apps.tls!.automation!.policies!
    : [];
}

describe("SitesService certificate updates", () => {
  const temps: Array<{ sqlite: { close: () => void }; dir: string }> = [];

  afterEach(() => {
    for (const t of temps.splice(0)) {
      try {
        t.sqlite.close();
      } catch {
        // ignore
      }

      fs.rmSync(t.dir, { recursive: true, force: true });
    }
  });

  it("keeps saved sites visible when Caddy is unavailable", async () => {
    const { dir, db, sqlite } = tempDb();
    temps.push({ sqlite, dir });
    seedSite(db);
    const sites = new SitesService(db, new AuditService(db));
    const caddy = {
      getConfig: async () => {
        throw new Error("certificate expired");
      },
    } as unknown as CaddyClient;

    const saved = await sites.listCombined(caddy);
    expect(saved).toMatchObject({
      offline: true,
      sites: [{ meta: { id: "site_grafana" } }],
    });

    expect(await sites.listCombined(null)).toEqual(saved);
    caddy.getConfig = async () => ({});
    expect(await sites.listCombined(caddy)).toEqual({
      ...saved,
      offline: false,
    });
  });

  it("does not re-apply TLS when certMode is omitted from updateSite", async () => {
    const { dir, db, sqlite } = tempDb();
    temps.push({ sqlite, dir });
    seedSite(db, {
      certMode: "existing_host",
      certSubjects: ["grafana.example.com"],
    });

    const config = upsertHostRoute(
      {
        apps: {
          tls: {
            automation: {
              policies: [
                {
                  subjects: ["grafana.example.com"],
                  issuers: [{ module: "acme", email: "ops@example.com" }],
                },
              ],
            },
          },
        },
      },
      {
        id: "site_grafana",
        hostname: "grafana.example.com",
        upstream: "grafana:3000",
      },
    );

    const { client, getLive } = mockCaddy(config);
    const sites = new SitesService(db, new AuditService(db));
    const beforePolicies = JSON.stringify(tlsPolicies(getLive()));

    await sites.updateSite({
      caddy: client,
      siteId: "site_grafana",
      input: {
        name: "Grafana Labs",
        upstream: "grafana:3000",
      },
    });

    expect(JSON.stringify(tlsPolicies(getLive()))).toBe(beforePolicies);
    expect(sites.getMeta("site_grafana")?.certMode).toBe("existing_host");
    expect(sites.getMeta("site_grafana")?.name).toBe("Grafana Labs");
  });

  it("applies a new DNS-01 host cert with email when certMode is set", async () => {
    const { dir, db, sqlite } = tempDb();
    temps.push({ sqlite, dir });
    seedSite(db);

    const config = upsertHostRoute(
      { apps: { tls: { automation: { policies: [] } } } },
      {
        id: "site_grafana",
        hostname: "grafana.example.com",
        upstream: "grafana:3000",
      },
    );

    const { client, getLive } = mockCaddy(config);
    const sites = new SitesService(db, new AuditService(db));

    await sites.updateSite({
      caddy: client,
      siteId: "site_grafana",
      input: {
        certMode: "new_host",
        certSubjects: ["grafana.example.com"],
        dnsProvider: { name: "porkbun", api_key: "k", api_secret_key: "s" },
        acmeEmail: "certs@example.com",
        sslEnabled: true,
      },
    });

    const policies = tlsPolicies(getLive()) as Array<{
      subjects?: string[];
      issuers?: Array<{
        email?: string;
        challenges?: { dns?: { provider?: { name?: string } } };
      }>;
    }>;

    const hostPolicy = policies.find((p) =>
      p.subjects?.includes("grafana.example.com"),
    );

    expect(hostPolicy).toBeTruthy();
    expect(hostPolicy?.issuers?.[0]?.email).toBe("certs@example.com");
    expect(hostPolicy?.issuers?.[0]?.challenges?.dns?.provider?.name).toBe(
      "porkbun",
    );

    expect(sites.getMeta("site_grafana")?.certMode).toBe("new_host");
    expect(sites.getMeta("site_grafana")?.certSubjects).toEqual([
      "grafana.example.com",
    ]);
  });

  it("HTTP-01 new_host replaces a DNS-01 host policy and keeps ACME email", async () => {
    const { dir, db, sqlite } = tempDb();
    temps.push({ sqlite, dir });
    seedSite(db);

    const config = upsertHostRoute(
      {
        apps: {
          tls: {
            automation: {
              policies: [
                {
                  "@id": "pocket-caddy-host-grafana-example-com",
                  subjects: ["grafana.example.com"],
                  issuers: [
                    {
                      module: "acme",
                      email: "old@example.com",
                      challenges: {
                        dns: {
                          provider: {
                            name: "porkbun",
                            api_key: "k",
                            api_secret_key: "s",
                          },
                        },
                        http: { disabled: true },
                        "tls-alpn": { disabled: true },
                      },
                    },
                  ],
                },
              ],
            },
          },
        },
      },
      {
        id: "site_grafana",
        hostname: "grafana.example.com",
        upstream: "grafana:3000",
      },
    );

    const { client, getLive } = mockCaddy(config);
    const sites = new SitesService(db, new AuditService(db));

    await sites.updateSite({
      caddy: client,
      siteId: "site_grafana",
      input: {
        certMode: "new_host",
        certSubjects: ["grafana.example.com"],
        dnsProvider: null,
        acmeEmail: "certs@example.com",
        sslEnabled: true,
      },
    });

    const policies = tlsPolicies(getLive()) as Array<{
      subjects?: string[];
      issuers?: Array<{
        email?: string;
        challenges?: { dns?: unknown; http?: { disabled?: boolean } };
      }>;
    }>;

    expect(policies).toHaveLength(1);
    expect(policies[0]?.subjects).toEqual(["grafana.example.com"]);
    expect(policies[0]?.issuers?.[0]?.email).toBe("certs@example.com");
    expect(policies[0]?.issuers?.[0]?.challenges?.dns).toBeUndefined();
    expect(policies[0]?.issuers?.[0]?.challenges?.http?.disabled).not.toBe(
      true,
    );

    expect(sites.getMeta("site_grafana")?.certMode).toBe("new_host");
  });
});
