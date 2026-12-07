import { describe, expect, it } from "vitest";
import {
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

  it("builds the OIDC callback path", () => {
    expect(oidcCallbackUrl("https://caddy.example.com")).toBe(
      "https://caddy.example.com/api/auth/callback",
    );
  });
});
