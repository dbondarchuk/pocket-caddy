import { randomBytes } from "node:crypto";
import * as client from "openid-client";

export type OidcConfig = {
  issuerUrl: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
};

/** Prefer OAuth error codes/descriptions when openid-client throws ResponseBodyError. */
export function formatOidcError(err: unknown): string {
  if (!err || typeof err !== "object") return String(err);

  const e = err as {
    message?: string;
    error?: string;
    error_description?: string;
  };

  if (e.error) {
    return e.error_description ? `${e.error}: ${e.error_description}` : e.error;
  }

  return err instanceof Error ? err.message : String(err);
}

export type OidcStart = {
  authorizationUrl: string;
  state: string;
  nonce: string;
  codeVerifier: string;
};

const pending = new Map<
  string,
  { nonce: string; codeVerifier: string; expiresAt: number }
>();

export async function startOidcLogin(cfg: OidcConfig): Promise<OidcStart> {
  const issuer = new URL(cfg.issuerUrl.replace(/\/+$/, ""));
  const discovery = await client.discovery(
    issuer,
    cfg.clientId,
    cfg.clientSecret,
  );

  const state = randomBytes(16).toString("hex");
  const nonce = randomBytes(16).toString("hex");
  const codeVerifier = client.randomPKCECodeVerifier();
  const codeChallenge = await client.calculatePKCECodeChallenge(codeVerifier);

  pending.set(state, {
    nonce,
    codeVerifier,
    expiresAt: Date.now() + 10 * 60 * 1000,
  });

  const authorizationUrl = client.buildAuthorizationUrl(discovery, {
    redirect_uri: cfg.redirectUri,
    scope: "openid profile email groups",
    state,
    nonce,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
  });

  return {
    authorizationUrl: authorizationUrl.href,
    state,
    nonce,
    codeVerifier,
  };
}

export async function finishOidcLogin(
  cfg: OidcConfig,
  callbackUrl: URL,
): Promise<{
  sub: string;
  email?: string;
  name?: string;
  groups: string[];
}> {
  const state = callbackUrl.searchParams.get("state");
  if (!state) throw new Error("Missing OIDC state");

  const saved = pending.get(state);
  pending.delete(state);
  if (!saved || saved.expiresAt < Date.now()) {
    throw new Error("Invalid or expired OIDC state");
  }

  const issuer = new URL(cfg.issuerUrl.replace(/\/+$/, ""));
  const discovery = await client.discovery(
    issuer,
    cfg.clientId,
    cfg.clientSecret,
  );

  const tokens = await client.authorizationCodeGrant(discovery, callbackUrl, {
    pkceCodeVerifier: saved.codeVerifier,
    expectedState: state,
    expectedNonce: saved.nonce,
  });

  const claims = tokens.claims();
  if (!claims?.sub) throw new Error("OIDC token missing sub");

  const groups = extractGroups(claims as Record<string, unknown>);

  return {
    sub: String(claims.sub),
    email: claims.email ? String(claims.email) : undefined,
    name: claims.name ? String(claims.name) : undefined,
    groups,
  };
}

function extractGroups(claims: Record<string, unknown>): string[] {
  const raw =
    claims.groups ??
    claims.user_groups ??
    (claims as { realm_access?: { roles?: string[] } }).realm_access?.roles ??
    [];

  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw === "string") return [raw];

  return [];
}

export function userInAllowedGroup(
  groups: string[],
  allowedGroup: string,
): boolean {
  if (!allowedGroup) return true;

  const needle = allowedGroup.toLowerCase();
  return groups.some((g) => g.toLowerCase() === needle);
}
