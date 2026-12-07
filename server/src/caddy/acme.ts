/**
 * Build a Caddy ACME issuer that prefers DNS over HTTP/TLS-ALPN.
 *
 * When a DNS provider is configured, HTTP and TLS-ALPN are explicitly
 * disabled so Caddy cannot randomly pick (or fall back to) them.
 */
export function buildAcmeIssuer(opts?: {
  email?: string | null;
  /** DNS provider module config (e.g. { name: "cloudflare", api_token: "..." }) */
  dnsProvider?: Record<string, unknown> | null;
}): Record<string, unknown> {
  const email = opts?.email?.trim();
  const dnsProvider = opts?.dnsProvider ?? null;
  const issuer: Record<string, unknown> = {
    module: "acme",
    ...(email ? { email } : {}),
  };

  if (dnsProvider) {
    issuer.challenges = {
      dns: {
        provider: dnsProvider,
      },
      // Prefer DNS exclusively — avoid HTTP-01 / TLS-ALPN on private networks
      http: { disabled: true },
      "tls-alpn": { disabled: true },
    };
  }

  return issuer;
}
