import { describe, expect, it } from "vitest";
import {
  DNS_PROVIDERS,
  getProvider,
  moduleStatus,
} from "../src/dns/providers.js";

describe("dns providers", () => {
  it("exposes known providers with required secret fields", () => {
    const ids = DNS_PROVIDERS.map((p) => p.id);

    expect(ids).toEqual(
      expect.arrayContaining([
        "cloudflare",
        "porkbun",
        "route53",
        "digitalocean",
        "gandi",
      ]),
    );

    for (const provider of DNS_PROVIDERS) {
      expect(provider.module).toMatch(/^dns\.providers\./);
      expect(provider.xcaddyPackage).toMatch(/^github\.com\/caddy-dns\//);
      expect(provider.fields.some((f) => f.required)).toBe(true);
    }
  });

  it("builds provider config objects for Caddy", () => {
    const cf = getProvider("cloudflare");
    const pb = getProvider("porkbun");

    expect(cf?.buildProviderConfig({ api_token: "tok" })).toEqual({
      name: "cloudflare",
      api_token: "tok",
    });

    expect(
      pb?.buildProviderConfig({
        api_key: "key",
        api_secret_key: "secret",
      }),
    ).toEqual({
      name: "porkbun",
      api_key: "key",
      api_secret_key: "secret",
    });
  });

  it("reports module availability from Caddy /modules", () => {
    const porkbun = getProvider("porkbun")!;

    expect(moduleStatus([], porkbun)).toBe("unknown");
    expect(moduleStatus(["dns.providers.porkbun"], porkbun)).toBe("available");
    expect(moduleStatus(["dns.providers.cloudflare"], porkbun)).toBe("missing");
  });
});
