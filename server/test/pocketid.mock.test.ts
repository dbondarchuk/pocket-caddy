import { createServer } from "node:http";
import { describe, expect, it } from "vitest";
import { PocketIdClient } from "../src/pocketid/client.js";

describe("Pocket ID client", () => {
  it("validates API key and lists groups", async () => {
    const server = createServer((req, res) => {
      if (req.headers["x-api-key"] !== "good-key") {
        res.writeHead(401);
        res.end("unauthorized");
        return;
      }

      if (req.url === "/api/user-groups") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify([{ id: "g1", name: "admins" }]));
        return;
      }

      if (req.method === "POST" && req.url === "/api/oidc/clients") {
        res.writeHead(201, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            id: "client-1",
            name: "Pocket-Caddy",
            createdSecret: { secret: "shhh" },
          }),
        );

        return;
      }

      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => server.listen(0, resolve));
    const addr = server.address();
    if (!addr || typeof addr === "string") throw new Error("no port");

    const base = `http://127.0.0.1:${addr.port}`;

    const bad = new PocketIdClient(base, "bad");
    expect((await bad.validate()).ok).toBe(false);

    const good = new PocketIdClient(base, "good-key");
    expect((await good.validate()).ok).toBe(true);
    const groups = await good.listGroups();
    expect(groups[0].name).toBe("admins");
    const client = await good.createOidcClient({
      name: "Pocket-Caddy",
      callbackURLs: ["http://localhost/api/auth/callback"],
    });

    expect(client.id).toBe("client-1");
    expect(client.createdSecret?.secret).toBe("shhh");

    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  });
});
