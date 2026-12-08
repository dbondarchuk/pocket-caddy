import { describe, expect, it, vi } from "vitest";
import {
  POCKET_CADDY_ICON_DARK,
  POCKET_CADDY_ICON_LIGHT,
  ensurePocketCaddyOidcLogos,
  resolvePocketCaddyLogos,
} from "../src/branding/pocketCaddyIcon.js";

describe("resolvePocketCaddyLogos", () => {
  it("uses the Pocket ID caddy preset when present", async () => {
    const pocket = {
      searchLogoPresets: vi.fn(async () => [
        {
          name: "Caddy",
          reference: "caddy",
          logoUrl: "https://pocket.example/presets/caddy.svg",
          darkLogoUrl: "https://pocket.example/presets/caddy-dark.svg",
        },
      ]),
    };

    await expect(resolvePocketCaddyLogos(pocket as never)).resolves.toEqual({
      logoUrl: "https://pocket.example/presets/caddy.svg",
      darkLogoUrl: "https://pocket.example/presets/caddy-dark.svg",
    });
  });

  it("falls back to selfh.st CDN when presets are empty", async () => {
    const pocket = {
      searchLogoPresets: vi.fn(async () => []),
    };

    await expect(resolvePocketCaddyLogos(pocket as never)).resolves.toEqual({
      logoUrl: POCKET_CADDY_ICON_LIGHT,
      darkLogoUrl: POCKET_CADDY_ICON_DARK,
    });
  });
});

describe("ensurePocketCaddyOidcLogos", () => {
  it("skips when the client already has a logo", async () => {
    const pocket = {
      searchLogoPresets: vi.fn(async () => []),
      getOidcClient: vi.fn(async () => ({ id: "c1", hasLogo: true })),
      syncOidcClientLogos: vi.fn(),
    };

    const result = await ensurePocketCaddyOidcLogos(pocket as never, "c1");
    expect(result.applied).toBe(false);
    expect(pocket.syncOidcClientLogos).not.toHaveBeenCalled();
  });

  it("applies logos when missing", async () => {
    const pocket = {
      searchLogoPresets: vi.fn(async () => []),
      getOidcClient: vi.fn(async () => ({ id: "c1", hasLogo: false })),
      syncOidcClientLogos: vi.fn(async () => undefined),
    };

    const result = await ensurePocketCaddyOidcLogos(pocket as never, "c1");
    expect(result.applied).toBe(true);
    expect(pocket.syncOidcClientLogos).toHaveBeenCalledWith("c1", {
      logoUrl: POCKET_CADDY_ICON_LIGHT,
      darkLogoUrl: POCKET_CADDY_ICON_DARK,
    });
  });
});
