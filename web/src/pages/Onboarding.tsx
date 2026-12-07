import { CopyBlock } from "@/components/CopyBlock";
import { OidcClientSelect } from "@/components/OidcClientSelect";
import {
  Alert,
  Button,
  Card,
  CardBody,
  Field,
  Input,
  Select,
  Textarea,
} from "@/components/ui";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useAuth } from "@/state/auth";
import {
  Check,
  ChevronRight,
  KeyRound,
  Link2,
  Loader2,
  Server,
  ShieldCheck,
  Sparkles,
  Unplug,
} from "lucide-react";
import { useEffect, useState } from "react";

type BootstrapStep = {
  title: string;
  detail?: string;
  command?: string;
  commands?: Array<{ label: string; value: string; shell?: boolean }>;
  showConfig?: boolean;
};

type Onboarding = {
  step: string;
  status: string;
  data: Record<string, unknown>;
};

const STEPS = [
  { id: "welcome", label: "Welcome", icon: Sparkles },
  { id: "caddy", label: "Caddy", icon: Server },
  { id: "pocketid", label: "Pocket ID", icon: KeyRound },
  { id: "auth", label: "Auth", icon: ShieldCheck },
  { id: "complete", label: "Done", icon: Check },
] as const;

export function OnboardingPage() {
  const { markSetupComplete, refresh } = useAuth();
  const [state, setState] = useState<Onboarding | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [caddyTab, setCaddyTab] = useState<"existing" | "bootstrap">(
    "existing",
  );

  const [pocketTab, setPocketTab] = useState<"existing" | "new">("existing");

  const [adminUrl, setAdminUrl] = useState("");
  const [clientCert, setClientCert] = useState("");
  const [clientKey, setClientKey] = useState("");
  const [caCert, setCaCert] = useState("");

  const [adminIdentity, setAdminIdentity] = useState("caddy-admin.home.arpa");
  const [identityMode, setIdentityMode] = useState<"internal" | "acme">(
    "internal",
  );

  const [acmeEmail, setAcmeEmail] = useState("");
  const [bootstrap, setBootstrap] = useState<{
    caddyJson: unknown;
    instructions: string;
    steps: BootstrapStep[];
    adminUrl: string;
    clientCertPem?: string;
    clientKeyPem?: string;
    caCertPem?: string;
    credentialsSaved?: boolean;
  } | null>(null);

  const [bootstrapAdminUrl, setBootstrapAdminUrl] = useState("");
  const [bootstrapCa, setBootstrapCa] = useState("");
  const [hasSavedClientCreds, setHasSavedClientCreds] = useState(false);
  const [bootstrapTest, setBootstrapTest] = useState<{
    ok: boolean;
    version?: string;
    hasCaddySecurity?: boolean;
    error?: string;
  } | null>(null);

  const [pocketUrl, setPocketUrl] = useState("");
  const [pocketKey, setPocketKey] = useState("");
  const [groups, setGroups] = useState<
    Array<{ id: string; name: string; friendlyName?: string }>
  >([]);

  const [selectedGroup, setSelectedGroup] = useState("");
  const [authOidcClientId, setAuthOidcClientId] = useState("");
  const [authVerified, setAuthVerified] = useState(false);
  const [oidcReady, setOidcReady] = useState(false);
  const [publicHostname, setPublicHostname] = useState("");
  const [pocketUpstream, setPocketUpstream] = useState("pocket-id:1411");

  async function load() {
    const [data, setup, settings] = await Promise.all([
      api<Onboarding>("/api/onboarding"),
      api<{
        caddyAdminUrl: string;
        hasClientCert: boolean;
        hasClientKey: boolean;
        onboardingData: Record<string, unknown>;
      }>("/api/caddy/setup-state"),
      api<{
        acmeEmail?: string;
        oidcClientId?: string;
        authGroup?: string;
        authVerified?: boolean;
        hasOidcClient?: boolean;
        secrets?: { oidcClientSecret?: boolean };
      }>("/api/settings").catch(() => ({
        acmeEmail: "",
        oidcClientId: "",
        authGroup: "",
        authVerified: false,
        hasOidcClient: false,
      })),
    ]);

    setState(data);
    setHasSavedClientCreds(setup.hasClientCert && setup.hasClientKey);

    const saved = setup.onboardingData ?? {};
    const linkedClientId =
      (typeof saved.authOidcClientId === "string" && saved.authOidcClientId) ||
      settings.oidcClientId ||
      "";

    if (linkedClientId) setAuthOidcClientId(linkedClientId);

    setAuthVerified(Boolean(settings.authVerified));
    setOidcReady(
      Boolean(
        settings.hasOidcClient ??
        (settings.oidcClientId && settings.secrets?.oidcClientSecret),
      ),
    );

    if (typeof saved.adminIdentity === "string" && saved.adminIdentity) {
      setAdminIdentity(saved.adminIdentity);
    }

    if (saved.identityMode === "internal" || saved.identityMode === "acme") {
      setIdentityMode(saved.identityMode);
    }

    const bootEmail =
      typeof (saved.bootstrap as { acmeEmail?: string } | undefined)
        ?.acmeEmail === "string"
        ? (saved.bootstrap as { acmeEmail?: string }).acmeEmail
        : undefined;

    if (typeof saved.acmeEmail === "string" && saved.acmeEmail) {
      setAcmeEmail(saved.acmeEmail);
    } else if (bootEmail) {
      setAcmeEmail(bootEmail);
    } else if (settings.acmeEmail) {
      setAcmeEmail(settings.acmeEmail);
    }

    if (saved.caddyTab === "existing" || saved.caddyTab === "bootstrap") {
      setCaddyTab(saved.caddyTab);
    }

    if (typeof saved.adminUrl === "string" && saved.adminUrl) {
      setAdminUrl(saved.adminUrl);
    }

    const boot = saved.bootstrap as
      | {
          generated?: boolean;
          adminUrl?: string;
          caddyJson?: unknown;
          steps?: BootstrapStep[];
          instructions?: string;
          adminIdentity?: string;
          identityMode?: "internal" | "acme";
        }
      | undefined;

    if (boot?.generated && boot.caddyJson && boot.steps) {
      const url =
        boot.adminUrl ||
        setup.caddyAdminUrl ||
        (boot.adminIdentity ? `https://${boot.adminIdentity}:2021` : "");

      setBootstrap({
        caddyJson: boot.caddyJson,
        steps: boot.steps,
        instructions: boot.instructions || "",
        adminUrl: url,
        credentialsSaved: setup.hasClientCert && setup.hasClientKey,
      });

      setBootstrapAdminUrl(url);
      setCaddyTab("bootstrap");
      if (boot.adminIdentity) setAdminIdentity(boot.adminIdentity);
      if (boot.identityMode === "internal" || boot.identityMode === "acme") {
        setIdentityMode(boot.identityMode);
      }
    } else if (setup.caddyAdminUrl) {
      setBootstrapAdminUrl(setup.caddyAdminUrl);
    }
  }

  useEffect(() => {
    load()
      .then(() => {
        const params = new URLSearchParams(window.location.search);
        if (params.get("setup_auth") === "verified") {
          setAuthVerified(true);
          setMessage(
            "Pocket ID login verified. Enable auth to finish, or skip for now.",
          );

          window.history.replaceState({}, "", "/");
        }
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  // Groups live in React state after Pocket ID validate; reload them on auth
  // so a refresh still populates the Allowed group select.
  useEffect(() => {
    if (state?.step !== "auth") return;

    let cancelled = false;
    api<Array<{ id: string; name: string; friendlyName?: string }>>(
      "/api/pocketid/groups",
    )
      .then((list) => {
        if (cancelled) return;

        const next = Array.isArray(list) ? list : [];
        setGroups(next);

        // Restore allowed group from settings (stored as name or id).
        void api<{ authGroup?: string }>("/api/settings")
          .then((s) => {
            if (cancelled || !s.authGroup?.trim()) return;

            const saved = s.authGroup.trim();
            const match = next.find(
              (g) =>
                g.id === saved || g.name === saved || g.friendlyName === saved,
            );

            if (match) setSelectedGroup(match.id);
          })
          .catch(() => undefined);
      })
      .catch(() => {
        // Pocket ID not configured / unreachable — leave select with default only
      });

    return () => {
      cancelled = true;
    };
  }, [state?.step]);

  async function setStep(step: string, data?: Record<string, unknown>) {
    const next = await api<Onboarding>("/api/onboarding", {
      method: "PATCH",
      json: { step, data },
    });

    setState(next);
    setMessage(null);
    setError(null);
  }

  async function finishSetup(enableAuth = false) {
    setBusy(true);
    try {
      if (enableAuth) {
        await api("/api/auth/enable", { method: "POST", json: {} });
      }

      await api("/api/onboarding", {
        method: "PATCH",
        json: { step: "complete", status: "completed" },
      });

      markSetupComplete();
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  if (!state && !error) {
    return (
      <div className="flex justify-center py-20 text-muted-foreground">
        <Loader2 className="size-5 animate-spin" />
      </div>
    );
  }

  const stepIndex = Math.max(
    0,
    STEPS.findIndex((s) => s.id === state?.step),
  );

  return (
    <div className="space-y-6">
      <div className="animate-scale text-center">
        <h1 className="text-3xl font-semibold tracking-tight">
          Set up Pocket-Caddy
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Connect Caddy and Pocket ID. You can pause anytime — progress is
          saved.
        </p>
      </div>

      <div className="animate-fade relative">
        {/* Track through equal-column circle centers: 10% … 90% */}
        <div
          className="pointer-events-none absolute top-[18px] right-[10%] left-[10%] h-px bg-border"
          aria-hidden
        />
        <div
          className="pointer-events-none absolute top-[18px] left-[10%] h-px bg-success/60 transition-[width] duration-[var(--dur-slow)]"
          style={{
            width: `${(Math.max(stepIndex, 0) / (STEPS.length - 1)) * 80}%`,
          }}
          aria-hidden
        />
        <ol className="relative grid grid-cols-5">
          {STEPS.map((step, i) => {
            const Icon = step.icon;
            const done = i < stepIndex;
            const active = i === stepIndex;
            return (
              <li key={step.id} className="flex flex-col items-center gap-2">
                <div
                  className={cn(
                    // Opaque bg so the progress track does not show through the circle.
                    "relative z-10 flex size-9 items-center justify-center rounded-full border bg-background transition-colors duration-[var(--dur-slow)]",
                    done && "border-success text-success",
                    active &&
                      "border-primary bg-primary text-primary-foreground shadow-sm",
                    !done && !active && "border-border text-muted-foreground",
                  )}
                >
                  {done ? (
                    <Check className="size-4" />
                  ) : (
                    <Icon className="size-4" />
                  )}
                </div>
                <span
                  className={cn(
                    "hidden text-center text-[11px] font-medium sm:block",
                    active ? "text-foreground" : "text-muted-foreground",
                  )}
                >
                  {step.label}
                </span>
              </li>
            );
          })}
        </ol>
      </div>

      {error ? <Alert tone="danger">{error}</Alert> : null}
      {message ? <Alert tone="success">{message}</Alert> : null}

      <Card className="animate-rise overflow-hidden">
        {state?.step === "welcome" && (
          <CardBody className="space-y-5 p-7">
            <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-secondary">
              <Sparkles className="size-6" />
            </div>
            <div className="text-center">
              <h2 className="text-xl font-semibold">Welcome</h2>
              <p className="mt-2 text-sm text-muted-foreground">
                Pocket-Caddy manages Caddy remotely over mTLS and integrates
                with Pocket ID for authentication. Your Caddy build needs{" "}
                <code className="rounded bg-muted px-1 py-0.5 text-xs">
                  caddy-security
                </code>{" "}
                and your DNS modules.
              </p>
            </div>
            <Button
              className="w-full"
              size="lg"
              onClick={() => setStep("caddy")}
            >
              Get started
              <ChevronRight className="size-4" />
            </Button>
          </CardBody>
        )}

        {state?.step === "caddy" && (
          <CardBody className="space-y-5 p-6 md:p-7">
            <div>
              <h2 className="text-lg font-semibold">Connect Caddy</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Use an existing Remote Admin endpoint, or generate bootstrap
                files for a clean install.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 rounded-xl bg-muted/60 p-1">
              {(
                [
                  ["existing", "Existing"],
                  ["bootstrap", "Bootstrap"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setCaddyTab(id)}
                  className={cn(
                    "rounded-lg px-3 py-2 text-sm font-medium transition-all",
                    caddyTab === id
                      ? "bg-background shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>

            {caddyTab === "existing" ? (
              <div className="animate-fade space-y-1">
                <Field label="Admin API URL">
                  <Input
                    value={adminUrl}
                    onChange={(e) => setAdminUrl(e.target.value)}
                    placeholder="https://caddy-admin.home.arpa:2021"
                  />
                </Field>
                <Field label="Client certificate (PEM)">
                  <Textarea
                    value={clientCert}
                    onChange={(e) => setClientCert(e.target.value)}
                    rows={4}
                  />
                </Field>
                <Field label="Client private key (PEM)">
                  <Textarea
                    value={clientKey}
                    onChange={(e) => setClientKey(e.target.value)}
                    rows={4}
                  />
                </Field>
                <Field
                  label="CA certificate (optional)"
                  hint="Needed when verifying internal identity certs."
                >
                  <Textarea
                    value={caCert}
                    onChange={(e) => setCaCert(e.target.value)}
                    rows={3}
                  />
                </Field>
                <Button
                  className="w-full"
                  loading={busy}
                  onClick={async () => {
                    setBusy(true);
                    setError(null);
                    try {
                      const diag = await api<{
                        ok: boolean;
                        error?: string;
                        version?: string;
                      }>("/api/caddy/test", {
                        method: "POST",
                        json: {
                          adminUrl,
                          clientCert,
                          clientKey,
                          caCert: caCert || undefined,
                          save: true,
                        },
                      });

                      if (!diag.ok)
                        throw new Error(diag.error || "Connection failed");

                      setMessage(`Connected to Caddy ${diag.version}`);
                      await setStep("pocketid", { caddyConnected: true });
                    } catch (e) {
                      setError(e instanceof Error ? e.message : String(e));
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  <Link2 className="size-4" />
                  Test & continue
                </Button>
              </div>
            ) : (
              <div className="animate-fade space-y-3">
                <Alert>
                  Caddy’s remote Admin API uses mTLS. The{" "}
                  <strong>identity hostname</strong> is the name on Caddy’s{" "}
                  <em>server</em> certificate for that admin listener — the
                  hostname you’ll put in the Admin API URL (for example{" "}
                  <code className="rounded bg-muted px-1 py-0.5 text-xs">
                    https://caddy-admin.home.arpa:2021
                  </code>
                  ). It is not your website domain unless you deliberately use
                  the same name.
                </Alert>

                <Field
                  label="Admin identity hostname"
                  hint="DNS name (or local hostname) that resolves to your Caddy host from Pocket-Caddy. Examples: caddy-admin.home.arpa, caddy.lan, or admin.caddy.example.com. Avoid bare IPs — Caddy identity expects a hostname."
                >
                  <Input
                    value={adminIdentity}
                    onChange={(e) => setAdminIdentity(e.target.value)}
                    placeholder="caddy-admin.home.arpa"
                  />
                </Field>

                <Field
                  label="Identity mode"
                  hint={
                    identityMode === "internal"
                      ? "Best for homelabs. Caddy issues its own admin cert with an internal CA. After bootstrap, you’ll usually paste that CA into “CA certificate” so Pocket-Caddy can trust the server."
                      : "Best when the identity hostname is a real public DNS name. Caddy gets a publicly trusted cert (Let’s Encrypt). Point DNS at Caddy first; you’ll often need a DNS challenge provider for a private admin hostname."
                  }
                >
                  <Select
                    value={identityMode}
                    onChange={(e) =>
                      setIdentityMode(e.target.value as "internal" | "acme")
                    }
                  >
                    <option value="internal">
                      Internal CA — private/homelab hostname (recommended to
                      start)
                    </option>
                    <option value="acme">
                      Public ACME — public DNS name with Let’s Encrypt
                    </option>
                  </Select>
                </Field>

                <Field
                  label="ACME email"
                  hint={
                    identityMode === "acme"
                      ? "Required for Let’s Encrypt on the admin identity. Also used later for site TLS."
                      : "Optional now (internal CA). Saved for site TLS / Let’s Encrypt later."
                  }
                >
                  <Input
                    type="email"
                    value={acmeEmail}
                    onChange={(e) => setAcmeEmail(e.target.value)}
                    placeholder="admin@example.com"
                    autoComplete="email"
                  />
                </Field>

                <div className="rounded-lg border border-border/70 bg-muted/40 px-3 py-2.5 text-xs text-muted-foreground">
                  <p className="font-medium text-foreground">What to enter</p>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4">
                    <li>
                      Homelab / Tailscale / LAN: use a local name like{" "}
                      <code>caddy-admin.home.arpa</code> and{" "}
                      <strong>Internal CA</strong>.
                    </li>
                    <li>
                      Public hostname you control: e.g.{" "}
                      <code>admin.caddy.example.com</code> and{" "}
                      <strong>Public ACME</strong> (DNS must resolve to this
                      Caddy).
                    </li>
                    <li>
                      Keep the normal Admin API on localhost; only expose the
                      remote listener (default <code>:2021</code>) to your
                      trusted network.
                    </li>
                  </ul>
                </div>

                <Button
                  className="w-full"
                  variant="secondary"
                  loading={busy}
                  disabled={identityMode === "acme" && !acmeEmail.trim()}
                  onClick={async () => {
                    setBusy(true);
                    setError(null);
                    try {
                      const result = await api<{
                        caddyJson: unknown;
                        instructions: string;
                        steps: BootstrapStep[];
                        adminUrl: string;
                        clientCertPem: string;
                        clientKeyPem: string;
                        caCertPem?: string;
                      }>("/api/caddy/bootstrap", {
                        method: "POST",
                        json: {
                          adminIdentity,
                          identityMode,
                          acmeEmail: acmeEmail.trim() || undefined,
                          saveClientCreds: true,
                        },
                      });

                      setBootstrap(result);
                      setBootstrapAdminUrl(result.adminUrl);
                      setHasSavedClientCreds(true);
                      setBootstrapTest(null);
                      setBootstrapCa("");
                      setMessage(
                        "Bootstrap generated. Apply it on your Caddy host, then test the connection.",
                      );
                    } catch (e) {
                      setError(e instanceof Error ? e.message : String(e));
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Generate bootstrap
                </Button>
                {bootstrap ? (
                  <div className="mt-4 space-y-4 animate-rise">
                    <ol className="space-y-4">
                      {bootstrap.steps.map((step, i) => (
                        <li key={i} className="flex gap-3">
                          <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-semibold">
                            {i + 1}
                          </span>
                          <div className="min-w-0 flex-1 space-y-2">
                            <div>
                              <p className="text-sm font-medium leading-snug">
                                {step.title}
                              </p>
                              {step.detail ? (
                                <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
                                  {step.detail}
                                </p>
                              ) : null}
                            </div>
                            {step.command ? (
                              <CopyBlock
                                command={!/^https?:\/\//.test(step.command)}
                                label={
                                  /^https?:\/\//.test(step.command)
                                    ? "Admin API URL"
                                    : "Command"
                                }
                                value={step.command}
                                maxLines={6}
                              />
                            ) : null}
                            {(step.commands ?? []).map((cmd) => (
                              <CopyBlock
                                key={cmd.label}
                                label={cmd.label}
                                value={cmd.value}
                                command={
                                  cmd.shell ?? !/^https?:\/\//.test(cmd.value)
                                }
                                maxLines={6}
                              />
                            ))}
                            {step.showConfig ? (
                              <CopyBlock
                                label="bootstrap.json"
                                value={JSON.stringify(
                                  bootstrap.caddyJson,
                                  null,
                                  2,
                                )}
                                maxLines={14}
                              />
                            ) : null}
                          </div>
                        </li>
                      ))}
                    </ol>

                    <div className="space-y-3 rounded-xl border border-border/80 bg-muted/30 p-4">
                      <div>
                        <p className="text-sm font-medium">Verify connection</p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          After applying the config on Caddy, test mTLS before
                          continuing.
                          {hasSavedClientCreds || bootstrap.credentialsSaved
                            ? " Client cert/key are saved on the server and survive page reloads."
                            : ""}
                        </p>
                      </div>
                      <Field
                        label="Admin API URL"
                        hint="Must be reachable from the Pocket-Caddy server (not only your browser). Prefer a LAN IP over .local if DNS fails in Node."
                      >
                        <Input
                          value={bootstrapAdminUrl || bootstrap.adminUrl}
                          onChange={(e) => setBootstrapAdminUrl(e.target.value)}
                          placeholder="https://192.168.1.10:2021"
                        />
                      </Field>
                      <div className="rounded-lg border border-border/70 bg-background/40 px-3 py-2.5 text-xs text-muted-foreground space-y-2">
                        <p className="font-medium text-foreground">
                          Why you see UNABLE_TO_GET_ISSUER_CERT_LOCALLY
                        </p>
                        <p>
                          With <strong>Internal CA</strong>, Caddy’s remote
                          admin cert is signed by Caddy’s own local CA. Your
                          machine does not trust that CA yet — paste Caddy’s{" "}
                          <strong>root</strong> certificate below (not the
                          client cert).
                        </p>
                        <CopyBlock
                          label="On the Caddy host — export CA root"
                          command
                          value="curl -s http://127.0.0.1:2019/pki/ca/local | jq -r .root_certificate"
                          maxLines={3}
                        />
                        <CopyBlock
                          label="On the Caddy host — check :2021 is listening"
                          command
                          value="ss -lntp | grep 2021 || netstat -lntp | grep 2021"
                          maxLines={2}
                        />
                        <CopyBlock
                          label="On the Caddy host — inspect admin config"
                          command
                          value="curl -s http://127.0.0.1:2019/config/admin"
                          maxLines={2}
                        />
                      </div>
                      <Field
                        label="Caddy server CA certificate"
                        hint="Paste the root_certificate PEM from the export command. Required for Internal CA mode."
                      >
                        <Textarea
                          value={bootstrapCa}
                          onChange={(e) => setBootstrapCa(e.target.value)}
                          rows={5}
                          placeholder="-----BEGIN CERTIFICATE-----"
                        />
                      </Field>

                      {bootstrapTest?.ok ? (
                        <Alert tone="success">
                          Connected to Caddy {bootstrapTest.version}
                          {bootstrapTest.hasCaddySecurity === false
                            ? " — warning: caddy-security not detected"
                            : ""}
                          .
                        </Alert>
                      ) : null}
                      {bootstrapTest && !bootstrapTest.ok ? (
                        <Alert tone="danger">
                          {bootstrapTest.error || "Connection failed"}
                        </Alert>
                      ) : null}

                      <div className="grid gap-2 sm:grid-cols-2">
                        <Button
                          loading={busy}
                          variant={bootstrapTest?.ok ? "secondary" : "default"}
                          onClick={async () => {
                            setBusy(true);
                            setError(null);
                            setBootstrapTest(null);
                            try {
                              const url =
                                bootstrapAdminUrl.trim() || bootstrap.adminUrl;

                              const payload: Record<string, unknown> = {
                                adminUrl: url,
                                // Explicit caCert (even "") avoids a stale wrong CA in SQLite.
                                caCert: bootstrapCa,
                                save: true,
                              };

                              if (
                                bootstrap.clientCertPem &&
                                bootstrap.clientKeyPem
                              ) {
                                payload.clientCert = bootstrap.clientCertPem;
                                payload.clientKey = bootstrap.clientKeyPem;
                              }

                              const diag = await api<{
                                ok: boolean;
                                error?: string;
                                version?: string;
                                hasCaddySecurity?: boolean;
                              }>("/api/caddy/test", {
                                method: "POST",
                                json: payload,
                              });

                              setBootstrapTest(diag);
                              if (diag.ok) {
                                setError(null);
                                setMessage(
                                  `Connected to Caddy ${diag.version}`,
                                );

                                await api("/api/onboarding", {
                                  method: "PATCH",
                                  json: {
                                    data: {
                                      bootstrap: {
                                        generated: true,
                                        adminUrl: url,
                                        caddyJson: bootstrap.caddyJson,
                                        steps: bootstrap.steps,
                                        instructions: bootstrap.instructions,
                                        adminIdentity,
                                        identityMode,
                                      },
                                      caddyConnected: true,
                                    },
                                  },
                                });
                              }
                            } catch (e) {
                              const msg =
                                e instanceof Error ? e.message : String(e);

                              setBootstrapTest({ ok: false, error: msg });
                            } finally {
                              setBusy(false);
                            }
                          }}
                        >
                          {bootstrapTest?.ok ? (
                            <>
                              <Check className="size-4" />
                              Test again
                            </>
                          ) : (
                            <>
                              <Unplug className="size-4" />
                              Test connection
                            </>
                          )}
                        </Button>
                        <Button
                          disabled={!bootstrapTest?.ok}
                          onClick={async () => {
                            await setStep("pocketid", { caddyConnected: true });
                          }}
                        >
                          Continue
                          <ChevronRight className="size-4" />
                        </Button>
                      </div>
                      {!bootstrapTest?.ok ? (
                        <p className="text-center text-xs text-muted-foreground">
                          Continue unlocks after a successful connection test.
                        </p>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </div>
            )}
          </CardBody>
        )}

        {state?.step === "pocketid" && (
          <CardBody className="space-y-5 p-6 md:p-7">
            <div>
              <h2 className="text-lg font-semibold">Connect Pocket ID</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Link an existing instance, or provision HTTPS for a new install
                through Caddy.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 rounded-xl bg-muted/60 p-1">
              {(
                [
                  ["existing", "I have Pocket ID"],
                  ["new", "New install"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setPocketTab(id)}
                  className={cn(
                    "rounded-lg px-3 py-2 text-sm font-medium transition-all",
                    pocketTab === id
                      ? "bg-background shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>

            {pocketTab === "existing" ? (
              <div className="animate-fade">
                <Field label="Pocket ID URL">
                  <Input
                    value={pocketUrl}
                    onChange={(e) => setPocketUrl(e.target.value)}
                    placeholder="https://id.example.com"
                  />
                </Field>
                <Field label="API key">
                  <Input
                    type="password"
                    value={pocketKey}
                    onChange={(e) => setPocketKey(e.target.value)}
                  />
                </Field>
                <Button
                  className="w-full"
                  loading={busy}
                  onClick={async () => {
                    setBusy(true);
                    setError(null);
                    try {
                      const result = await api<{
                        ok: boolean;
                        error?: string;
                        groups: Array<{
                          id: string;
                          name: string;
                          friendlyName?: string;
                        }>;
                      }>("/api/pocketid/test", {
                        method: "POST",
                        json: { url: pocketUrl, apiKey: pocketKey, save: true },
                      });

                      if (!result.ok) throw new Error(result.error || "Failed");

                      setGroups(result.groups || []);
                      setMessage("Pocket ID connected");
                      await setStep("auth", { pocketIdConnected: true });
                    } catch (e) {
                      setError(e instanceof Error ? e.message : String(e));
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Validate & continue
                </Button>
              </div>
            ) : (
              <div className="animate-fade">
                <Field label="Public hostname">
                  <Input
                    value={publicHostname}
                    onChange={(e) => setPublicHostname(e.target.value)}
                    placeholder="id.example.com"
                  />
                </Field>
                <Field label="Upstream (internal)">
                  <Input
                    value={pocketUpstream}
                    onChange={(e) => setPocketUpstream(e.target.value)}
                  />
                </Field>
                <Alert>
                  Do not put forward-auth in front of Pocket ID. Finish its
                  admin setup, create an API key, then validate with the “I have
                  Pocket ID” tab.
                </Alert>
                <Button
                  className="mt-4 w-full"
                  variant="secondary"
                  loading={busy}
                  onClick={async () => {
                    setBusy(true);
                    setError(null);
                    try {
                      await api("/api/pocketid/provision-proxy", {
                        method: "POST",
                        json: {
                          publicHostname,
                          upstream: pocketUpstream,
                        },
                      });

                      setMessage(
                        "Proxy provisioned. Complete Pocket ID setup, then validate.",
                      );

                      setPocketUrl(`https://${publicHostname}`);
                      setPocketTab("existing");
                    } catch (e) {
                      setError(e instanceof Error ? e.message : String(e));
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Provision HTTPS proxy
                </Button>
              </div>
            )}
          </CardBody>
        )}

        {state?.step === "auth" && (
          <CardBody className="space-y-5 p-6 md:p-7">
            <div>
              <h2 className="text-lg font-semibold">Protect Pocket-Caddy</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Optionally require Pocket ID sign-in. You can skip and enable
                this later.
              </p>
            </div>

            {authVerified ? (
              <Alert>
                Pocket ID login verified
                {authOidcClientId
                  ? ` for client ${authOidcClientId.slice(0, 8)}…`
                  : ""}
                . Enable auth to finish setup, or skip and turn it on later in
                Settings.
              </Alert>
            ) : null}

            <OidcClientSelect
              value={authOidcClientId}
              onChange={setAuthOidcClientId}
            />

            <Field label="Allowed group (optional)">
              <Select
                value={selectedGroup}
                onChange={(e) => setSelectedGroup(e.target.value)}
              >
                <option value="">Any authenticated user</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.friendlyName || g.name}
                  </option>
                ))}
              </Select>
            </Field>

            <div className="grid gap-2">
              {!authVerified ? (
                <>
                  <Button
                    loading={busy}
                    onClick={async () => {
                      setBusy(true);
                      setError(null);
                      try {
                        let list = groups;
                        if (!list.length) {
                          list = await api("/api/pocketid/groups");
                          setGroups(list);
                        }

                        const group = list.find((g) => g.id === selectedGroup);
                        const result = await api<{
                          clientId: string;
                          reused?: boolean;
                          redirectUri?: string;
                          publicUrl?: string;
                        }>("/api/auth/provision-oidc", {
                          method: "POST",
                          json: {
                            groupId: selectedGroup || undefined,
                            groupName: group?.name,
                            clientId: authOidcClientId || undefined,
                            rotateClientSecret: true,
                            // Callback must match the URL the browser used to open us.
                            publicUrl: window.location.origin,
                          },
                        });

                        setAuthOidcClientId(result.clientId);
                        setOidcReady(true);
                        setAuthVerified(false);
                        await setStep("auth", {
                          authOidcClientId: result.clientId,
                          oidcLinked: true,
                        });

                        setMessage(
                          result.reused
                            ? `Linked existing OIDC client (callback ${result.redirectUri ?? "added"}). Test login, then enable auth.`
                            : `OIDC client created (callback ${result.redirectUri ?? "set"}). Test login, then enable auth.`,
                        );
                      } catch (e) {
                        setError(e instanceof Error ? e.message : String(e));
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    {authOidcClientId
                      ? "Link OIDC client"
                      : "Provision OIDC client"}
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={!oidcReady && !authOidcClientId}
                    onClick={() => (window.location.href = "/api/auth/login")}
                  >
                    Test Pocket ID login
                  </Button>
                </>
              ) : null}

              <Button
                loading={busy}
                disabled={!authVerified}
                onClick={() => finishSetup(true)}
              >
                Enable auth & finish
              </Button>
              {!authVerified ? (
                <p className="text-xs text-muted-foreground">
                  Complete a test login before enabling auth.
                </p>
              ) : null}
              <Button
                variant="ghost"
                loading={busy}
                onClick={() => finishSetup(false)}
              >
                Skip for now — open dashboard
              </Button>
            </div>
          </CardBody>
        )}

        {state?.step === "complete" && (
          <CardBody className="space-y-4 p-7 text-center">
            <div className="mx-auto flex size-14 items-center justify-center rounded-2xl border border-success/40 bg-background text-success">
              <Check className="size-7" />
            </div>
            <h2 className="text-xl font-semibold">You’re ready</h2>
            <p className="text-sm text-muted-foreground">
              Manage sites, certificates, and DNS from the dashboard.
            </p>
            <Button
              className="w-full"
              size="lg"
              onClick={() => {
                markSetupComplete();
                void refresh();
              }}
            >
              Open dashboard
            </Button>
          </CardBody>
        )}
      </Card>
    </div>
  );
}
