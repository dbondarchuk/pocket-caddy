import {
  startPocketIdMockServer,
  type PocketIdMockServer,
} from "@pocket-caddy/mocks";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  PocketIdClient,
  type PocketIdApiVersion,
} from "../src/pocketid/client.js";

for (const apiVersion of [
  "v2",
  "v3",
] as const satisfies readonly PocketIdApiVersion[]) {
  describe(`Pocket ID client against mock ${apiVersion} API`, () => {
    let mock: PocketIdMockServer;
    const tmpDb = path.join(
      os.tmpdir(),
      `pocket-caddy-pocketid-mock-${apiVersion}-${process.pid}.db`,
    );

    beforeAll(async () => {
      mock = await startPocketIdMockServer({
        dbPath: tmpDb,
        host: "127.0.0.1",
        port: 0,
        apiKey: "good-key",
        apiVersion,
      });
    });

    afterAll(async () => {
      await mock?.close();
    });

    it("validates API key and lists groups", async () => {
      const bad = new PocketIdClient(mock.url, "bad");
      expect((await bad.validate()).ok).toBe(false);
      expect(await bad.apiVersion()).toBe(apiVersion);

      const good = new PocketIdClient(mock.url, "good-key");
      expect((await good.validate()).ok).toBe(true);
      expect(await good.apiVersion()).toBe(apiVersion);
      const groups = await good.listGroups();
      expect(groups.some((g) => g.name === "admins")).toBe(true);
    });

    it("creates, lists, updates OIDC clients and secrets", async () => {
      const client = new PocketIdClient(mock.url, "good-key");
      const created = await client.createOidcClient({
        name: "Pocket-Caddy",
        callbackURLs: ["http://localhost/api/auth/callback"],
        launchURL: "http://localhost:8080",
      });

      expect(created.id).toBeTruthy();
      expect(created.createdSecret?.secret).toMatch(/^mock-secret-/);
      expect(created.skipConsent).toBe(true);

      const listed = await client.listOidcClients();
      expect(listed.some((c) => c.id === created.id)).toBe(true);

      const logoUrl = await client.clientLogoUrl(created.id, true);
      if (apiVersion === "v3") {
        expect(logoUrl).toBe(
          `${mock.url}/api/clients/${created.id}/logo?light=true`,
        );
      } else {
        expect(logoUrl).toBe(
          `${mock.url}/api/oidc/clients/${created.id}/logo?light=true`,
        );
      }

      const updated = await client.updateOidcClient(created.id, {
        name: "Pocket-Caddy Dev",
        callbackURLs: [
          "http://localhost/api/auth/callback",
          "http://127.0.0.1/api/auth/callback",
        ],
        launchURL: "http://127.0.0.1:8080",
      });

      expect(updated.name).toBe("Pocket-Caddy Dev");
      expect(updated.callbackURLs).toHaveLength(2);
      expect(updated.skipConsent).toBe(true);

      const renamed = await client.updateOidcClient(created.id, {
        name: "Pocket-Caddy Renamed",
      });

      expect(renamed.name).toBe("Pocket-Caddy Renamed");
      expect(renamed.callbackURLs).toHaveLength(2);
      expect(renamed.skipConsent).toBe(true);

      const secret = await client.createClientSecret(created.id);
      expect(secret.secret).toMatch(/^mock-secret-/);

      await client.updateAllowedGroups(created.id, ["grp-admins"]);
      const presets = await client.searchLogoPresets("caddy");
      expect(presets.length).toBeGreaterThan(0);
    });

    if (apiVersion === "v3") {
      it("surfaces problem-detail messages", async () => {
        const client = new PocketIdClient(mock.url, "good-key");
        await expect(
          client.createOidcClient({
            name: " ",
            callbackURLs: ["https://app.example/callback"],
          }),
        ).rejects.toThrow(/Name is required/);

        await expect(client.getOidcClient("missing-client")).rejects.toThrow(
          /Client not found/,
        );
      });
    }
  });
}
