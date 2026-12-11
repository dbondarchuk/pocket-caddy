import {
  CertModeSelect,
  defaultCertModeValue,
  dnsProviderIdForApi,
  type CertModeValue,
} from "@/components/CertModeSelect";
import { GroupTagsInput, type PocketGroup } from "@/components/GroupTagsInput";
import {
  FORWARD_AUTH_CLAIM_HEADERS,
  HeaderPairsEditor,
  compactHeaderPairs,
  mergeHeaderPresets,
  type HeaderPair,
} from "@/components/HeaderPairsEditor";
import { OidcClientSelect } from "@/components/OidcClientSelect";
import { SiteIconPicker } from "@/components/SiteIconPicker";
import {
  SiteProxySwitches,
  type SiteProxyFlags,
} from "@/components/SiteProxySwitches";
import {
  StringListEditor,
  compactStringList,
} from "@/components/StringListEditor";
import {
  Alert,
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
import { UpstreamField } from "@/components/UpstreamField";
import { api } from "@/lib/api";
import { parseUpstream } from "@/lib/upstream";
import { ArrowLeft } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";

export function SiteCreatePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const errorRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [groups, setGroups] = useState<PocketGroup[]>([]);
  const [createdSecret, setCreatedSecret] = useState<string | null>(null);

  const [hostname, setHostname] = useState("");
  const [name, setName] = useState("");
  const [iconUrl, setIconUrl] = useState("");
  const [darkIconUrl, setDarkIconUrl] = useState("");
  const [kind, setKind] = useState<"proxy" | "redirect">("proxy");
  const [upstream, setUpstream] = useState("");
  const [redirectUrl, setRedirectUrl] = useState("");
  const [redirectPreservePath, setRedirectPreservePath] = useState(true);
  const [redirectStatusCode, setRedirectStatusCode] = useState<
    301 | 302 | 307 | 308
  >(302);

  const [flags, setFlags] = useState<SiteProxyFlags>({
    enabled: true,
    sslEnabled: true,
    forceSsl: true,
    hsts: false,
    websockets: true,
  });

  const [certModeValue, setCertModeValue] =
    useState<CertModeValue>(defaultCertModeValue);

  const [defaultAcmeEmail, setDefaultAcmeEmail] = useState("");

  const [authMode, setAuthMode] = useState<
    "none" | "app_oidc" | "forward_auth"
  >("none");

  const [protectMode, setProtectMode] = useState<"all" | "include" | "exclude">(
    "all",
  );

  const [pathPatterns, setPathPatterns] = useState<string[]>([""]);
  const [bootstrapOidc, setBootstrapOidc] = useState(true);
  const [oidcCallbacks, setOidcCallbacks] = useState<string[]>([""]);
  const [allowedGroups, setAllowedGroups] = useState<string[]>([]);
  const [pocketIdClientId, setPocketIdClientId] = useState("");
  const [rootRedirect, setRootRedirect] = useState("");
  const [customHeaders, setCustomHeaders] = useState<HeaderPair[]>([
    { name: "", value: "" },
  ]);

  useEffect(() => {
    api<PocketGroup[]>("/api/pocketid/groups")
      .then((list) => setGroups(Array.isArray(list) ? list : []))
      .catch(() => undefined);

    api<{ acmeEmail?: string }>("/api/settings")
      .then((s) => setDefaultAcmeEmail(s.acmeEmail?.trim() || ""))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (
      authMode === "app_oidc" &&
      hostname &&
      oidcCallbacks.every((c) => !c.trim())
    ) {
      setOidcCallbacks([`https://${hostname}/oauth/callback`]);
    }
  }, [hostname, authMode]); // eslint-disable-line react-hooks/exhaustive-deps

  async function submit() {
    setBusy(true);
    setError(null);
    setCreatedSecret(null);
    try {
      const dnsProviderId = flags.sslEnabled
        ? dnsProviderIdForApi(certModeValue)
        : undefined;

      const result = await api<{
        siteId: string;
        oidcClientSecret?: string | null;
      }>("/api/sites", {
        method: "POST",
        json:
          kind === "redirect"
            ? {
                hostname,
                name: name.trim() || undefined,
                iconUrl: iconUrl.trim() || undefined,
                darkIconUrl: darkIconUrl.trim() || undefined,
                kind: "redirect",
                redirectUrl: redirectUrl.trim(),
                redirectPreservePath,
                redirectStatusCode,
                authMode: "none",
                ...flags,
                websockets: false,
              }
            : {
                hostname,
                name: name.trim() || undefined,
                iconUrl: iconUrl.trim() || undefined,
                darkIconUrl: darkIconUrl.trim() || undefined,
                kind: "proxy",
                upstream,
                ...flags,
                authMode,
                protectMode,
                pathPatterns: compactStringList(pathPatterns),
                allowedGroupIds: allowedGroups,
                bootstrapOidc: authMode === "app_oidc" ? bootstrapOidc : false,
                oidcCallbackURLs: compactStringList(oidcCallbacks),
                pocketIdClientId:
                  authMode === "forward_auth" && pocketIdClientId
                    ? pocketIdClientId
                    : undefined,
                rootRedirect: rootRedirect.trim(),
                customHeaders: compactHeaderPairs(customHeaders),
                ...(flags.sslEnabled
                  ? {
                      certMode: certModeValue.certMode,
                      certSubjects: certModeValue.certSubjects,
                      ...(dnsProviderId !== undefined ? { dnsProviderId } : {}),
                      ...(certModeValue.acmeEmail.trim()
                        ? { acmeEmail: certModeValue.acmeEmail.trim() }
                        : {}),
                    }
                  : {}),
              },
      });

      if (result.oidcClientSecret) {
        setCreatedSecret(result.oidcClientSecret);
      } else {
        navigate("/sites", {
          replace: true,
          state: { message: `Created site ${result.siteId}` },
        });
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setError(message || t("siteForm.createFailed"));
      requestAnimationFrame(() => {
        errorRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "nearest",
        });
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("siteForm.createTitle")}
        description={t("siteForm.createDescription")}
        action={
          <Link
            to="/sites"
            className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-4" />
            {t("siteForm.backToSites")}
          </Link>
        }
      />

      {createdSecret ? (
        <Alert tone="success">
          <p className="font-medium">{t("siteForm.createdSecret")}</p>
          <code className="mt-2 block break-all text-xs">{createdSecret}</code>
          <Button
            className="mt-3"
            size="sm"
            onClick={() => navigate("/sites", { replace: true })}
          >
            {t("siteForm.doneGoSites")}
          </Button>
        </Alert>
      ) : null}

      <Card>
        <CardHeader
          title={t("siteForm.nameCard")}
          description={t("siteForm.nameCardHint")}
        />
        <CardBody>
          {error ? (
            <div ref={errorRef} className="mb-4">
              <Alert tone="danger">
                <p className="font-medium">{t("siteForm.couldNotCreate")}</p>
                <p className="mt-1 whitespace-pre-wrap wrap-break-word text-sm">
                  {error}
                </p>
              </Alert>
            </div>
          ) : null}
          <div className="mb-5">
            <SiteIconPicker
              value={{ iconUrl, darkIconUrl }}
              onChange={(next) => {
                setIconUrl(next.iconUrl);
                setDarkIconUrl(next.darkIconUrl);
              }}
              clientName={name || hostname}
            />
          </div>
          <Field label={t("siteForm.name")}>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="My app"
              maxLength={50}
            />
          </Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title={t("siteForm.details")} />
        <CardBody>
          <Field label={t("siteForm.kind")}>
            <Select
              value={kind}
              onChange={(e) => setKind(e.target.value as "proxy" | "redirect")}
            >
              <option value="proxy">{t("siteForm.kindProxy")}</option>
              <option value="redirect">{t("siteForm.kindRedirect")}</option>
            </Select>
          </Field>

          <div className="grid gap-4 md:grid-cols-2">
            <Field label={t("siteForm.hostname")}>
              <Input
                value={hostname}
                onChange={(e) => setHostname(e.target.value)}
                placeholder="app.example.com"
              />
            </Field>
            {kind === "proxy" ? (
              <UpstreamField
                value={upstream}
                onChange={setUpstream}
                placeholder="app:3000"
              />
            ) : (
              <Field label={t("siteForm.targetUrl")}>
                <Input
                  value={redirectUrl}
                  onChange={(e) => setRedirectUrl(e.target.value)}
                  placeholder="https://new.example.com"
                  autoComplete="off"
                  spellCheck={false}
                />
              </Field>
            )}
          </div>

          {kind === "redirect" ? (
            <div className="mb-4 space-y-1">
              <SwitchRow
                label={t("siteForm.preservePath")}
                checked={redirectPreservePath}
                onChange={setRedirectPreservePath}
              />
              <Field label={t("siteForm.statusCode")}>
                <Select
                  value={String(redirectStatusCode)}
                  onChange={(e) =>
                    setRedirectStatusCode(
                      Number(e.target.value) as 301 | 302 | 307 | 308,
                    )
                  }
                >
                  <option value="301">{t("siteForm.status301")}</option>
                  <option value="302">{t("siteForm.status302")}</option>
                  <option value="307">{t("siteForm.status307")}</option>
                  <option value="308">{t("siteForm.status308")}</option>
                </Select>
              </Field>
            </div>
          ) : null}

          <SiteProxySwitches
            value={flags}
            onChange={setFlags}
            hideWebsockets={kind === "redirect"}
          />
          {flags.sslEnabled ? (
            <CertModeSelect
              hostname={hostname}
              value={certModeValue}
              onChange={setCertModeValue}
              defaultAcmeEmail={defaultAcmeEmail}
            />
          ) : null}

          {kind === "proxy" ? (
            <>
              <details className="mb-4 rounded-xl border border-border/80 bg-muted/20 px-4 py-3">
                <summary className="cursor-pointer text-sm font-medium">
                  {t("siteForm.advanced")}
                </summary>
                <div className="mt-3 space-y-1">
                  <Field
                    label={t("siteForm.rootRedirect")}
                    hint={t("siteForm.rootRedirectHint")}
                  >
                    <Input
                      value={rootRedirect}
                      onChange={(e) => setRootRedirect(e.target.value)}
                      placeholder="/admin"
                      autoComplete="off"
                      spellCheck={false}
                    />
                  </Field>
                  <Field
                    label={t("siteForm.customHeaders")}
                    hint={t("siteForm.customHeadersHint")}
                  >
                    <div className="space-y-3">
                      <HeaderPairsEditor
                        values={customHeaders}
                        onChange={setCustomHeaders}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          setCustomHeaders(
                            mergeHeaderPresets(
                              customHeaders,
                              FORWARD_AUTH_CLAIM_HEADERS,
                            ),
                          )
                        }
                      >
                        {t("siteForm.addIdentityHeaders")}
                      </Button>
                    </div>
                  </Field>
                </div>
              </details>

              <Field label={t("siteForm.authMode")}>
                <Select
                  value={authMode}
                  onChange={(e) =>
                    setAuthMode(e.target.value as typeof authMode)
                  }
                >
                  <option value="none">{t("siteForm.authNone")}</option>
                  <option value="app_oidc">{t("siteForm.authAppOidc")}</option>
                  <option value="forward_auth">
                    {t("siteForm.authForward")}
                  </option>
                </Select>
              </Field>

              {authMode === "app_oidc" ? (
                <div className="mb-4 space-y-3 rounded-xl border border-border/80 bg-muted/20 p-4">
                  <label className="flex cursor-pointer items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="size-4 rounded border-input"
                      checked={bootstrapOidc}
                      onChange={(e) => setBootstrapOidc(e.target.checked)}
                    />
                    {t("siteForm.bootstrapOidc")}
                  </label>
                  {bootstrapOidc ? (
                    <Field label={t("siteForm.callbacks")}>
                      <StringListEditor
                        values={oidcCallbacks}
                        onChange={setOidcCallbacks}
                        placeholder={`https://${hostname || "app.example.com"}/oauth/callback`}
                        addLabel={t("common.add")}
                      />
                    </Field>
                  ) : null}
                </div>
              ) : null}

              {authMode === "forward_auth" ? (
                <div className="mb-4 space-y-3 rounded-xl border border-border/80 bg-muted/20 p-4">
                  <OidcClientSelect
                    value={pocketIdClientId}
                    onChange={setPocketIdClientId}
                  />
                  <Field label={t("siteForm.protectMode")}>
                    <Select
                      value={protectMode}
                      onChange={(e) =>
                        setProtectMode(e.target.value as typeof protectMode)
                      }
                    >
                      <option value="all">{t("siteForm.protectAll")}</option>
                      <option value="include">
                        {t("siteForm.protectInclude")}
                      </option>
                      <option value="exclude">
                        {t("siteForm.protectExclude")}
                      </option>
                    </Select>
                  </Field>
                  {protectMode !== "all" ? (
                    <Field
                      label={t("siteForm.pathPatterns")}
                      hint={t("siteForm.pathPatternsHint")}
                    >
                      <StringListEditor
                        values={pathPatterns}
                        onChange={setPathPatterns}
                        placeholder={
                          protectMode === "include" ? "/admin/*" : "/assets/*"
                        }
                        addLabel={t("common.add")}
                      />
                    </Field>
                  ) : null}
                </div>
              ) : null}

              {authMode === "app_oidc" || authMode === "forward_auth" ? (
                <Field
                  label={t("siteForm.allowedGroups")}
                  hint={t("siteForm.allowedGroupsHint")}
                >
                  <GroupTagsInput
                    groups={groups}
                    value={allowedGroups}
                    onChange={setAllowedGroups}
                  />
                </Field>
              ) : null}
            </>
          ) : null}

          <div className="flex flex-wrap items-center gap-2 pt-2">
            <Button
              loading={busy}
              disabled={
                !hostname.trim() ||
                (kind === "proxy"
                  ? !parseUpstream(upstream).dial
                  : !redirectUrl.trim()) ||
                Boolean(createdSecret)
              }
              onClick={() => void submit()}
            >
              {t("siteForm.createCta")}
            </Button>
            <Button variant="ghost" onClick={() => navigate("/sites")}>
              {t("common.cancel")}
            </Button>
          </div>
          {error ? (
            <p className="mt-3 text-sm text-destructive">
              {t("siteForm.createFailedBanner")}
            </p>
          ) : null}
        </CardBody>
      </Card>
    </div>
  );
}
