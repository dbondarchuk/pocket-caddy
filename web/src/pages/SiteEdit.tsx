import {
  CertModeSelect,
  defaultCertModeValue,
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
  flags: SiteProxyFlags;
  certModeValue: CertModeValue;
};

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
    flags: d.flags,
    certModeValue: d.certModeValue,
  });
}

function draftFromMeta(meta: SiteMeta): SiteDraft {
  const status = meta.redirectStatusCode;
  const certMode = meta.certMode || "new_host";
  const certSubjects = Array.isArray(meta.certSubjects)
    ? meta.certSubjects
    : [];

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
    flags: {
      enabled: meta.enabled !== false,
      sslEnabled: meta.sslEnabled !== false,
      forceSsl: meta.forceSsl !== false,
      hsts: Boolean(meta.hsts),
      websockets: meta.websockets !== false,
    },
    certModeValue: {
      ...defaultCertModeValue,
      certMode,
      certSubjects,
      optionId:
        certMode === "existing_host" || certMode === "existing_wildcard"
          ? `${certMode}:0`
          : certMode,
    },
  };
}

export function SiteEditPage() {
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
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [hostnameCopied, setHostnameCopied] = useState(false);

  useEffect(() => {
    if (!hostnameCopied) return;

    const t = window.setTimeout(() => setHostnameCopied(false), 1600);
    return () => window.clearTimeout(t);
  }, [hostnameCopied]);

  useEffect(() => {
    api<PocketGroup[]>("/api/pocketid/groups")
      .then((list) => setGroups(Array.isArray(list) ? list : []))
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
        setPocketIdClientId(meta.pocketIdClientId);
        setInitialAuthMode(meta.authMode || "none");
        setError(null);
        setMessage(null);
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
      certModeValue: {
        ...baseline.certModeValue,
        certSubjects: [...baseline.certModeValue.certSubjects],
      },
    });

    setError(null);
    setMessage(null);
    setCreatedSecret(null);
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
                certMode: draft.certModeValue.certMode,
                certSubjects: draft.certModeValue.certSubjects,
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
                ...draft.flags,
                certMode: draft.certModeValue.certMode,
                certSubjects: draft.certModeValue.certSubjects,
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
        setMessage("Site updated — copy the new OIDC client secret below.");
      } else {
        setMessage("Site updated");
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg || "Failed to update site");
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
      navigate("/sites", { replace: true, state: { message: "Site deleted" } });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setDeleting(false);
    }
  }

  if (loading || !draft) {
    return <p className="text-sm text-muted-foreground">Loading site…</p>;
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
        title={draft.name.trim() || draft.hostname || "Edit site"}
        description={
          hostUrl ? (
            <a
              href={hostUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              title={`Open ${hostUrl}`}
            >
              {hostUrl}
              <ExternalLink className="size-3.5 shrink-0 opacity-70" />
            </a>
          ) : (
            "Proxy options, Pocket ID OIDC, and forward auth"
          )
        }
        action={
          <Link
            to="/sites"
            className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-4" />
            Back to sites
          </Link>
        }
      />

      {message ? <Alert tone="success">{message}</Alert> : null}
      {createdSecret ? (
        <Alert tone="success">
          <p className="font-medium">OIDC client secret (copy now)</p>
          <code className="mt-2 block break-all text-xs">{createdSecret}</code>
        </Alert>
      ) : null}

      <Card>
        <CardHeader
          title="Name"
          description="Display name and icon. Synced to the Pocket ID OIDC client on save."
        />
        <CardBody>
          {error && !dirty ? (
            <div ref={errorRef} className="mb-4">
              <Alert tone="danger">
                <p className="font-medium">Couldn’t save site</p>
                <p className="mt-1 whitespace-pre-wrap break-words text-sm">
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
          <Field label="Name">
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
        <CardHeader
          title={
            draft.kind === "redirect" ? "Redirect settings" : "Proxy settings"
          }
        />
        <CardBody>
          <Field label="Kind">
            <Select
              value={draft.kind}
              onChange={(e) => patchDraft({ kind: e.target.value as SiteKind })}
            >
              <option value="proxy">Proxy</option>
              <option value="redirect">Redirect</option>
            </Select>
          </Field>
          <div className="grid gap-4 md:grid-cols-2">
            <Field
              label="Hostname"
              hint={
                hostUrl ? (
                  <a
                    href={hostUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 underline-offset-2 hover:underline"
                  >
                    Open {hostUrl}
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
              <Field
                label="Target URL"
                hint="Absolute URL, e.g. https://new.example.com"
              >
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
                label="Preserve path & query"
                description="Append the request path and query string onto the target URL."
                checked={draft.redirectPreservePath}
                onChange={(redirectPreservePath) =>
                  patchDraft({ redirectPreservePath })
                }
              />
              <Field label="Status code">
                <Select
                  value={String(draft.redirectStatusCode)}
                  onChange={(e) =>
                    patchDraft({
                      redirectStatusCode: Number(e.target.value) as
                        301 | 302 | 307 | 308,
                    })
                  }
                >
                  <option value="301">301 Permanent</option>
                  <option value="302">302 Found</option>
                  <option value="307">307 Temporary</option>
                  <option value="308">308 Permanent</option>
                </Select>
              </Field>
            </div>
          ) : null}

          <SiteProxySwitches
            value={draft.flags}
            onChange={(flags) => patchDraft({ flags })}
            hideWebsockets={draft.kind === "redirect"}
          />
          {draft.flags.sslEnabled ? (
            <CertModeSelect
              hostname={draft.hostname}
              value={draft.certModeValue}
              onChange={(certModeValue) => patchDraft({ certModeValue })}
            />
          ) : null}
        </CardBody>
      </Card>

      {draft.kind === "proxy" ? (
        <Card>
          <CardHeader
            title="Advanced"
            description="Optional routing tweaks and upstream request headers."
          />
          <CardBody>
            <Field
              label="Redirect / to"
              hint="Leave empty to proxy /. Example: /admin for Pi-hole."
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
              label="Custom request headers"
              hint="Sent to the upstream. For forward auth: {http.auth.user.username} / .groups / .email / .name — injected from Pocket ID claims."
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
                  Add forwarded identity headers
                </Button>
              </div>
            </Field>
          </CardBody>
        </Card>
      ) : null}

      {draft.kind === "proxy" ? (
        <Card>
          <CardHeader
            title="Authentication"
            description="Protect this site with Pocket ID (app OIDC or Caddy forward auth)."
          />
          <CardBody>
            <Field label="Auth mode">
              <Select
                value={draft.authMode}
                onChange={(e) =>
                  patchDraft({ authMode: e.target.value as AuthMode })
                }
              >
                <option value="none">No auth (plain reverse proxy)</option>
                <option value="app_oidc">App has its own OIDC</option>
                <option value="forward_auth">
                  Forward auth via caddy-security + Pocket ID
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
              <Alert tone="neutral">
                Saving will create a Pocket ID OIDC client and wire
                caddy-security forward auth for this hostname.
              </Alert>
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
                      Bootstrap Pocket ID OIDC client for this app
                    </label>
                    {draft.bootstrapOidc ? (
                      <Field
                        label="Callback URLs"
                        hint="URL(s) your app expects. Wildcards are supported."
                      >
                        <StringListEditor
                          values={draft.oidcCallbacks}
                          onChange={(oidcCallbacks) =>
                            patchDraft({ oidcCallbacks })
                          }
                          placeholder={`https://${draft.hostname || "app.example.com"}/oauth/callback`}
                          addLabel="Add callback URL"
                        />
                      </Field>
                    ) : null}
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    OIDC client already linked. Update allowed groups below if
                    needed.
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
                <Field label="Protect mode">
                  <Select
                    value={draft.protectMode}
                    onChange={(e) =>
                      patchDraft({
                        protectMode: e.target.value as ProtectMode,
                      })
                    }
                  >
                    <option value="all">Protect all paths</option>
                    <option value="include">Protect only matching paths</option>
                    <option value="exclude">
                      Protect all except matching paths
                    </option>
                  </Select>
                </Field>
                {draft.protectMode !== "all" ? (
                  <Field
                    label="Path patterns"
                    hint="Wildcards are supported, e.g. /api/* or /assets/*"
                  >
                    <StringListEditor
                      values={draft.pathPatterns}
                      onChange={(pathPatterns) => patchDraft({ pathPatterns })}
                      placeholder={
                        draft.protectMode === "include"
                          ? "/admin/*"
                          : "/assets/*"
                      }
                      addLabel="Add path pattern"
                    />
                  </Field>
                ) : null}
              </div>
            ) : null}

            {draft.authMode === "app_oidc" ||
            draft.authMode === "forward_auth" ? (
              <Field
                label="Allowed user groups"
                hint="Restrict the Pocket ID OIDC client to these groups. Leave empty to allow any authenticated user."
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
          title="Danger zone"
          description="Permanently remove this site from Caddy. This cannot be undone."
          className="text-destructive"
        />
        <CardBody>
          <p className="mb-3 text-sm text-muted-foreground">
            Type the hostname below to confirm deletion.
          </p>
          <div className="mb-4 flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-lg border border-border/80 bg-muted/40 px-3 py-2 font-mono text-sm">
              {draft.hostname}
            </code>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label={hostnameCopied ? "Copied" : "Copy hostname"}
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
          <Field label="Confirm hostname">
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
            Delete site
          </Button>
        </CardBody>
      </Card>

      <FloatingDirtyBar
        dirty={dirty}
        busy={busy}
        error={error}
        label="You have unsaved changes"
        detail={draft.hostname || draft.name || undefined}
        saveLabel="Save"
        saveDisabled={!canSave}
        onSave={() => void save()}
        onDiscard={discard}
        onClearError={() => setError(null)}
      />
    </div>
  );
}
