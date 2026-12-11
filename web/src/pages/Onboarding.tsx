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
import { Trans, useTranslation } from "react-i18next";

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
  { id: "welcome", labelKey: "onboarding.steps.welcome", icon: Sparkles },
  { id: "caddy", labelKey: "onboarding.steps.caddy", icon: Server },
  { id: "pocketid", labelKey: "onboarding.steps.pocketid", icon: KeyRound },
  { id: "auth", labelKey: "onboarding.steps.auth", icon: ShieldCheck },
  { id: "complete", labelKey: "onboarding.steps.complete", icon: Check },
] as const;

export function OnboardingPage() {
  const { t } = useTranslation();
  const { markSetupComplete, refresh } = useAuth();

  const transComponents = {
    code: <code className="rounded bg-muted px-1 py-0.5 text-xs" />,
    strong: <strong />,
    em: <em />,
  };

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
            t("onboarding.auth.verified", {
              client: "",
            }),
          );

          window.history.replaceState({}, "", "/");
        }
      })
      .catch((e: Error) => setError(e.message));
  }, [t]);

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
        <h1 className="font-display text-[34px] leading-10.5 font-normal tracking-[-0.02em]">
          {t("onboarding.heroTitle")}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {t("onboarding.heroSubtitle")}
        </p>
      </div>

      <div className="animate-fade relative">
        {/* Track through equal-column circle centers: 10% … 90% */}
        <div
          className="pointer-events-none absolute top-4.5 right-[10%] left-[10%] h-px bg-border"
          aria-hidden
        />
        <div
          className="pointer-events-none absolute top-4.5 left-[10%] h-px bg-success/60 transition-[width] duration-(--dur-slow)"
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
                    "relative z-10 flex size-9 items-center justify-center rounded-full border bg-background transition-colors duration-(--dur-slow)",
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
                  {t(step.labelKey)}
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
              <h2 className="text-xl font-semibold">
                {t("onboarding.welcome.title")}
              </h2>
              <p className="mt-2 text-sm text-muted-foreground">
                <Trans
                  i18nKey="onboarding.welcome.body"
                  components={transComponents}
                />
              </p>
            </div>
            <Button
              className="w-full"
              size="lg"
              onClick={() => setStep("caddy")}
            >
              {t("onboarding.welcome.cta")}
              <ChevronRight className="size-4" />
            </Button>
          </CardBody>
        )}

        {state?.step === "caddy" && (
          <CardBody className="space-y-5 p-6 md:p-7">
            <div>
              <h2 className="text-lg font-semibold">
                {t("onboarding.caddy.title")}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {t("onboarding.caddy.subtitle")}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 rounded-xl bg-muted/60 p-1">
              {(
                [
                  ["existing", "onboarding.caddy.tabExisting"],
                  ["bootstrap", "onboarding.caddy.tabBootstrap"],
                ] as const
              ).map(([id, labelKey]) => (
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
                  {t(labelKey)}
                </button>
              ))}
            </div>

            {caddyTab === "existing" ? (
              <div className="animate-fade space-y-1">
                <Field label={t("onboarding.caddy.adminApiUrl")}>
                  <Input
                    value={adminUrl}
                    onChange={(e) => setAdminUrl(e.target.value)}
                    placeholder="https://caddy-admin.home.arpa:2021"
                  />
                </Field>
                <Field label={t("onboarding.caddy.clientCert")}>
                  <Textarea
                    value={clientCert}
                    onChange={(e) => setClientCert(e.target.value)}
                    rows={4}
                  />
                </Field>
                <Field label={t("onboarding.caddy.clientKey")}>
                  <Textarea
                    value={clientKey}
                    onChange={(e) => setClientKey(e.target.value)}
                    rows={4}
                  />
                </Field>
                <Field
                  label={t("onboarding.caddy.caCertOptional")}
                  hint={t("onboarding.caddy.caCertHint")}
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
                        throw new Error(
                          diag.error || t("common.connectionFailed"),
                        );

                      setMessage(
                        t("onboarding.caddy.connected", {
                          version: diag.version,
                        }),
                      );

                      await setStep("pocketid", { caddyConnected: true });
                    } catch (e) {
                      setError(e instanceof Error ? e.message : String(e));
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  <Link2 className="size-4" />
                  {t("onboarding.caddy.testContinue")}
                </Button>
              </div>
            ) : (
              <div className="animate-fade space-y-3">
                <Alert>
                  <Trans
                    i18nKey="onboarding.caddy.mtlsAlert"
                    components={transComponents}
                    values={{
                      example: "https://caddy-admin.home.arpa:2021",
                    }}
                  />
                </Alert>

                <Field
                  label={t("onboarding.caddy.adminIdentity")}
                  hint={t("onboarding.caddy.adminIdentityHint")}
                >
                  <Input
                    value={adminIdentity}
                    onChange={(e) => setAdminIdentity(e.target.value)}
                    placeholder="caddy-admin.home.arpa"
                  />
                </Field>

                <Field
                  label={t("onboarding.caddy.identityMode")}
                  hint={
                    identityMode === "internal"
                      ? t("onboarding.caddy.identityModeInternalHint")
                      : t("onboarding.caddy.identityModeAcmeHint")
                  }
                >
                  <Select
                    value={identityMode}
                    onChange={(e) =>
                      setIdentityMode(e.target.value as "internal" | "acme")
                    }
                  >
                    <option value="internal">
                      {t("onboarding.caddy.identityInternal")}
                    </option>
                    <option value="acme">
                      {t("onboarding.caddy.identityAcme")}
                    </option>
                  </Select>
                </Field>

                <Field
                  label={t("onboarding.caddy.acmeEmail")}
                  hint={
                    identityMode === "acme"
                      ? t("onboarding.caddy.acmeEmailRequiredHint")
                      : t("onboarding.caddy.acmeEmailOptionalHint")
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
                  <p className="font-medium text-foreground">
                    {t("onboarding.caddy.whatToEnter")}
                  </p>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4">
                    <li>
                      <Trans
                        i18nKey="onboarding.caddy.tipHomelab"
                        components={transComponents}
                      />
                    </li>
                    <li>
                      <Trans
                        i18nKey="onboarding.caddy.tipPublic"
                        components={transComponents}
                      />
                    </li>
                    <li>
                      <Trans
                        i18nKey="onboarding.caddy.tipLocalhost"
                        components={transComponents}
                      />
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
                      setMessage(t("onboarding.caddy.bootstrapGenerated"));
                    } catch (e) {
                      setError(e instanceof Error ? e.message : String(e));
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  {t("onboarding.caddy.generateBootstrap")}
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
                                    ? t("onboarding.caddy.adminApiUrlLabel")
                                    : t("common.command")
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
                        <p className="text-sm font-medium">
                          {t("onboarding.caddy.verifyTitle")}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {t("onboarding.caddy.verifyBody")}
                          {hasSavedClientCreds || bootstrap.credentialsSaved
                            ? t("onboarding.caddy.credsSaved")
                            : ""}
                        </p>
                      </div>
                      <Field
                        label={t("onboarding.caddy.adminApiUrl")}
                        hint={t("onboarding.caddy.adminUrlHint")}
                      >
                        <Input
                          value={bootstrapAdminUrl || bootstrap.adminUrl}
                          onChange={(e) => setBootstrapAdminUrl(e.target.value)}
                          placeholder="https://192.168.1.10:2021"
                        />
                      </Field>
                      <div className="rounded-lg border border-border/70 bg-background/40 px-3 py-2.5 text-xs text-muted-foreground space-y-2">
                        <p className="font-medium text-foreground">
                          {t("onboarding.caddy.issuerHelpTitle")}
                        </p>
                        <p>
                          <Trans
                            i18nKey="onboarding.caddy.issuerHelpBody"
                            components={transComponents}
                          />
                        </p>
                        <CopyBlock
                          label={t("onboarding.caddy.exportCa")}
                          command
                          value="curl -s http://127.0.0.1:2019/pki/ca/local | jq -r .root_certificate"
                          maxLines={3}
                        />
                        <CopyBlock
                          label={t("onboarding.caddy.checkListening")}
                          command
                          value="ss -lntp | grep 2021 || netstat -lntp | grep 2021"
                          maxLines={2}
                        />
                        <CopyBlock
                          label={t("onboarding.caddy.inspectAdmin")}
                          command
                          value="curl -s http://127.0.0.1:2019/config/admin"
                          maxLines={2}
                        />
                      </div>
                      <Field
                        label={t("onboarding.caddy.serverCa")}
                        hint={t("onboarding.caddy.serverCaHint")}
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
                          {bootstrapTest.hasCaddySecurity === false
                            ? t("onboarding.caddy.connectedSecurityWarn", {
                                version: bootstrapTest.version,
                              })
                            : t("onboarding.caddy.connectedOk", {
                                version: bootstrapTest.version,
                              })}
                        </Alert>
                      ) : null}
                      {bootstrapTest && !bootstrapTest.ok ? (
                        <Alert tone="danger">
                          {bootstrapTest.error || t("common.connectionFailed")}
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
                                  t("onboarding.caddy.connected", {
                                    version: diag.version,
                                  }),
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
                              {t("onboarding.caddy.testAgain")}
                            </>
                          ) : (
                            <>
                              <Unplug className="size-4" />
                              {t("onboarding.caddy.testConnection")}
                            </>
                          )}
                        </Button>
                        <Button
                          disabled={!bootstrapTest?.ok}
                          onClick={async () => {
                            await setStep("pocketid", { caddyConnected: true });
                          }}
                        >
                          {t("common.continue")}
                          <ChevronRight className="size-4" />
                        </Button>
                      </div>
                      {!bootstrapTest?.ok ? (
                        <p className="text-center text-xs text-muted-foreground">
                          {t("onboarding.caddy.continueLocked")}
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
              <h2 className="text-lg font-semibold">
                {t("onboarding.pocketid.title")}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {t("onboarding.pocketid.subtitle")}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 rounded-xl bg-muted/60 p-1">
              {(
                [
                  ["existing", "onboarding.pocketid.tabExisting"],
                  ["new", "onboarding.pocketid.tabNew"],
                ] as const
              ).map(([id, labelKey]) => (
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
                  {t(labelKey)}
                </button>
              ))}
            </div>

            {pocketTab === "existing" ? (
              <div className="animate-fade">
                <Field label={t("onboarding.pocketid.url")}>
                  <Input
                    value={pocketUrl}
                    onChange={(e) => setPocketUrl(e.target.value)}
                    placeholder="https://id.example.com"
                  />
                </Field>
                <Field label={t("onboarding.pocketid.apiKey")}>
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
                      setMessage(t("onboarding.pocketid.connected"));
                      await setStep("auth", { pocketIdConnected: true });
                    } catch (e) {
                      setError(e instanceof Error ? e.message : String(e));
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  {t("onboarding.pocketid.validateContinue")}
                </Button>
              </div>
            ) : (
              <div className="animate-fade">
                <Field label={t("onboarding.pocketid.publicHostname")}>
                  <Input
                    value={publicHostname}
                    onChange={(e) => setPublicHostname(e.target.value)}
                    placeholder="id.example.com"
                  />
                </Field>
                <Field label={t("onboarding.pocketid.upstream")}>
                  <Input
                    value={pocketUpstream}
                    onChange={(e) => setPocketUpstream(e.target.value)}
                  />
                </Field>
                <Alert>{t("onboarding.pocketid.newAlert")}</Alert>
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

                      setMessage(t("onboarding.pocketid.proxyProvisioned"));

                      setPocketUrl(`https://${publicHostname}`);
                      setPocketTab("existing");
                    } catch (e) {
                      setError(e instanceof Error ? e.message : String(e));
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  {t("onboarding.pocketid.provisionProxy")}
                </Button>
              </div>
            )}
          </CardBody>
        )}

        {state?.step === "auth" && (
          <CardBody className="space-y-5 p-6 md:p-7">
            <div>
              <h2 className="text-lg font-semibold">
                {t("onboarding.auth.title")}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {t("onboarding.auth.subtitle")}
              </p>
            </div>

            {authVerified ? (
              <Alert>
                {t("onboarding.auth.verified", {
                  client: authOidcClientId
                    ? t("onboarding.auth.verifiedClient", {
                        id: authOidcClientId.slice(0, 8),
                      })
                    : "",
                })}
              </Alert>
            ) : null}

            <OidcClientSelect
              value={authOidcClientId}
              onChange={setAuthOidcClientId}
            />

            <Field label={t("onboarding.auth.allowedGroup")}>
              <Select
                value={selectedGroup}
                onChange={(e) => setSelectedGroup(e.target.value)}
              >
                <option value="">{t("onboarding.auth.anyUser")}</option>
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
                            ? t("onboarding.auth.linkedExisting", {
                                uri: result.redirectUri ?? "added",
                              })
                            : t("onboarding.auth.createdOidc", {
                                uri: result.redirectUri ?? "set",
                              }),
                        );
                      } catch (e) {
                        setError(e instanceof Error ? e.message : String(e));
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    {authOidcClientId
                      ? t("onboarding.auth.linkOidc")
                      : t("onboarding.auth.provisionOidc")}
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={!oidcReady && !authOidcClientId}
                    onClick={() => (window.location.href = "/api/auth/login")}
                  >
                    {t("onboarding.auth.testLogin")}
                  </Button>
                </>
              ) : null}

              <Button
                loading={busy}
                disabled={!authVerified}
                onClick={() => finishSetup(true)}
              >
                {t("onboarding.auth.enableFinish")}
              </Button>
              {!authVerified ? (
                <p className="text-xs text-muted-foreground">
                  {t("onboarding.auth.testLoginHint")}
                </p>
              ) : null}
              <Button
                variant="ghost"
                loading={busy}
                onClick={() => finishSetup(false)}
              >
                {t("onboarding.auth.skip")}
              </Button>
            </div>
          </CardBody>
        )}

        {state?.step === "complete" && (
          <CardBody className="space-y-4 p-7 text-center">
            <div className="mx-auto flex size-14 items-center justify-center rounded-2xl border border-success/40 bg-background text-success">
              <Check className="size-7" />
            </div>
            <h2 className="text-xl font-semibold">
              {t("onboarding.complete.title")}
            </h2>
            <p className="text-sm text-muted-foreground">
              {t("onboarding.complete.body")}
            </p>
            <Button
              className="w-full"
              size="lg"
              onClick={() => {
                markSetupComplete();
                void refresh();
              }}
            >
              {t("onboarding.complete.cta")}
            </Button>
          </CardBody>
        )}
      </Card>
    </div>
  );
}
