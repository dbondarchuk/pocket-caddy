import {
  startCaddyMockServer,
  type CaddyMockServer,
} from "@pocket-caddy/mocks";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CaddyClient } from "../src/caddy/client.js";

const tmpRoot = path.join(
  os.tmpdir(),
  `pocket-caddy-caddy-mock-${process.pid}`,
);

describe("Caddy client against mock Admin API", () => {
  let mock: CaddyMockServer;
  let client: CaddyClient;

  beforeAll(async () => {
    mock = await startCaddyMockServer({
      tlsDir: path.join(tmpRoot, "tls"),
      dbPath: path.join(tmpRoot, "caddy.db"),
      host: "localhost",
      port: 0,
    });

    client = new CaddyClient({
      adminUrl: `https://localhost:${mock.port}`,
      clientCertPem: mock.tls.clientCertPem,
      clientKeyPem: mock.tls.clientKeyPem,
      caCertPem: mock.tls.caCertPem,
    });
  });

  afterAll(async () => {
    client?.close();
    await mock?.close();
  });

  it("diagnoses connectivity, version, and modules", async () => {
    const diag = await client.diagnose();
    expect(diag.ok).toBe(true);
    expect(diag.version).toMatch(/mock/i);
    expect(diag.hasCaddySecurity).toBe(true);
    expect(diag.dnsModules?.length).toBeGreaterThan(0);
    expect(diag.configSummary?.servers).toBe(1);
  });

  it("loads and reads full config (persisted in SQLite)", async () => {
    const next = {
      apps: {
        http: {
          servers: {
            srv0: {
              listen: [":443"],
              routes: [{ match: [{ host: ["app.example.test"] }] }],
            },
          },
        },
      },
    };

    await client.loadConfig(next);
    const got = await client.getConfig();
    expect(got).toEqual(next);
    expect(mock.getConfig()).toEqual(next);
  });
});
