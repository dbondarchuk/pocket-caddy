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
  Field,
  Input,
  PageHeader,
  Select,
  SwitchRow,
} from "@/components/ui";
import { UpstreamField } from "@/components/UpstreamField";
import { api } from "@/lib/api";
import { parseUpstream } from "@/lib/upstream";
import { ArrowLeft, Check, Copy, ExternalLink } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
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
  const errorRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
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
  const [certMessage, setCertMessage] = useState<string | null>(null);
  const [certError, setCertError] = useState<string | null>(null);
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
    api<SiteMeta>(`/api/sites/${id}`)
      .then((meta) => {
        const next = draftFromMeta(meta);
        setBaseline(next);
        setDraft(next);
        setCertModeValue(certValueFromMeta(meta));
        setStoredCertMode(meta.certMode || "new_host");
        setPocketIdClientId(meta.pocketIdClientId);
        setInitialAuthMode(meta.authMode || "none");
        setError(null);
        setMessage(null);
        setCertError(null);
        setCertMessage(null);
        setCreatedSecret(null);
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, [id]);

  const dirty = useMemo(() => {
    if (!baseline || !draft) return false;

    return normalizeDraft(baseline) !== normalizeDraft(draft);
  }, [baseline, draft]);

  function patchDraft(partial: Partial<SiteDraft>) {
    setDraft((prev) => (prev ? { ...prev, ...partial } : prev));
    setMessage(null);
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
    setMessage(null);
    setCreatedSecret(null);
  }

  async function applyCertificate() {
    if (!id || !draft) return;

    setCertBusy(true);
    setCertError(null);
    setCertMessage(null);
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

      setCertMessage(t("certMode.applied"));
    } catch (e) {
      setCertError(e instanceof Error ? e.message : String(e));
    } finally {
      setCertBusy(false);
    }
  }

  async function save() {
    if (!id || !draft) return;

    setBusy(true);
    setError(null);
    setMessage(null);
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
        setMessage(t("siteForm.updatedSecret"));
      } else {
        setMessage(t("siteForm.updated"));
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg || t("siteForm.updateFailed"));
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

  async function remove() {
    if (!id || !draft) return;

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
      setError(e instanceof Error ? e.message : String(e));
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

      {message ? <Alert tone="success">{message}</Alert> : null}
      {createdSecret ? (
        <Alert tone="success">
          <p className="font-medium">{t("siteForm.oidcSecretTitle")}</p>
          <code className="mt-2 block break-all text-xs">{createdSecret}</code>
        </Alert>
      ) : null}

      <Card>
        <CardHeader
          title={t("siteForm.nameCard")}
          description={t("siteForm.nameCardHintEdit")}
        />
        <CardBody>
          {error && !dirty ? (
            <div ref={errorRef} className="mb-4">
              <Alert tone="danger">
                <p className="font-medium">{t("siteForm.couldNotSave")}</p>
                <p className="mt-1 whitespace-pre-wrap wrap-break-word text-sm">
                  {error}
                </p>
              </Alert>
            </div>
          ) : null}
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
            <Select
              value={draft.kind}
              onChange={(e) => patchDraft({ kind: e.target.value as SiteKind })}
            >
              <option value="proxy">{t("siteForm.kindProxy")}</option>
              <option value="redirect">{t("siteForm.kindRedirect")}</option>
            </Select>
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
                  onChange={(e) => patchDraft({ redirectUrl: e.target.value })}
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
                <Select
                  value={String(draft.redirectStatusCode)}
                  onChange={(e) =>
                    patchDraft({
                      redirectStatusCode: Number(e.target.value) as
                        301 | 302 | 307 | 308,
                    })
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
            {certError ? (
              <div className="mb-4">
                <Alert tone="danger">{certError}</Alert>
              </div>
            ) : null}
            {certMessage ? (
              <div className="mb-4">
                <Alert tone="success">{certMessage}</Alert>
              </div>
            ) : null}
            <p className="mb-3 text-xs text-muted-foreground">
              {t("certMode.currentMode", { mode: storedCertMode })}
            </p>
            <CertModeSelect
              hostname={draft.hostname}
              value={certModeValue}
              onChange={setCertModeValue}
              preferExisting
              defaultAcmeEmail={defaultAcmeEmail}
              disabled={certBusy}
            />
            <div className="mt-4">
              <Button
                type="button"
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
              <Select
                value={draft.authMode}
                onChange={(e) =>
                  patchDraft({ authMode: e.target.value as AuthMode })
                }
              >
                <option value="none">{t("siteForm.authNone")}</option>
                <option value="app_oidc">{t("siteForm.authAppOidc")}</option>
                <option value="forward_auth">
                  {t("siteForm.authForward")}
                </option>
              </Select>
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
              <Alert tone="neutral">{t("siteForm.forwardAuthEnabling")}</Alert>
            ) : null}

            {draft.authMode === "app_oidc" ? (
              <div className="mb-4 space-y-3 rounded-xl border border-border/80 bg-muted/20 p-4">
                {!pocketIdClientId ? (
                  <>
                    <label className="flex cursor-pointer items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="size-4 rounded border-input"
                        checked={draft.bootstrapOidc}
                        onChange={(e) =>
                          patchDraft({ bootstrapOidc: e.target.checked })
                        }
                      />
                      {t("siteForm.bootstrapOidc")}
                    </label>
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
                  <Select
                    value={draft.protectMode}
                    onChange={(e) =>
                      patchDraft({
                        protectMode: e.target.value as ProtectMode,
                      })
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
                {draft.protectMode !== "all" ? (
                  <Field
                    label={t("siteForm.pathPatterns")}
                    hint={t("siteForm.pathPatternsHint")}
                  >
                    <StringListEditor
                      values={draft.pathPatterns}
                      onChange={(pathPatterns) => patchDraft({ pathPatterns })}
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
              deleting || busy || deleteConfirm.trim() !== draft.hostname.trim()
            }
            onClick={() => void remove()}
          >
            {t("siteForm.deleteSite")}
          </Button>
        </CardBody>
      </Card>

      <FloatingDirtyBar
        dirty={dirty}
        busy={busy}
        error={error}
        label={t("siteForm.unsaved")}
        detail={draft.hostname || draft.name || undefined}
        saveLabel={t("siteForm.saveCta")}
        discardLabel={t("common.discard")}
        saveDisabled={!canSave}
        onSave={() => void save()}
        onDiscard={discard}
        onClearError={() => setError(null)}
      />
    </div>
  );
}
