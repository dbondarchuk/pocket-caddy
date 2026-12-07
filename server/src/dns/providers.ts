export type DnsProviderDefinition = {
  id: string;
  name: string;
  /** Caddy module name, e.g. dns.providers.cloudflare */
  module: string;
  /** xcaddy package path */
  xcaddyPackage: string;
  fields: Array<{
    key: string;
    label: string;
    secret?: boolean;
    required?: boolean;
    placeholder?: string;
  }>;
  /** Build the provider object nested under challenges.dns.provider */
  buildProviderConfig: (
    values: Record<string, string>,
  ) => Record<string, unknown>;
};

export const DNS_PROVIDERS: DnsProviderDefinition[] = [
  {
    id: "cloudflare",
    name: "Cloudflare",
    module: "dns.providers.cloudflare",
    xcaddyPackage: "github.com/caddy-dns/cloudflare",
    fields: [
      {
        key: "api_token",
        label: "API Token",
        secret: true,
        required: true,
        placeholder: "Cloudflare API token with Zone.DNS edit",
      },
    ],
    buildProviderConfig: (v) => ({
      name: "cloudflare",
      api_token: v.api_token,
    }),
  },
  {
    id: "route53",
    name: "AWS Route53",
    module: "dns.providers.route53",
    xcaddyPackage: "github.com/caddy-dns/route53",
    fields: [
      { key: "access_key_id", label: "Access Key ID", required: true },
      {
        key: "secret_access_key",
        label: "Secret Access Key",
        secret: true,
        required: true,
      },
      { key: "region", label: "Region", placeholder: "us-east-1" },
    ],
    buildProviderConfig: (v) => ({
      name: "route53",
      access_key_id: v.access_key_id,
      secret_access_key: v.secret_access_key,
      region: v.region || "us-east-1",
    }),
  },
  {
    id: "digitalocean",
    name: "DigitalOcean",
    module: "dns.providers.digitalocean",
    xcaddyPackage: "github.com/caddy-dns/digitalocean",
    fields: [
      {
        key: "auth_token",
        label: "Auth Token",
        secret: true,
        required: true,
      },
    ],
    buildProviderConfig: (v) => ({
      name: "digitalocean",
      auth_token: v.auth_token,
    }),
  },
  {
    id: "gandi",
    name: "Gandi",
    module: "dns.providers.gandi",
    xcaddyPackage: "github.com/caddy-dns/gandi",
    fields: [
      {
        key: "api_token",
        label: "API Token",
        secret: true,
        required: true,
      },
    ],
    buildProviderConfig: (v) => ({
      name: "gandi",
      api_token: v.api_token,
    }),
  },
  {
    id: "porkbun",
    name: "Porkbun",
    module: "dns.providers.porkbun",
    xcaddyPackage: "github.com/caddy-dns/porkbun",
    fields: [
      {
        key: "api_key",
        label: "API Key",
        secret: true,
        required: true,
        placeholder: "Porkbun API key",
      },
      {
        key: "api_secret_key",
        label: "API Secret Key",
        secret: true,
        required: true,
        placeholder: "Porkbun API secret key",
      },
    ],
    buildProviderConfig: (v) => ({
      name: "porkbun",
      api_key: v.api_key,
      api_secret_key: v.api_secret_key,
    }),
  },
];

export function getProvider(id: string): DnsProviderDefinition | undefined {
  return DNS_PROVIDERS.find((p) => p.id === id);
}

export function moduleStatus(
  availableModules: string[],
  provider: DnsProviderDefinition,
): "available" | "missing" | "unknown" {
  if (!availableModules.length) return "unknown";

  const hit = availableModules.some(
    (m) =>
      m === provider.module ||
      m.endsWith(provider.id) ||
      m.includes(provider.module) ||
      m.includes(`dns.providers.${provider.id}`),
  );

  return hit ? "available" : "missing";
}
