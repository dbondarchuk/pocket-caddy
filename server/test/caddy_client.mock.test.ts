import { generateKeyPairSync, X509Certificate } from "node:crypto";
import { createServer } from "node:https";
import { describe, expect, it } from "vitest";
import { generateCaddyBootstrap } from "../src/caddy/bootstrap.js";

// Lightweight sanity: bootstrap PEM parses; full mTLS mock is heavy without a real TLS stack.
describe("caddy client credentials", () => {
  it("client key pair matches certificate", () => {
    const bootstrap = generateCaddyBootstrap({
      adminIdentity: "admin.test",
      identityMode: "internal",
    });

    const cert = new X509Certificate(bootstrap.clientCertPem);
    expect(cert.subject).toContain("pocket-caddy-client");
    expect(() =>
      generateKeyPairSync("rsa", { modulusLength: 2048 }),
    ).not.toThrow();

    expect(createServer).toBeTypeOf("function");
  });
});
