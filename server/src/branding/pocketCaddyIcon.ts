import type { PocketIdClient } from "../pocketid/client.js";

/**
 * Pocket ID OIDC logo helpers.
 *
 * The app chrome / favicon now use the pass-key mark under
 * `web/public/pocket-caddy-icon.svg`. We intentionally do not push that mark
 * to Pocket ID yet (no public CDN URL for the new brand). Call sites that
 * provision the Pocket-Caddy OIDC client skip logos for now.
 */

/** Public CDN fallbacks (Pocket ID downloads these when applying logos). */
export const POCKET_CADDY_ICON_LIGHT =
  "https://cdn.jsdelivr.net/gh/selfhst/icons@main/svg/caddy.svg";

export const POCKET_CADDY_ICON_DARK =
  "https://cdn.jsdelivr.net/gh/selfhst/icons@main/svg/caddy-dark.svg";

export type PocketCaddyLogos = {
  logoUrl: string;
  darkLogoUrl: string;
};

/**
 * Prefer Pocket ID’s icon library “caddy” preset when available; otherwise
 * fall back to the selfh.st CDN URLs Pocket ID can fetch directly.
 */
export async function resolvePocketCaddyLogos(
  pocket: PocketIdClient,
): Promise<PocketCaddyLogos> {
  try {
    const presets = await pocket.searchLogoPresets("caddy");
    const match =
      presets.find(
        (p) =>
          /^caddy$/i.test(p.name.trim()) ||
          /(^|\/)caddy$/i.test(p.reference.trim()),
      ) ||
      presets.find((p) => /caddy/i.test(p.name) || /caddy/i.test(p.reference));

    if (match?.logoUrl?.trim()) {
      return {
        logoUrl: match.logoUrl.trim(),
        darkLogoUrl: match.darkLogoUrl?.trim() || POCKET_CADDY_ICON_DARK,
      };
    }
  } catch {
    // Icon library unavailable — use CDN fallbacks.
  }

  return {
    logoUrl: POCKET_CADDY_ICON_LIGHT,
    darkLogoUrl: POCKET_CADDY_ICON_DARK,
  };
}

/**
 * Ensure the Pocket-Caddy OIDC client has the Caddy icon. Skips when the
 * client already has a light logo unless `force` is set.
 */
export async function ensurePocketCaddyOidcLogos(
  pocket: PocketIdClient,
  clientId: string,
  opts?: { force?: boolean },
): Promise<{ applied: boolean; logos: PocketCaddyLogos }> {
  const logos = await resolvePocketCaddyLogos(pocket);
  const client = await pocket.getOidcClient(clientId);
  if (!opts?.force && client.hasLogo) {
    return { applied: false, logos };
  }

  await pocket.syncOidcClientLogos(clientId, {
    logoUrl: logos.logoUrl,
    darkLogoUrl: logos.darkLogoUrl,
  });

  return { applied: true, logos };
}
