import {
  CertModeSelect,
  defaultCertModeValue,
  dnsProviderIdForApi,
  type CertMode,
  type CertModeValue,
} from "@/components/CertModeSelect";
import { FloatingDirtyBar } from "@/components/FloatingDirtyBar";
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
import { toastError, toastSuccess } from "@/lib/toast";
import { parseUpstream } from "@/lib/upstream";
import { ArrowLeft, Check, Copy, ExternalLink } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router-dom";

type AuthMode = "none" | "app_oidc" | "forward_auth";
type ProtectMode = "all" | "include" | "exclude";
type SiteKind = "proxy" | "redirect";

type SiteMeta = {
  id: string;
  hostname: string;
  name?: string;
  iconUrl?: string;
  darkIconUrl?: string;
  kind?: SiteKind;
  upstream: string;
  redirectUrl?: string;
  redirectPreservePath?: boolean;
  redirectStatusCode?: number;
  authMode: AuthMode;
  protectMode: ProtectMode;
  pathPatterns: string[];
  pocketIdClientId: string | null;
  allowedGroups: string[];
  sslEnabled: boolean;
  certMode?: CertMode;
  certSubjects?: string[];
  enabled: boolean;
  websockets: boolean;
  forceSsl: boolean;
  hsts: boolean;
  rootRedirect?: string;
  customHeaders?: HeaderPair[];
  headerDebugEnabled?: boolean;
};

type SiteDraft = {
  hostname: string;
  name: string;
  iconUrl: string;
  darkIconUrl: string;
  kind: SiteKind;
  upstream: string;
  redirectUrl: string;
  redirectPreservePath: boolean;
  redirectStatusCode: 301 | 302 | 307 | 308;
  authMode: AuthMode;
  protectMode: ProtectMode;
  pathPatterns: string[];
  allowedGroups: string[];
  selectedOidcClientId: string;
  bootstrapOidc: boolean;
  oidcCallbacks: string[];
  rootRedirect: string;
  customHeaders: HeaderPair[];
  headerDebugEnabled: boolean;
  flags: SiteProxyFlags;
};

function certValueFromMeta(meta: SiteMeta): CertModeValue {
  const certMode = meta.certMode || "new_host";
  const certSubjects = Array.isArray(meta.certSubjects)
    ? meta.certSubjects
    : [];

  return {
    ...defaultCertModeValue,
    certMode,
    certSubjects,
    optionId:
      certMode === "existing_host" || certMode === "existing_wildcard"
        ? `${certMode}:0`
        : certMode,
  };
}

function normalizeDraft(d: SiteDraft): string {
  return JSON.stringify({
    hostname: d.hostname.trim(),
    name: d.name.trim(),
    iconUrl: d.iconUrl.trim(),
    darkIconUrl: d.darkIconUrl.trim(),
    kind: d.kind,
    upstream: d.upstream.trim(),
    redirectUrl: d.redirectUrl.trim(),
    redirectPreservePath: d.redirectPreservePath,
    redirectStatusCode: d.redirectStatusCode,
    authMode: d.authMode,
    protectMode: d.protectMode,
    pathPatterns: compactStringList(d.pathPatterns),
    allowedGroups: [...d.allowedGroups].sort(),
    selectedOidcClientId: d.selectedOidcClientId.trim(),
    bootstrapOidc: d.bootstrapOidc,
    oidcCallbacks: compactStringList(d.oidcCallbacks),
    rootRedirect: d.rootRedirect.trim(),
    customHeaders: compactHeaderPairs(d.customHeaders),
    headerDebugEnabled: d.headerDebugEnabled,
    flags: d.flags,
  });
}

