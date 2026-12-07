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
};

type PocketGroup = { id: string; name: string; friendlyName?: string };

export function SettingsPage() {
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

  async function load() {
    const next = await api<Settings>("/api/settings");
    setSettings(next);
    setBackups(await api("/api/backups"));
    if (next.oidcClientId) setOidcClientId(next.oidcClientId);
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
                  const updated = await api<Settings>(path, {
                    method: "POST",
                    json: {},
                  });

                  setSettings(updated);
                  setMessage(
                    next
                      ? "Authentication enabled — sign-in is now required."
                      : "Authentication disabled — UI is open again.",
                  );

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
        <CardHeader title="Application" />
        <CardBody>
          <Field label="Public domain">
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
