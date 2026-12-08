import { describe, expect, it } from "vitest";
import {
  isIpLikeHostname,
  isIpOrLocalPublicUrl,
  normalizePublicHostname,
  oidcCallbackUrl,
  resolvePublicBaseUrl,
} from "../src/http/publicUrl.js";

function fakeReq(headers: Record<string, string>, protocol = "http") {
  return {
    headers,
    protocol,
    raw: { socket: {} },
  } as never;
}

describe("resolvePublicBaseUrl", () => {
  it("prefers the client-provided public URL (browser origin)", () => {
    expect(
      resolvePublicBaseUrl(fakeReq({ host: "internal:8080" }), {
        preferred: "https://caddy.example.com/",
        fallback: "http://localhost:8080",
      }),
    ).toBe("https://caddy.example.com");
  });

  it("uses Origin, then forwarded host, then fallback", () => {
    expect(
      resolvePublicBaseUrl(
        fakeReq({ origin: "https://ui.example.com", host: "localhost:8080" }),
        { fallback: "http://localhost:8080" },
      ),
    ).toBe("https://ui.example.com");

    expect(
      resolvePublicBaseUrl(
        fakeReq({
          "x-forwarded-proto": "https",
          "x-forwarded-host": "proxy.example.com",
          host: "127.0.0.1:8080",
        }),
      ),
    ).toBe("https://proxy.example.com");

    expect(
      resolvePublicBaseUrl(fakeReq({ host: "127.0.0.1:8080" }), {
        fallback: "https://saved.example.com",
      }),
    ).toBe("http://127.0.0.1:8080");
  });

  it("ignores IdP Referer on OIDC callback so redirect_uri stays the app host", () => {
    expect(
      resolvePublicBaseUrl(
        fakeReq({
          referer: "https://id.example.com/authorize",
          "x-forwarded-proto": "https",
          "x-forwarded-host": "caddy.example.com",
          host: "127.0.0.1:8080",
        }),
        { fallback: "https://caddy.example.com" },
      ),
    ).toBe("https://caddy.example.com");
  });

  it("builds the OIDC callback path", () => {
    expect(oidcCallbackUrl("https://caddy.example.com")).toBe(
      "https://caddy.example.com/api/auth/callback",
    );
  });
});

describe("public hostname helpers", () => {
  it("detects IP-like hostnames", () => {
    expect(isIpLikeHostname("192.168.1.10")).toBe(true);
    expect(isIpLikeHostname("::1")).toBe(true);
    expect(isIpLikeHostname("[::1]")).toBe(true);
    expect(isIpLikeHostname("caddy.example.com")).toBe(false);
  });

  it("flags IP / localhost public URLs", () => {
    expect(isIpOrLocalPublicUrl("")).toBe(true);
    expect(isIpOrLocalPublicUrl("http://192.168.1.10:8080")).toBe(true);
    expect(isIpOrLocalPublicUrl("http://localhost:8080")).toBe(true);
    expect(isIpOrLocalPublicUrl("https://caddy.example.com")).toBe(false);
  });

  it("normalizes public hostnames and rejects IPs", () => {
    expect(normalizePublicHostname("https://Caddy.Example.com/")).toBe(
      "caddy.example.com",
    );

    expect(normalizePublicHostname("caddy.example.com")).toBe(
      "caddy.example.com",
    );

    expect(() => normalizePublicHostname("192.168.1.10")).toThrow(/DNS/);
  });
});