function draftFromMeta(meta: SiteMeta): SiteDraft {
  const status = meta.redirectStatusCode;

  return {
    hostname: meta.hostname,
    name: meta.name || "",
    iconUrl: meta.iconUrl || "",
    darkIconUrl: meta.darkIconUrl || "",
    kind: meta.kind === "redirect" ? "redirect" : "proxy",
    upstream: meta.upstream || "",
    redirectUrl: meta.redirectUrl || "",
    redirectPreservePath: meta.redirectPreservePath !== false,
    redirectStatusCode:
      status === 301 || status === 307 || status === 308 ? status : 302,
    authMode: meta.authMode || "none",
    protectMode: meta.protectMode || "all",
    pathPatterns: meta.pathPatterns?.length ? meta.pathPatterns : [""],
    allowedGroups: meta.allowedGroups || [],
    selectedOidcClientId: meta.pocketIdClientId || "",
    bootstrapOidc: false,
    oidcCallbacks: [`https://${meta.hostname}/oauth/callback`],
    rootRedirect: meta.rootRedirect || "",
    customHeaders: meta.customHeaders?.length
      ? meta.customHeaders
      : [{ name: "", value: "" }],
    headerDebugEnabled: Boolean(meta.headerDebugEnabled),
    flags: {
      enabled: meta.enabled !== false,
      sslEnabled: meta.sslEnabled !== false,
      forceSsl: meta.forceSsl !== false,
      hsts: Boolean(meta.hsts),
      websockets: meta.websockets !== false,
    },
  };
}

