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
  Checkbox,
  Field,
  Input,
  Label,
  PageHeader,
  SelectField,
  SwitchRow,
} from "@/components/ui";
import { UpstreamField } from "@/components/UpstreamField";
import { api } from "@/lib/api";
import { toastError } from "@/lib/toast";
import { parseUpstream } from "@/lib/upstream";
import { ArrowLeft } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";

export function SiteCreatePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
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
      toastError(message || t("siteForm.createFailed"));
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
            <SelectField
              value={kind}
              onValueChange={(next) => setKind(next as "proxy" | "redirect")}
              options={[
                { value: "proxy", label: t("siteForm.kindProxy") },
                { value: "redirect", label: t("siteForm.kindRedirect") },
              ]}
            />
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
                <SelectField
                  value={String(redirectStatusCode)}
                  onValueChange={(next) =>
                    setRedirectStatusCode(Number(next) as 301 | 302 | 307 | 308)
                  }
                  options={[
                    { value: "301", label: t("siteForm.status301") },
                    { value: "302", label: t("siteForm.status302") },
                    { value: "307", label: t("siteForm.status307") },
                    { value: "308", label: t("siteForm.status308") },
                  ]}
                />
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
                <SelectField
                  value={authMode}
                  onValueChange={(next) => setAuthMode(next as typeof authMode)}
                  options={[
                    { value: "none", label: t("siteForm.authNone") },
                    { value: "app_oidc", label: t("siteForm.authAppOidc") },
                    {
                      value: "forward_auth",
                      label: t("siteForm.authForward"),
                    },
                  ]}
                />
              </Field>

              {authMode === "app_oidc" ? (
                <div className="mb-4 space-y-3 rounded-xl border border-border/80 bg-muted/20 p-4">
                  <div className="flex items-center gap-2 text-sm">
                    <Checkbox
                      id="create-bootstrap-oidc"
                      checked={bootstrapOidc}
                      onCheckedChange={(checked) =>
                        setBootstrapOidc(checked === true)
                      }
                    />
                    <Label
                      htmlFor="create-bootstrap-oidc"
                      className="font-normal"
                    >
                      {t("siteForm.bootstrapOidc")}
                    </Label>
                  </div>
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
                    <SelectField
                      value={protectMode}
                      onValueChange={(next) =>
                        setProtectMode(next as typeof protectMode)
                      }
                      options={[
                        { value: "all", label: t("siteForm.protectAll") },
                        {
                          value: "include",
                          label: t("siteForm.protectInclude"),
                        },
                        {
                          value: "exclude",
                          label: t("siteForm.protectExclude"),
                        },
                      ]}
                    />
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
        </CardBody>
      </Card>
    </div>
  );
}
