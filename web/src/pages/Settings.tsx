import {
  CertModeSelect,
  defaultCertModeValue,
  type CertModeValue,
} from "@/components/CertModeSelect";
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
  if (!settings)
    return <p className="text-muted-foreground">{t("settings.loading")}</p>;

  const oidcReady = Boolean(
    settings.hasOidcClient ?? settings.secrets.oidcClientSecret,
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("settings.title")}
        description={t("settings.description")}
      />
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {message ? <Alert tone="success">{message}</Alert> : null}

      <Card>
        <CardHeader
          title={t("settings.authTitle")}
          description={t("settings.authDescription")}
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
                ? t("settings.badgeEnabled")
                : settings.authVerified
                  ? t("settings.badgeVerified")
                  : oidcReady
                    ? t("settings.badgeOidcReady")
                    : t("settings.badgeNotSetup")}
            </Badge>
          }
        />
        <CardBody>
          {!settings.pocketIdUrl || !settings.secrets.pocketIdApiKey ? (
            <Alert tone="danger">{t("settings.connectPocketFirst")}</Alert>
          ) : null}

          {!settings.pocketCaddyDomain ? (
            <Alert>
              {t("settings.publicDomainEmpty", {
                origin:
                  typeof window !== "undefined" ? window.location.origin : "…",
              })}
            </Alert>
          ) : null}

          <OidcClientSelect
            value={oidcClientId}
            onChange={setOidcClientId}
            label={t("oidcSelect.label")}
            hint={t("oidcSelect.hint")}
          />

          <Field label={t("settings.allowedGroup")}>
            <Select
              value={selectedGroup}
              onChange={(e) => setSelectedGroup(e.target.value)}
            >
              <option value="">{t("settings.anyUser")}</option>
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
                      ? t("settings.oidcUpdated", {
                          uri: result.redirectUri,
                        })
                      : t("settings.oidcCreated", {
                          uri: result.redirectUri,
                        }),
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
                ? t("settings.saveRelink")
                : t("settings.provisionOidc")}
            </Button>
            <Button
              variant="outline"
              disabled={!oidcReady}
              onClick={() => (window.location.href = "/api/auth/login")}
            >
              {t("settings.testLogin")}
            </Button>
          </div>

          <div className="mb-3 text-xs text-muted-foreground">
            Status: verified={String(settings.authVerified)} · group=
            {settings.authGroup || "—"} · OIDC=
            {oidcReady ? "configured" : "missing"}
          </div>

          <SwitchRow
            label={t("settings.requireSignIn")}
            description={
              settings.authVerified
                ? t("settings.requireSignInOn")
                : t("settings.requireSignInOff")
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
                      ? t("settings.authEnabledMsg")
                      : t("settings.authDisabledMsg"),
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
          title={t("settings.domainTitle")}
          description={t("settings.domainDescription")}
          action={
            settings.appProxy ? (
              <Badge tone="success">{t("settings.proxyReady")}</Badge>
            ) : settings.publicUrlIsIpOrLocal ? (
              <Badge tone="warning">{t("settings.ipLocal")}</Badge>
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

          <Field label={t("settings.publicHostname")} className="mt-4">
            <Input
              value={publicHostname}
              onChange={(e) => setPublicHostname(e.target.value)}
              placeholder="caddy.example.com"
            />
          </Field>
          <Field label={t("settings.appUpstream")}>
            <Input
              value={appUpstream}
              onChange={(e) => setAppUpstream(e.target.value)}
              placeholder="192.168.1.10:8080"
            />
          </Field>
          <Field
            label={t("settings.dnsProvider")}
            hint={t("settings.dnsProviderHint")}
          >
            <Select
              value={dnsProviderId}
              onChange={(e) => setDnsProviderId(e.target.value)}
            >
              <option value="">Auto (saved DNS provider, else HTTP-01)</option>
              <option value="none">{t("settings.dnsNoneHttp")}</option>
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
            showIssueOptions={false}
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
                      ? t("settings.domainSet", {
                          url: result.publicUrl,
                          oidc: result.oidc.reused
                            ? t("settings.oidcReused")
                            : t("settings.oidcNew"),
                          callbacks,
                        })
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
                ? t("settings.updateDomain")
                : t("settings.switchDomain")}
            </Button>
            {settings.pocketCaddyDomain && !settings.publicUrlIsIpOrLocal ? (
              <Button
                variant="outline"
                onClick={() => {
                  window.location.href = settings.pocketCaddyDomain;
                }}
              >
                {t("settings.openPublicUrl")}
              </Button>
            ) : null}
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title={t("settings.appTitle")}
          description={t("settings.appDescription")}
        />
        <CardBody>
          <Field
            label={t("settings.pocketCaddyDomain")}
            hint={t("settings.pocketCaddyDomainHint")}
          >
            <Input
              value={settings.pocketCaddyDomain}
              onChange={(e) =>
                setSettings({ ...settings, pocketCaddyDomain: e.target.value })
              }
              placeholder="https://caddy.example.com"
            />
          </Field>
          <Field label={t("settings.caddyAdminUrl")}>
            <Input
              value={settings.caddyAdminUrl}
              onChange={(e) =>
                setSettings({ ...settings, caddyAdminUrl: e.target.value })
              }
            />
          </Field>
          <Field label={t("settings.pocketIdUrl")}>
            <Input
              value={settings.pocketIdUrl}
              onChange={(e) =>
                setSettings({ ...settings, pocketIdUrl: e.target.value })
              }
            />
          </Field>
          <Field label={t("settings.acmeEmail")}>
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
            {t("settings.secretsPresent", {
              list:
                Object.entries(settings.secrets)
                  .filter(([, v]) => v)
                  .map(([k]) => k)
                  .join(", ") || "none",
            })}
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
                setMessage(t("settings.settingsSaved"));
              } catch (e) {
                setError(e instanceof Error ? e.message : String(e));
              }
            }}
          >
            {t("common.save")}
          </Button>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title={t("settings.backupsTitle")}
          description={t("settings.backupsDescription")}
        />
        <CardBody className="space-y-3">
          <Button
            variant="secondary"
            onClick={async () => {
              const result = await api<{ file: string }>("/api/backup", {
                method: "POST",
                json: {},
              });

              setMessage(t("settings.backupCreated", { name: result.file }));

              await load();
            }}
          >
            {t("settings.createBackup")}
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
