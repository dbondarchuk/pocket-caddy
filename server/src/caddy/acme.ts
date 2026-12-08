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

export type CertMode =
  "new_host" | "existing_host" | "new_wildcard" | "existing_wildcard";

export const CERT_MODES: CertMode[] = [
  "new_host",
  "existing_host",
  "new_wildcard",
  "existing_wildcard",
];

export function isCertMode(value: string): value is CertMode {
  return (CERT_MODES as string[]).includes(value);
}

/**
 * Two-label registrable apex (e.g. caddy.bondarchuk.casa → bondarchuk.casa).
 * Not a full public-suffix list — multi-part TLDs like co.uk are out of scope.
 */
export function registrableApex(hostname: string): string {
  const host = hostname
    .trim()
    .toLowerCase()
    .replace(/^\*\./, "")
    .replace(/\.$/, "");

  const parts = host.split(".").filter(Boolean);
  if (parts.length <= 2) return host;

  return parts.slice(-2).join(".");
}

export function wildcardSubject(apex: string): string {
  const a = apex.trim().toLowerCase().replace(/^\*\./, "");
  return `*.${a}`;
}

/** Subjects for a covering zone wildcard cert: apex + *.apex */
export function coveringWildcardSubjects(hostname: string): string[] {
  const apex = registrableApex(hostname);
  return [apex, wildcardSubject(apex)];
}

export function hostnameCoveredBySubjects(
  hostname: string,
  subjects: string[],
): boolean {
  const host = hostname.trim().toLowerCase().replace(/\.$/, "");
  if (!host) return false;

  for (const raw of subjects) {
    const s = String(raw || "")
      .trim()
      .toLowerCase()
      .replace(/\.$/, "");

    if (!s) continue;
    if (s === host) return true;

    if (s.startsWith("*.")) {
      const suffix = s.slice(2);
      if (!suffix) continue;
      // *.apex covers one label under apex (caddy.apex) and not deeper.
      if (host === suffix) continue;

      if (host.endsWith(`.${suffix}`)) {
        const rest = host.slice(0, -(suffix.length + 1));
        if (rest && !rest.includes(".")) return true;
      }
    }
  }

  return false;
}

export type TlsAutomationPolicy = {
  index: number;
  id?: string;
  subjects: string[];
  raw: Record<string, unknown>;
};

export function listTlsAutomationPolicies(
  config: Record<string, unknown>,
): TlsAutomationPolicy[] {
  const apps = (config.apps ?? {}) as Record<string, unknown>;
  const tls = (apps.tls ?? {}) as {
    automation?: { policies?: unknown[] };
  };

  const policies = Array.isArray(tls.automation?.policies)
    ? tls.automation!.policies!
    : [];

  return policies
    .map((p, index): TlsAutomationPolicy | null => {
      if (!p || typeof p !== "object") return null;

      const raw = p as Record<string, unknown>;
      const subjects = Array.isArray(raw.subjects)
        ? raw.subjects
            .map((s) => String(s).trim().toLowerCase())
            .filter(Boolean)
        : [];

      const policy: TlsAutomationPolicy = {
        index,
        subjects,
        raw,
      };

      if (typeof raw["@id"] === "string") policy.id = raw["@id"];
      return policy;
    })
    .filter((p): p is TlsAutomationPolicy => p !== null);
}

export type TlsCertOption = {
  /** Stable value for selects: mode or mode:index */
  id: string;
  mode: CertMode;
  label: string;
  subjects: string[];
  /** False when the mode needs something that isn't available */
  available: boolean;
  reason?: string;
};

/**
 * Build cert-mode choices for a hostname from live TLS automation policies.
 */
