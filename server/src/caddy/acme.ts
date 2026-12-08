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

/**
 * Attach / replace a TLS automation policy for the given hostname(s) using
 * DNS-01. Existing policies that cover the same subjects are removed first.
 */
export function mergeDns01TlsPolicy(
  config: Record<string, unknown>,
  opts: {
    hostname: string;
    dnsProvider: Record<string, unknown>;
    email?: string | null;
    wildcard?: boolean;
  },
): Record<string, unknown> {
  const hostname = opts.hostname.trim().toLowerCase();
  const subjects = opts.wildcard
    ? [hostname, `*.${hostname.replace(/^\*\./, "")}`]
    : [hostname];

  const hostSubjects = opts.wildcard
    ? [hostname, `*.${hostname.split(".").slice(-2).join(".")}`]
    : [hostname];

  const tlsPolicy = {
    subjects: hostSubjects.length ? hostSubjects : subjects,
    issuers: [
      buildAcmeIssuer({
        email: opts.email,
        dnsProvider: opts.dnsProvider,
      }),
    ],
  };

  if (!config.apps || typeof config.apps !== "object") config.apps = {};
  const apps = config.apps as Record<string, unknown>;
  const tls = (apps.tls ?? {}) as {
    automation?: { policies?: Array<{ subjects?: string[] }> };
  };

  const subjectSet = new Set(
    (tlsPolicy.subjects as string[]).map((s) => s.toLowerCase()),
  );

  const existing = (tls.automation?.policies ?? []).filter((p) => {
    const ps = (p.subjects ?? []).map((s) => s.toLowerCase());
    return !ps.some((s) => subjectSet.has(s));
  });

  apps.tls = {
    ...tls,
    automation: {
      ...(tls.automation ?? {}),
      policies: [...existing, tlsPolicy],
    },
  };

  return config;
}
