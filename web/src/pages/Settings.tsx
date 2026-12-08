import {
  CertModeSelect,
  defaultCertModeValue,
  type CertModeValue,
} from "@/components/CertModeSelect";
import { LanguageSelect } from "@/components/LanguageSelect";
import { OidcClientSelect } from "@/components/OidcClientSelect";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  PageHeader,
  Select,
  SwitchRow,
} from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/state/auth";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

type Settings = {
  caddyAdminUrl: string;
  pocketIdUrl: string;
  pocketCaddyDomain: string;
  acmeEmail?: string;
  authEnabled: boolean;
  authGroup: string;
  authVerified: boolean;
  onboardingComplete: boolean;
  hasOidcClient?: boolean;
  oidcClientId?: string;
  secrets: Record<string, boolean>;
  acmeEmailApplied?: boolean;
  publicUrlIsIpOrLocal?: boolean;
  appProxy?: { siteId: string; hostname: string; upstream: string } | null;
};

type PocketGroup = { id: string; name: string; friendlyName?: string };

type DnsProviderOption = {
  id: string;
  name: string;
  configured: boolean;
  appliedToCaddy: boolean;
  status: string;
};

export function SettingsPage() {
  const { t } = useTranslation();
  const { refresh } = useAuth();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [backups, setBackups] = useState<Array<{ name: string; size: number }>>(
    [],
  );

  const [groups, setGroups] = useState<PocketGroup[]>([]);
  const [selectedGroup, setSelectedGroup] = useState("");
  const [oidcClientId, setOidcClientId] = useState("");
  const [publicHostname, setPublicHostname] = useState("");
  const [appUpstream, setAppUpstream] = useState("host.docker.internal:8080");
  const [domainNextSteps, setDomainNextSteps] = useState<string[]>([]);
  const [dnsProviders, setDnsProviders] = useState<DnsProviderOption[]>([]);
  const [dnsProviderId, setDnsProviderId] = useState("");
  const [certModeValue, setCertModeValue] =
    useState<CertModeValue>(defaultCertModeValue);

  async function load() {
    const next = await api<Settings>("/api/settings");
    setSettings(next);
    setBackups(await api("/api/backups"));
    if (next.oidcClientId) setOidcClientId(next.oidcClientId);
    if (next.appProxy?.hostname) setPublicHostname(next.appProxy.hostname);
    if (next.appProxy?.upstream) setAppUpstream(next.appProxy.upstream);

    try {
      const providers = await api<DnsProviderOption[]>("/api/dns/providers");
      const list = Array.isArray(providers) ? providers : [];
      setDnsProviders(list);
      setDnsProviderId((prev) => {
        if (prev) return prev;

        const preferred =
          list.find((p) => p.appliedToCaddy && p.configured)?.id ||
          list.find((p) => p.configured)?.id ||
          "";

        return preferred;
      });
    } catch {
      // DNS page may be unavailable during early setup
    }
  }

  useEffect(() => {
    load().catch((e: Error) => setError(e.message));
    api<PocketGroup[]>("/api/pocketid/groups")
      .then((list) => setGroups(Array.isArray(list) ? list : []))
      .catch(() => undefined);
  }, []);

  // authGroup is stored as Pocket ID group name (OIDC claim), select uses ids
  useEffect(() => {
    const saved = settings?.authGroup?.trim();
    if (!saved) {
      setSelectedGroup("");
      return;
    }

    if (!groups.length) return;

    const match = groups.find(
      (g) => g.id === saved || g.name === saved || g.friendlyName === saved,
    );

    setSelectedGroup(match?.id ?? "");
  }, [settings?.authGroup, groups]);

  if (error && !settings) return <Alert tone="danger">{error}</Alert>;
  if (!settings) return <p className="text-muted-foreground">Loading…</p>;

  const oidcReady = Boolean(
    settings.hasOidcClient ?? settings.secrets.oidcClientSecret,
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="Environment variables seed initial values only; saved settings persist in SQLite."
      />
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {message ? <Alert tone="success">{message}</Alert> : null}

      <Card>
        <CardHeader
          title={t("settings.languageTitle")}
          description={t("settings.languageDescription")}
        />
        <CardBody>
          <div className="max-w-xs">
            <LanguageSelect />
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Authentication"
          description="Protect Pocket-Caddy with Pocket ID after the wizard."
          action={
            <Badge
              tone={
                settings.authEnabled
                  ? "success"
                  : settings.authVerified
                    ? "warning"
                    : "neutral"
              }
            >
              {settings.authEnabled
                ? "enabled"
                : settings.authVerified
                  ? "verified · not enforced"
                  : oidcReady
                    ? "OIDC ready"
                    : "not set up"}
            </Badge>
          }
        />
        <CardBody>
          {!settings.pocketIdUrl || !settings.secrets.pocketIdApiKey ? (
            <Alert tone="danger">
              Connect Pocket ID first (URL + API key) in Application settings
              below, then return here to provision auth.
            </Alert>
          ) : null}

          {!settings.pocketCaddyDomain ? (
            <Alert>
              Public domain is empty — linking OIDC will use the URL you are
              browsing right now (
              {typeof window !== "undefined" ? window.location.origin : "…"})
              and save it.
            </Alert>
          ) : null}

          <OidcClientSelect
            value={oidcClientId}
            onChange={setOidcClientId}
            hint="Pick an existing Pocket-Caddy client to reuse it, or create a new one."
          />

          <Field
            label="Allowed Pocket ID group (optional)"
            hint="Leave empty to allow any authenticated Pocket ID user."
          >
            <Select
              value={selectedGroup}
              onChange={(e) => setSelectedGroup(e.target.value)}
            >
              <option value="">Any authenticated user</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.friendlyName && g.friendlyName !== g.name
                    ? `${g.friendlyName} (${g.name})`
                    : g.name}
                </option>
              ))}
            </Select>
          </Field>

          <div className="mb-4 grid gap-2 sm:grid-cols-2">
            <Button
              loading={busy}
              variant="secondary"
              onClick={async () => {
                setBusy(true);
                setError(null);
                setMessage(null);
                try {
                  const group = groups.find(
                    (g) => g.id === selectedGroup || g.name === selectedGroup,
                  );

                  const result = await api<{
                    clientId: string;
                    redirectUri: string;
                    reused?: boolean;
                  }>("/api/auth/provision-oidc", {
                    method: "POST",
                    json: {
                      groupId: group?.id || selectedGroup || undefined,
                      groupName: group?.name,
                      clientId: oidcClientId || undefined,
                      // Mint a new secret when linking/changing client; reuse if same.
                      rotateClientSecret:
                        !oidcClientId ||
                        oidcClientId !== (settings.oidcClientId || ""),
                      // Callback / launch URL from the URL the user opened.
                      publicUrl: window.location.origin,
                    },
                  });

                  setOidcClientId(result.clientId);
                  setMessage(
                    result.reused
                      ? `Using existing OIDC client. Redirect URI: ${result.redirectUri}`
                      : `OIDC client provisioned. Redirect URI: ${result.redirectUri}`,
                  );

                  await load();
                  await refresh();
                } catch (e) {
                  setError(e instanceof Error ? e.message : String(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              {oidcReady
                ? "Save / re-link OIDC client"
                : "Provision OIDC client"}
            </Button>
            <Button
              variant="outline"
              disabled={!oidcReady}
              onClick={() => (window.location.href = "/api/auth/login")}
            >
              Test Pocket ID login
            </Button>
          </div>

          <div className="mb-3 text-xs text-muted-foreground">
            Status: verified={String(settings.authVerified)} · group=
            {settings.authGroup || "—"} · OIDC=
            {oidcReady ? "configured" : "missing"}
          </div>

          <SwitchRow
            label="Require Pocket ID sign-in"
            description={
              settings.authVerified
                ? "Enforce login for the Pocket-Caddy UI."
                : "Provision OIDC and complete a test login before enabling."
            }
            checked={settings.authEnabled}
            disabled={!settings.authVerified && !settings.authEnabled}
            onChange={(next) => {
              void (async () => {
                setBusy(true);
                setError(null);
                setMessage(null);
                try {
                  const path = next ? "/api/auth/enable" : "/api/auth/disable";
                  await api(path, {
                    method: "POST",
                    json: {},
                  });

                  setMessage(
                    next
                      ? "Authentication enabled — sign-in is now required."
                      : "Authentication disabled — UI is open again.",
                  );

                  await load();
                  await refresh();
                } catch (e) {
                  setError(e instanceof Error ? e.message : String(e));
                } finally {
                  setBusy(false);
                }
              })();
            }}
          />
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Public domain"
          description="Expose Pocket-Caddy on a DNS hostname via Caddy. Adds the public OIDC callback alongside any existing IP one."
          action={
            settings.appProxy ? (
              <Badge tone="success">proxy ready</Badge>
            ) : settings.publicUrlIsIpOrLocal ? (
              <Badge tone="warning">IP / local</Badge>
            ) : null
          }
        />
        <CardBody>
          {settings.publicUrlIsIpOrLocal ? (
            <Alert>
              You are on an IP or local URL (
              {settings.pocketCaddyDomain || "unset"}). Switch to a public
              domain to get HTTPS and correct Pocket ID redirect URIs.
            </Alert>
          ) : settings.appProxy ? (
            <Alert tone="success">
              Caddy proxy site{" "}
              <code className="rounded bg-muted px-1 py-0.5 text-xs">
                {settings.appProxy.siteId}
              </code>{" "}
              serves <strong>{settings.appProxy.hostname}</strong> →{" "}
              {settings.appProxy.upstream}. Re-run below to change hostname or
              upstream.
            </Alert>
          ) : (
            <Alert>
              Creates a Caddy reverse proxy for Pocket-Caddy, saves{" "}
              <code className="rounded bg-muted px-1 py-0.5 text-xs">
                https://&lt;hostname&gt;
              </code>{" "}
              as the public URL, and adds that OIDC callback without removing
              your existing IP/local one.
            </Alert>
          )}

          <Field
            label="Public hostname"
            hint="DNS name pointing at your Caddy host (not an IP)."
            className="mt-4"
          >
            <Input
              value={publicHostname}
              onChange={(e) => setPublicHostname(e.target.value)}
              placeholder="caddy.example.com"
            />
          </Field>
          <Field
            label="Upstream (internal)"
            hint="Where Caddy reaches Pocket-Caddy — LAN IP:port or Docker DNS name."
          >
            <Input
              value={appUpstream}
              onChange={(e) => setAppUpstream(e.target.value)}
              placeholder="192.168.1.10:8080"
            />
          </Field>
          <Field
            label="TLS / DNS-01 provider"
            hint="Homelab setups should use DNS-01 (e.g. Porkbun). Save credentials under DNS first. HTTP-01 needs port 80 open to the public internet."
          >
            <Select
              value={dnsProviderId}
              onChange={(e) => setDnsProviderId(e.target.value)}
            >
              <option value="">Auto (saved DNS provider, else HTTP-01)</option>
              <option value="none">HTTP-01 only (no DNS-01)</option>
              {dnsProviders
                .filter((p) => p.configured)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.appliedToCaddy ? " (applied)" : ""}
                    {p.status === "missing" ? " — module missing in Caddy" : ""}
                  </option>
                ))}
            </Select>
          </Field>
          <CertModeSelect
            hostname={publicHostname}
            value={certModeValue}
            onChange={setCertModeValue}
          />
          {!settings.acmeEmail?.trim() ? (
            <Alert>
              Set an ACME email in Application settings below before issuing
              certificates.
            </Alert>
          ) : null}
          {!dnsProviders.some((p) => p.configured) ? (
            <Alert>
              No DNS provider saved yet. Open DNS, save Porkbun (or another
              provider), then re-run this switch for reliable TLS.
            </Alert>
          ) : null}

          {domainNextSteps.length ? (
            <ul className="mb-4 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
              {domainNextSteps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ul>
          ) : null}

          <div className="mb-1 flex flex-wrap gap-2">
            <Button
              loading={busy}
              disabled={!publicHostname.trim() || !appUpstream.trim()}
              onClick={async () => {
                setBusy(true);
                setError(null);
                setMessage(null);
                setDomainNextSteps([]);
                try {
                  const result = await api<{
                    publicUrl: string;
                    hostname: string;
                    siteId: string;
                    tlsMode?: string;
                    dnsProviderId?: string | null;
                    oidc: {
                      clientId: string;
                      redirectUri: string;
                      reused: boolean;
                      callbackURLs?: string[];
                    } | null;
                    nextSteps?: string[];
                  }>("/api/app/provision-public-domain", {
                    method: "POST",
                    json: {
                      publicHostname,
                      upstream: appUpstream,
                      clientId: oidcClientId || undefined,
                      dnsProviderId: dnsProviderId || undefined,
                      certMode: certModeValue.certMode,
                      certSubjects: certModeValue.certSubjects,
                    },
                  });

                  if (result.oidc?.clientId) {
                    setOidcClientId(result.oidc.clientId);
                  }

                  setDomainNextSteps(result.nextSteps ?? []);
                  const callbacks = result.oidc?.callbackURLs?.length
                    ? result.oidc.callbackURLs.join(", ")
                    : result.oidc?.redirectUri;

                  setMessage(
                    result.oidc
                      ? `Public domain set to ${result.publicUrl}. OIDC ${result.oidc.reused ? "updated" : "created"} — callbacks kept: ${callbacks}`
                      : `Public domain set to ${result.publicUrl}. Proxy site ${result.siteId} applied.`,
                  );

                  await load();
                  await refresh();
                } catch (e) {
                  setError(e instanceof Error ? e.message : String(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              {settings.appProxy
                ? "Update public domain"
                : "Switch to public domain"}
            </Button>
            {settings.pocketCaddyDomain && !settings.publicUrlIsIpOrLocal ? (
              <Button
                variant="outline"
                onClick={() => {
                  window.location.href = settings.pocketCaddyDomain;
                }}
              >
                Open public URL
              </Button>
            ) : null}
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Application" />
        <CardBody>
          <Field
            label="Public domain"
            hint="Saved OIDC / callback base URL. Prefer “Switch to public domain” above so Caddy and Pocket ID stay in sync."
          >
            <Input
              value={settings.pocketCaddyDomain}
              onChange={(e) =>
                setSettings({ ...settings, pocketCaddyDomain: e.target.value })
              }
              placeholder="https://caddy.example.com"
            />
          </Field>
          <Field label="Caddy Admin URL">
            <Input
              value={settings.caddyAdminUrl}
              onChange={(e) =>
                setSettings({ ...settings, caddyAdminUrl: e.target.value })
              }
            />
          </Field>
          <Field label="Pocket ID URL">
            <Input
              value={settings.pocketIdUrl}
              onChange={(e) =>
                setSettings({ ...settings, pocketIdUrl: e.target.value })
              }
            />
          </Field>
          <Field
            label="ACME email"
            hint="Let’s Encrypt contact address for site TLS and admin ACME. Applied to Caddy when you save."
          >
            <Input
              type="email"
              value={settings.acmeEmail ?? ""}
              onChange={(e) =>
                setSettings({ ...settings, acmeEmail: e.target.value })
              }
              placeholder="admin@example.com"
              autoComplete="email"
            />
          </Field>
          <div className="mb-4 text-sm">
            Secrets present:{" "}
            {Object.entries(settings.secrets)
              .filter(([, v]) => v)
              .map(([k]) => k)
              .join(", ") || "none"}
          </div>
          <Button
            onClick={async () => {
              setError(null);
              try {
                const next = await api<Settings>("/api/settings", {
                  method: "PATCH",
                  json: {
                    pocketCaddyDomain: settings.pocketCaddyDomain,
                    caddyAdminUrl: settings.caddyAdminUrl,
                    pocketIdUrl: settings.pocketIdUrl,
                    acmeEmail: settings.acmeEmail ?? "",
                  },
                });

                setSettings(next);
                setMessage(
                  next.acmeEmailApplied
                    ? "Settings saved — ACME email applied to Caddy."
                    : "Settings saved",
                );
              } catch (e) {
                setError(e instanceof Error ? e.message : String(e));
              }
            }}
          >
            Save
          </Button>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Database backups" />
        <CardBody className="space-y-3">
          <Button
            variant="secondary"
            onClick={async () => {
              const result = await api<{ file: string }>("/api/backup", {
                method: "POST",
                json: {},
              });

              setMessage(`Backup created: ${result.file}`);
              await load();
            }}
          >
            Create backup
          </Button>
          <ul className="text-sm">
            {backups.map((b) => (
              <li key={b.name}>
                {b.name} ({Math.round(b.size / 1024)} KB)
              </li>
            ))}
          </ul>
        </CardBody>
      </Card>
    </div>
  );
}