export function listTlsCertOptions(
  config: Record<string, unknown>,
  hostname: string,
  opts?: { hasDnsProvider?: boolean },
): TlsCertOption[] {
  const host = hostname.trim().toLowerCase();
  const apex = host ? registrableApex(host) : "";
  const wild = apex ? wildcardSubject(apex) : "";
  const policies = listTlsAutomationPolicies(config);
  const hasDns = Boolean(opts?.hasDnsProvider);

  const existingHost = policies.filter(
    (p) => host && p.subjects.some((s) => s === host),
  );

  const existingWild = policies.filter(
    (p) =>
      host &&
      p.subjects.some((s) => s === wild) &&
      hostnameCoveredBySubjects(host, p.subjects),
  );

  const options: TlsCertOption[] = [
    {
      id: "new_host",
      mode: "new_host",
      label: host
        ? `New certificate for ${host}`
        : "New certificate for this host",
      subjects: host ? [host] : [],
      available: Boolean(host),
      reason: host ? undefined : "Enter a hostname first",
    },
  ];

  if (existingHost.length === 0) {
    options.push({
      id: "existing_host",
      mode: "existing_host",
      label: "Existing certificate for this host",
      subjects: host ? [host] : [],
      available: false,
      reason: "No automation policy lists this hostname",
    });
  } else {
    for (const p of existingHost) {
      options.push({
        id: `existing_host:${p.index}`,
        mode: "existing_host",
        label: `Existing: ${p.subjects.join(", ")}`,
        subjects: p.subjects,
        available: true,
      });
    }
  }

  options.push({
    id: "new_wildcard",
    mode: "new_wildcard",
    label: apex
      ? `New wildcard (${apex} + ${wild})`
      : "New wildcard for this domain",
    subjects: host ? coveringWildcardSubjects(host) : [],
    available: Boolean(host) && hasDns,
    reason: !host
      ? "Enter a hostname first"
      : hasDns
        ? undefined
        : "DNS-01 provider required for wildcards",
  });

  if (existingWild.length === 0) {
    options.push({
      id: "existing_wildcard",
      mode: "existing_wildcard",
      label: wild
        ? `Existing wildcard covering this host (${wild})`
        : "Existing wildcard covering this host",
      subjects: host ? coveringWildcardSubjects(host) : [],
      available: false,
      reason: "No covering wildcard policy found",
    });
  } else {
    for (const p of existingWild) {
      options.push({
        id: `existing_wildcard:${p.index}`,
        mode: "existing_wildcard",
        label: `Existing wildcard: ${p.subjects.join(", ")}`,
        subjects: p.subjects,
        available: true,
      });
    }
  }

  return options;
}

function subjectsOverlap(a: string[], b: string[]): boolean {
  const set = new Set(a.map((s) => s.toLowerCase()));
  return b.some((s) => set.has(s.toLowerCase()));
}

/**
 * Caddy picks the first matching automation policy (empty subjects = catch-all).
 * Keep subject-specific policies before any catch-all so they are reachable.
 */
export function orderTlsAutomationPolicies<
  T extends { subjects?: string[] | null },
>(policies: T[]): T[] {
  const specific: T[] = [];
  const catchAll: T[] = [];
  for (const p of policies) {
    const subjects = p.subjects ?? [];
    if (subjects.length === 0) catchAll.push(p);
    else specific.push(p);
  }

  return [...specific, ...catchAll];
}

/**
 * Attach / replace a TLS automation policy for the given subjects.
 * Pass dnsProvider for DNS-01 (HTTP/TLS-ALPN disabled); omit it for HTTP-01.
 * Existing policies that cover any of the same subjects are removed first.
 * Subject-specific policies are ordered before catch-all (no-subjects) policies.
 */
