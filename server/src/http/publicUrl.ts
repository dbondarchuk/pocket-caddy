import type { FastifyRequest } from "fastify";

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

/**
 * Public base URL of Pocket-Caddy as the browser sees it.
 * Prefer an explicit client-provided URL (window.location.origin), then
 * Origin / Forwarded headers / Host, then a saved settings fallback.
 */
export function resolvePublicBaseUrl(
  req: FastifyRequest,
  opts?: { preferred?: string | null; fallback?: string | null },
): string {
  const preferred = normalizeBaseUrl(opts?.preferred ?? "");
  if (preferred) return preferred;

  const origin = normalizeBaseUrl(firstHeaderValue(req.headers.origin));
  if (origin) return origin;

  const referer = firstHeaderValue(req.headers.referer);
  if (referer) {
    const fromReferer = normalizeBaseUrl(referer);
    if (fromReferer) return fromReferer;
  }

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
