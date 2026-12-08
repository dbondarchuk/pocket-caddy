import type { FastifyRequest } from "fastify";
import net from "node:net";

function firstHeaderValue(value: string | string[] | undefined): string {
  if (!value) return "";

  const raw = Array.isArray(value) ? value[0] : value;

  return String(raw).split(",")[0]?.trim() || "";
}

function normalizeBaseUrl(raw: string): string | null {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return null;

  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!url.hostname) return null;
    // Drop path/query/hash — OIDC launch + callback base is origin only.

    return url.origin;
  } catch {
    return null;
  }
}

/** True when the hostname is an IPv4/IPv6 literal (with or without brackets). */
export function isIpLikeHostname(hostname: string): boolean {
  const host = hostname.trim().replace(/^\[|\]$/g, "");
  if (!host) return false;

  return net.isIP(host) !== 0;
}

/**
 * True when a saved public URL / host is IP-based or loopback — typical first
 * setup before switching to a real DNS name.
 */
export function isIpOrLocalPublicUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;

  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `http://${trimmed}`;

  try {
    const url = new URL(withScheme);
    const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    if (!host) return true;
    if (host === "localhost" || host.endsWith(".localhost")) return true;
    if (host === "0.0.0.0" || host === "::" || host === "::1") return true;

    return isIpLikeHostname(host);
  } catch {
    return isIpLikeHostname(trimmed.split(":")[0] || trimmed);
  }
}

/**
 * Accept `caddy.example.com` or `https://caddy.example.com/` → hostname only.
 * Rejects empty values and IP literals (public domain must be a DNS name).
 */
export function normalizePublicHostname(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) {
    throw new Error("Public hostname is required");
  }

  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  let hostname: string;
  try {
    hostname = new URL(withScheme).hostname.toLowerCase();
  } catch {
    throw new Error("Invalid public hostname");
  }

  if (!hostname) throw new Error("Invalid public hostname");
  if (isIpLikeHostname(hostname)) {
    throw new Error(
      "Use a DNS hostname (not an IP address) when switching to a public domain",
    );
  }

  if (hostname === "localhost" || hostname.endsWith(".localhost")) {
    throw new Error("Use a real DNS hostname, not localhost");
  }

  return hostname;
}

/**
 * Public base URL of Pocket-Caddy as the browser sees it.
 * Prefer an explicit client-provided URL (window.location.origin), then
 * Origin / Forwarded headers / Host, then a saved settings fallback.
 *
 * Do not use Referer: OIDC callbacks often arrive with the IdP as Referer
 * (e.g. https://id.example.com), which would make openid-client redeem the
 * code with the wrong redirect_uri and return 401.
 */
export function resolvePublicBaseUrl(
  req: FastifyRequest,
  opts?: { preferred?: string | null; fallback?: string | null },
): string {
  const preferred = normalizeBaseUrl(opts?.preferred ?? "");
  if (preferred) return preferred;

  const origin = normalizeBaseUrl(firstHeaderValue(req.headers.origin));
  if (origin) return origin;

  const xfProto = firstHeaderValue(req.headers["x-forwarded-proto"]);
  const xfHost = firstHeaderValue(req.headers["x-forwarded-host"]);
  const host = xfHost || firstHeaderValue(req.headers.host);
  if (host) {
    const proto =
      xfProto ||
      (req.protocol === "https" ||
      (req.raw.socket as { encrypted?: boolean })?.encrypted
        ? "https"
        : "http");

    const fromHost = normalizeBaseUrl(`${proto}://${host}`);
    if (fromHost) return fromHost;
  }

  const fallback = normalizeBaseUrl(opts?.fallback ?? "");
  if (fallback) return fallback;

  throw new Error(
    "Could not determine Pocket-Caddy public URL. Open the UI via the URL users will use, or set the public domain in Settings.",
  );
}

export function oidcCallbackUrl(publicBaseUrl: string): string {
  return `${publicBaseUrl.replace(/\/+$/, "")}/api/auth/callback`;
}