export function SiteEditPage() {
  const { t } = useTranslation();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState(true);
  const [loading, setLoading] = useState(true);
  const [groups, setGroups] = useState<PocketGroup[]>([]);
  const [createdSecret, setCreatedSecret] = useState<string | null>(null);
  const [pocketIdClientId, setPocketIdClientId] = useState<string | null>(null);
  const [initialAuthMode, setInitialAuthMode] = useState<AuthMode>("none");
  const [baseline, setBaseline] = useState<SiteDraft | null>(null);
  const [draft, setDraft] = useState<SiteDraft | null>(null);
  const [certModeValue, setCertModeValue] =
    useState<CertModeValue>(defaultCertModeValue);

  const [storedCertMode, setStoredCertMode] = useState<CertMode>("new_host");
  const [defaultAcmeEmail, setDefaultAcmeEmail] = useState("");
  const [certBusy, setCertBusy] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [hostnameCopied, setHostnameCopied] = useState(false);

  useEffect(() => {
    if (!hostnameCopied) return;

    const timer = window.setTimeout(() => setHostnameCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [hostnameCopied]);

  useEffect(() => {
    api<PocketGroup[]>("/api/pocketid/groups")
      .then((list) => setGroups(Array.isArray(list) ? list : []))
      .catch(() => undefined);

    api<{ acmeEmail?: string }>("/api/settings")
      .then((s) => setDefaultAcmeEmail(s.acmeEmail?.trim() || ""))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!id) return;

    setLoading(true);
    api<{ site: SiteMeta; offline: boolean }>(`/api/sites/${id}?view=status`)
      .then(({ site: meta, offline }) => {
        setOffline(offline);
        const next = draftFromMeta(meta);
        setBaseline(next);
        setDraft(next);
        setCertModeValue(certValueFromMeta(meta));
        setStoredCertMode(meta.certMode || "new_host");
        setPocketIdClientId(meta.pocketIdClientId);
        setInitialAuthMode(meta.authMode || "none");
        setError(null);
        setCreatedSecret(null);
      })
      .catch((e: Error) => toastError(e))
      .finally(() => setLoading(false));
  }, [id]);

  const dirty = useMemo(() => {
    if (!baseline || !draft) return false;

    return normalizeDraft(baseline) !== normalizeDraft(draft);
  }, [baseline, draft]);

  function patchDraft(partial: Partial<SiteDraft>) {
    if (offline) return;

    setDraft((prev) => (prev ? { ...prev, ...partial } : prev));
  }

  function discard() {
    if (!baseline) return;

    setDraft({
      ...baseline,
      pathPatterns: [...baseline.pathPatterns],
      allowedGroups: [...baseline.allowedGroups],
      oidcCallbacks: [...baseline.oidcCallbacks],
      flags: { ...baseline.flags },
    });

    setError(null);
    setCreatedSecret(null);
  }

  async function applyCertificate() {
    if (offline || !id || !draft) return;

    setCertBusy(true);
    try {
      const dnsProviderId = dnsProviderIdForApi(certModeValue);
      const result = await api<{ meta?: SiteMeta }>(`/api/sites/${id}`, {
        method: "PATCH",
        json: {
          certMode: certModeValue.certMode,
          certSubjects: certModeValue.certSubjects,
          ...(dnsProviderId !== undefined ? { dnsProviderId } : {}),
          ...(certModeValue.acmeEmail.trim()
            ? { acmeEmail: certModeValue.acmeEmail.trim() }
            : {}),
          sslEnabled: true,
        },
      });

      if (result.meta) {
        setCertModeValue(certValueFromMeta(result.meta));
        setStoredCertMode(result.meta.certMode || "new_host");
        // Keep draft SSL flag in sync if it was off
        if (offline) return;

        setDraft((prev) =>
          prev
            ? {
                ...prev,
                flags: { ...prev.flags, sslEnabled: result.meta!.sslEnabled },
              }
            : prev,
        );

        setBaseline((prev) =>
          prev
            ? {
                ...prev,
                flags: { ...prev.flags, sslEnabled: result.meta!.sslEnabled },
              }
            : prev,
        );
      }

      toastSuccess(t("certMode.applied"));
    } catch (e) {
      toastError(e);
    } finally {
      setCertBusy(false);
    }
  }

  async function save() {
    if (offline || !id || !draft) return;

    setBusy(true);
    setError(null);
    setCreatedSecret(null);
    try {
      const result = await api<{
        meta?: SiteMeta;
        oidcClientSecret?: string | null;
      }>(`/api/sites/${id}`, {
        method: "PATCH",
        json:
          draft.kind === "redirect"
            ? {
                hostname: draft.hostname,
                name: draft.name.trim(),
                iconUrl: draft.iconUrl.trim(),
                darkIconUrl: draft.darkIconUrl.trim(),
                kind: "redirect",
                redirectUrl: draft.redirectUrl.trim(),
                redirectPreservePath: draft.redirectPreservePath,
                redirectStatusCode: draft.redirectStatusCode,
                authMode: "none",
                ...draft.flags,
                websockets: false,
              }
            : {
                hostname: draft.hostname,
                name: draft.name.trim(),
                iconUrl: draft.iconUrl.trim(),
                darkIconUrl: draft.darkIconUrl.trim(),
                kind: "proxy",
                upstream: draft.upstream,
                authMode: draft.authMode,
                protectMode: draft.protectMode,
                pathPatterns: compactStringList(draft.pathPatterns),
                allowedGroupIds: draft.allowedGroups,
                bootstrapOidc:
                  draft.authMode === "app_oidc" && !pocketIdClientId
                    ? draft.bootstrapOidc
                    : false,
                oidcCallbackURLs: compactStringList(draft.oidcCallbacks),
                pocketIdClientId:
                  draft.authMode === "forward_auth"
                    ? draft.selectedOidcClientId
                    : undefined,
                rotateClientSecret:
                  draft.authMode === "forward_auth"
                    ? !draft.selectedOidcClientId ||
                      draft.selectedOidcClientId !== (pocketIdClientId || "")
                    : undefined,
                rootRedirect: draft.rootRedirect.trim(),
                customHeaders: compactHeaderPairs(draft.customHeaders),
                headerDebugEnabled:
                  draft.authMode === "forward_auth"
                    ? draft.headerDebugEnabled
                    : false,
                ...draft.flags,
              },
      });

      if (result.meta) {
        const next = draftFromMeta(result.meta);
        setBaseline(next);
        setDraft(next);
        setPocketIdClientId(result.meta.pocketIdClientId);
        setInitialAuthMode(result.meta.authMode);
      }

      if (result.oidcClientSecret) {
        setCreatedSecret(result.oidcClientSecret);
        toastSuccess(t("siteForm.updatedSecret"));
      } else {
        toastSuccess(t("siteForm.updated"));
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg || t("siteForm.updateFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (offline || !id || !draft) return;

    const expected = draft.hostname.trim();
    if (!expected || deleteConfirm.trim() !== expected) return;

    setDeleting(true);
    setError(null);
    try {
      await api(`/api/sites/${id}`, { method: "DELETE" });
      navigate("/sites", {
        replace: true,
        state: { message: t("siteForm.deletedNav") },
      });
    } catch (e) {
      toastError(e);
      setDeleting(false);
    }
  }

  if (loading || !draft) {
    return (
      <p className="text-sm text-muted-foreground">{t("siteForm.loading")}</p>
    );
  }

  const enablingForwardAuth =
    draft.authMode === "forward_auth" && initialAuthMode !== "forward_auth";

  const canSave =
    Boolean(draft.hostname.trim()) &&
    (draft.kind === "redirect"
      ? Boolean(draft.redirectUrl.trim())
      : Boolean(parseUpstream(draft.upstream).dial));

  const host = draft.hostname.trim();
  const hostScheme = draft.flags.sslEnabled === false ? "http" : "https";
  const hostUrl = host ? `${hostScheme}://${host}` : "";

  return (
    <div className="space-y-6 pb-24">
      <PageHeader
        title={draft.name.trim() || draft.hostname || t("siteForm.editTitle")}
        description={
          hostUrl ? (
            <a
              href={hostUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              title={t("common.openUrl", { url: hostUrl })}
            >
              {hostUrl}
              <ExternalLink className="size-3.5 shrink-0 opacity-70" />
            </a>
          ) : (
            t("siteForm.editDescription")
          )
        }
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

      {offline && (
        <p className="text-sm text-muted-foreground">
          {t("sites.offlineSite")}
        </p>
      )}
      {createdSecret ? (
        <Alert tone="success">
          <p className="font-medium">{t("siteForm.oidcSecretTitle")}</p>
          <code className="mt-2 block break-all text-xs">{createdSecret}</code>
        </Alert>
      ) : null}

      <fieldset disabled={offline} className="min-w-0 space-y-6">
        <Card>
          <CardHeader
            title={t("siteForm.nameCard")}
            description={t("siteForm.nameCardHintEdit")}
          />
          <CardBody>
            <div className="mb-5">
              <SiteIconPicker
                value={{
                  iconUrl: draft.iconUrl,
                  darkIconUrl: draft.darkIconUrl,
                }}
                onChange={(next) =>
                  patchDraft({
                    iconUrl: next.iconUrl,
                    darkIconUrl: next.darkIconUrl,
                  })
                }
                clientName={draft.name || draft.hostname}
              />
            </div>
            <Field label={t("siteForm.name")}>
              <Input
                value={draft.name}
                onChange={(e) => patchDraft({ name: e.target.value })}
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
                value={draft.kind}
                onValueChange={(next) => patchDraft({ kind: next as SiteKind })}
                options={[
                  { value: "proxy", label: t("siteForm.kindProxy") },
                  { value: "redirect", label: t("siteForm.kindRedirect") },
                ]}
              />
            </Field>
            <div className="grid gap-4 md:grid-cols-2">
              <Field
                label={t("siteForm.hostname")}
                hint={
                  hostUrl ? (
                    <a
                      href={hostUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 underline-offset-2 hover:underline"
                    >
                      {t("common.openUrl", { url: hostUrl })}
                      <ExternalLink className="size-3 opacity-70" />
                    </a>
                  ) : undefined
                }
              >
                <Input
                  value={draft.hostname}
                  onChange={(e) => patchDraft({ hostname: e.target.value })}
                />
              </Field>
              {draft.kind === "proxy" ? (
                <UpstreamField
                  value={draft.upstream}
                  onChange={(upstream) => patchDraft({ upstream })}
                  placeholder="app:3000"
                />
              ) : (
                <Field label={t("siteForm.targetUrl")}>
                  <Input
                    value={draft.redirectUrl}
                    onChange={(e) =>
                      patchDraft({ redirectUrl: e.target.value })
                    }
                    placeholder="https://new.example.com"
                    autoComplete="off"
                    spellCheck={false}
                  />
                </Field>
              )}
            </div>

            {draft.kind === "redirect" ? (
              <div className="mb-4 space-y-1">
                <SwitchRow
                  label={t("siteForm.preservePath")}
                  checked={draft.redirectPreservePath}
                  onChange={(redirectPreservePath) =>
                    patchDraft({ redirectPreservePath })
                  }
                />
                <Field label={t("siteForm.statusCode")}>
                  <SelectField
                    value={String(draft.redirectStatusCode)}
                    onValueChange={(next) =>
                      patchDraft({
                        redirectStatusCode: Number(next) as
                          301 | 302 | 307 | 308,
                      })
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
              value={draft.flags}
              onChange={(flags) => patchDraft({ flags })}
              hideWebsockets={draft.kind === "redirect"}
            />
          </CardBody>
        </Card>

        {draft.flags.sslEnabled ? (
          <Card>
            <CardHeader
              title={t("certMode.cardTitle")}
              description={t("certMode.cardHint")}
            />
            <CardBody>
              <p className="mb-3 text-xs text-muted-foreground">
                {t("certMode.currentMode", { mode: storedCertMode })}
              </p>
              {offline ? (
                <p>{certModeValue.certSubjects.join(", ")}</p>
              ) : (
                <CertModeSelect
                  hostname={draft.hostname}
                  value={certModeValue}
                  onChange={setCertModeValue}
                  preferExisting
                  defaultAcmeEmail={defaultAcmeEmail}
                  disabled={certBusy}
                />
              )}
              <div className="mt-4">
                <Button
                  type="button"
                  disabled={offline}
                  loading={certBusy}
                  onClick={() => void applyCertificate()}
                >
                  {t("certMode.apply")}
                </Button>
              </div>
            </CardBody>
          </Card>
        ) : null}

        {draft.kind === "proxy" ? (
          <Card>
            <CardHeader title={t("siteForm.advanced")} />
            <CardBody>
              <Field
                label={t("siteForm.rootRedirect")}
                hint={t("siteForm.rootRedirectHint")}
              >
                <Input
                  value={draft.rootRedirect}
                  onChange={(e) => patchDraft({ rootRedirect: e.target.value })}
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
                    values={draft.customHeaders}
                    onChange={(customHeaders) => patchDraft({ customHeaders })}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      patchDraft({
                        customHeaders: mergeHeaderPresets(
                          draft.customHeaders,
                          FORWARD_AUTH_CLAIM_HEADERS,
                        ),
                      })
                    }
                  >
                    {t("siteForm.addIdentityHeaders")}
                  </Button>
                </div>
              </Field>

              {draft.authMode === "forward_auth" ? (
                <div className="space-y-2">
                  <SwitchRow
                    label={t("siteForm.headerDebug")}
                    description={t("siteForm.headerDebugHint")}
                    checked={draft.headerDebugEnabled}
                    onChange={(headerDebugEnabled) =>
                      patchDraft({ headerDebugEnabled })
                    }
                  />
                  {draft.headerDebugEnabled && draft.hostname.trim() ? (
                    <p className="text-xs text-muted-foreground">
                      {t("siteForm.headerDebugLink")}{" "}
                      <a
                        className="font-mono text-foreground underline-offset-2 hover:underline"
                        href={`https://${draft.hostname.trim()}/.pocket-caddy/headers`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {`https://${draft.hostname.trim()}/.pocket-caddy/headers`}
                      </a>
                    </p>
                  ) : null}
                </div>
              ) : null}
            </CardBody>
          </Card>
        ) : null}

        {draft.kind === "proxy" ? (
          <Card>
            <CardHeader
              title={t("siteForm.auth")}
              description={t("siteForm.authHint")}
            />
            <CardBody>
              <Field label={t("siteForm.authMode")}>
                <SelectField
                  value={draft.authMode}
                  onValueChange={(next) =>
                    patchDraft({ authMode: next as AuthMode })
                  }
                  options={[
                    { value: "none", label: t("siteForm.authNone") },
                    { value: "app_oidc", label: t("siteForm.authAppOidc") },
                    { value: "forward_auth", label: t("siteForm.authForward") },
                  ]}
                />
              </Field>

              {pocketIdClientId ? (
                <p className="mb-4 text-xs text-muted-foreground">
                  Pocket ID client:{" "}
                  <code className="rounded bg-muted px-1 py-0.5">
                    {pocketIdClientId}
                  </code>
                </p>
              ) : null}

              {enablingForwardAuth ? (
                <Alert tone="neutral">
                  {t("siteForm.forwardAuthEnabling")}
                </Alert>
              ) : null}

              {draft.authMode === "app_oidc" ? (
                <div className="mb-4 space-y-3 rounded-xl border border-border/80 bg-muted/20 p-4">
                  {!pocketIdClientId ? (
                    <>
                      <div className="flex items-center gap-2 text-sm">
                        <Checkbox
                          id="edit-bootstrap-oidc"
                          checked={draft.bootstrapOidc}
                          onCheckedChange={(checked) =>
                            patchDraft({ bootstrapOidc: checked === true })
                          }
                        />
                        <Label
                          htmlFor="edit-bootstrap-oidc"
                          className="font-normal"
                        >
                          {t("siteForm.bootstrapOidc")}
                        </Label>
                      </div>
                      {draft.bootstrapOidc ? (
                        <Field label={t("siteForm.callbacks")}>
                          <StringListEditor
                            values={draft.oidcCallbacks}
                            onChange={(oidcCallbacks) =>
                              patchDraft({ oidcCallbacks })
                            }
                            placeholder={`https://${draft.hostname || "app.example.com"}/oauth/callback`}
                            addLabel={t("common.add")}
                          />
                        </Field>
                      ) : null}
                    </>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      {t("siteForm.oidcLinked")}
                    </p>
                  )}
                </div>
              ) : null}

              {draft.authMode === "forward_auth" ? (
                <div className="mb-4 space-y-3 rounded-xl border border-border/80 bg-muted/20 p-4">
                  <OidcClientSelect
                    value={draft.selectedOidcClientId}
                    onChange={(selectedOidcClientId) =>
                      patchDraft({ selectedOidcClientId })
                    }
                  />
                  <Field label={t("siteForm.protectMode")}>
                    <SelectField
                      value={draft.protectMode}
                      onValueChange={(next) =>
                        patchDraft({ protectMode: next as ProtectMode })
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
                  {draft.protectMode !== "all" ? (
                    <Field
                      label={t("siteForm.pathPatterns")}
                      hint={t("siteForm.pathPatternsHint")}
                    >
                      <StringListEditor
                        values={draft.pathPatterns}
                        onChange={(pathPatterns) =>
                          patchDraft({ pathPatterns })
                        }
                        placeholder={
                          draft.protectMode === "include"
                            ? "/admin/*"
                            : "/assets/*"
                        }
                        addLabel={t("common.add")}
                      />
                    </Field>
                  ) : null}
                </div>
              ) : null}

              {draft.authMode === "app_oidc" ||
              draft.authMode === "forward_auth" ? (
                <Field
                  label={t("siteForm.allowedGroups")}
                  hint={t("siteForm.allowedGroupsHint")}
                >
                  <GroupTagsInput
                    groups={groups}
                    value={draft.allowedGroups}
                    onChange={(allowedGroups) => patchDraft({ allowedGroups })}
                  />
                </Field>
              ) : null}
            </CardBody>
          </Card>
        ) : null}

        <Card className="border-destructive/40">
          <CardHeader
            title={t("siteForm.dangerZone")}
            description={t("siteForm.dangerHint")}
            className="text-destructive"
          />
          <CardBody>
            <p className="mb-3 text-sm text-muted-foreground">
              {t("common.typeToConfirm", {
                label: t("sites.confirmHostname"),
              })}
            </p>
            <div className="mb-4 flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-lg border border-border/80 bg-muted/40 px-3 py-2 font-mono text-sm">
                {draft.hostname}
              </code>
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label={
                  hostnameCopied
                    ? t("common.copied")
                    : t("common.copyValue", {
                        label: t("sites.confirmHostname"),
                      })
                }
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(draft.hostname);
                  } catch {
                    const ta = document.createElement("textarea");
                    ta.value = draft.hostname;
                    ta.style.position = "fixed";
                    ta.style.left = "-9999px";
                    document.body.appendChild(ta);
                    ta.select();
                    document.execCommand("copy");
                    document.body.removeChild(ta);
                  }

                  setHostnameCopied(true);
                }}
              >
                {hostnameCopied ? (
                  <Check className="size-4 text-success" />
                ) : (
                  <Copy className="size-4" />
                )}
              </Button>
            </div>
            <Field label={t("siteForm.confirmHostname")}>
              <Input
                value={deleteConfirm}
                onChange={(e) => setDeleteConfirm(e.target.value)}
                placeholder={draft.hostname}
                autoComplete="off"
                spellCheck={false}
              />
            </Field>
            <Button
              variant="destructive"
              loading={deleting}
              disabled={
                deleting ||
                busy ||
                deleteConfirm.trim() !== draft.hostname.trim()
              }
              onClick={() => void remove()}
            >
              {t("siteForm.deleteSite")}
            </Button>
          </CardBody>
        </Card>
      </fieldset>
      <FloatingDirtyBar
        dirty={dirty}
        busy={busy}
        error={error}
        label={t("siteForm.unsaved")}
        detail={draft.hostname || draft.name || undefined}
        saveLabel={t("siteForm.saveCta")}
        discardLabel={t("common.discard")}
        saveDisabled={offline || !canSave}
        onSave={() => void save()}
        onDiscard={discard}
        onClearError={() => setError(null)}
      />
    </div>
  );
}