export function mergeTlsSubjectsPolicy(
  config: Record<string, unknown>,
  opts: {
    subjects: string[];
    dnsProvider?: Record<string, unknown> | null;
    email?: string | null;
    policyId?: string;
  },
): Record<string, unknown> {
  const subjects = opts.subjects
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  if (!subjects.length) {
    throw new Error("TLS policy subjects are required");
  }

  const tlsPolicy: Record<string, unknown> = {
    ...(opts.policyId ? { "@id": opts.policyId } : {}),
    subjects,
    issuers: [
      buildAcmeIssuer({
        email: opts.email,
        dnsProvider: opts.dnsProvider ?? null,
      }),
    ],
  };

  if (!config.apps || typeof config.apps !== "object") config.apps = {};
  const apps = config.apps as Record<string, unknown>;
  const tls = (apps.tls ?? {}) as {
    automation?: { policies?: Array<{ subjects?: string[]; "@id"?: string }> };
  };

  const existing = (tls.automation?.policies ?? []).filter((p) => {
    if (opts.policyId && p["@id"] === opts.policyId) return false;

    const ps = (p.subjects ?? []).map((s) => String(s).toLowerCase());
    return !subjectsOverlap(ps, subjects);
  });

  apps.tls = {
    ...tls,
    automation: {
      ...(tls.automation ?? {}),
      policies: orderTlsAutomationPolicies([...existing, tlsPolicy]),
    },
  };

  return config;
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
    ? coveringWildcardSubjects(hostname)
    : [hostname];

  return mergeTlsSubjectsPolicy(config, {
    subjects,
    dnsProvider: opts.dnsProvider,
    email: opts.email,
  });
}

export type EnsureTlsPolicyResult = {
  config: Record<string, unknown>;
  mode: CertMode;
  subjects: string[];
  changed: boolean;
};

/**
 * Apply cert mode to Caddy TLS automation. Existing modes are no-ops that
 * validate a matching policy is present (or accept explicit certSubjects).
 */
export function ensureTlsPolicyForMode(
  config: Record<string, unknown>,
  opts: {
    hostname: string;
    mode: CertMode;
    dnsProvider?: Record<string, unknown> | null;
    email?: string | null;
    /** When selecting a specific existing policy, its subjects */
    certSubjects?: string[] | null;
  },
): EnsureTlsPolicyResult {
  const hostname = opts.hostname.trim().toLowerCase();
  if (!hostname) throw new Error("Hostname is required for TLS policy");

  const policies = listTlsAutomationPolicies(config);
  const explicit = (opts.certSubjects ?? [])
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  if (opts.mode === "existing_host") {
    const match = explicit.length
      ? policies.find((p) => subjectsOverlap(p.subjects, explicit))
      : policies.find((p) => p.subjects.includes(hostname));

    if (!match) {
      throw new Error(
        `No existing TLS automation policy lists ${hostname}. Choose “New certificate” or pick another mode.`,
      );
    }

    return {
      config,
      mode: opts.mode,
      subjects: match.subjects,
      changed: false,
    };
  }

  if (opts.mode === "existing_wildcard") {
    const wild = wildcardSubject(registrableApex(hostname));
    const match = explicit.length
      ? policies.find(
          (p) =>
            subjectsOverlap(p.subjects, explicit) &&
            hostnameCoveredBySubjects(hostname, p.subjects),
        )
      : policies.find(
          (p) =>
            p.subjects.includes(wild) &&
            hostnameCoveredBySubjects(hostname, p.subjects),
        );

    if (!match) {
      throw new Error(
        `No existing wildcard TLS policy covers ${hostname}. Choose “New wildcard” or another mode.`,
      );
    }

    return {
      config,
      mode: opts.mode,
      subjects: match.subjects,
      changed: false,
    };
  }

  if (opts.mode === "new_wildcard") {
    if (!opts.dnsProvider) {
      throw new Error(
        "DNS-01 provider is required to issue a new wildcard certificate",
      );
    }

    const subjects = coveringWildcardSubjects(hostname);
    const next = mergeTlsSubjectsPolicy(config, {
      subjects,
      dnsProvider: opts.dnsProvider,
      email: opts.email,
      policyId: `pocket-caddy-wild-${registrableApex(hostname).replace(/\./g, "-")}`,
    });

    return { config: next, mode: opts.mode, subjects, changed: true };
  }

  // new_host — DNS-01 when a provider is set; otherwise HTTP-01 (ACME with
  // no challenge overrides). Always merge so an older DNS-01 policy that
  // disabled HTTP for this host is replaced, not left in place.
  const subjects = [hostname];
  const next = mergeTlsSubjectsPolicy(config, {
    subjects,
    dnsProvider: opts.dnsProvider ?? null,
    email: opts.email,
    policyId: `pocket-caddy-host-${hostname.replace(/\./g, "-")}`,
  });

  return { config: next, mode: opts.mode, subjects, changed: true };
}
