import { X509Certificate } from "node:crypto";
import { describe, expect, it } from "vitest";
import { generateCaddyBootstrap } from "../src/caddy/bootstrap.js";
import { validateClientCertPem } from "../src/caddy/client.js";

describe("caddy bootstrap", () => {
  it("generates valid client cert and remote admin ACL", () => {
    const result = generateCaddyBootstrap({
      adminIdentity: "caddy-admin.home.arpa",
      identityMode: "internal",
    });

    expect(validateClientCertPem(result.clientCertPem).ok).toBe(true);
    const cert = new X509Certificate(result.clientCertPem);
    expect(result.clientPublicKeyDerBase64).toBe(cert.raw.toString("base64"));

    const admin = result.caddyJson.admin as {
      listen: string;
      remote: {
        listen: string;
        access_control: Array<{ public_keys: string[] }>;
      };
    };

    expect(admin.listen).toBe("localhost:2019");
    expect(admin.remote.listen).toBe(":2021");
    expect(admin.remote.access_control[0].public_keys[0]).toBe(
      result.clientPublicKeyDerBase64,
    );

    expect(result.clientKeyPem).toContain("PRIVATE KEY");
  });
});
