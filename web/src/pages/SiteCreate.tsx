import {
  CertModeSelect,
  defaultCertModeValue,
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
import { Link, useNavigate } from "react-router-dom";

export function SiteCreatePage() {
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
      setError(message || "Failed to create site");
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
        title="Create site"
        description="Add a reverse-proxy or host-level redirect on Caddy."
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

      {createdSecret ? (
        <Alert tone="success">
          <p className="font-medium">
            Site created — copy the OIDC client secret now.
          </p>
          <code className="mt-2 block break-all text-xs">{createdSecret}</code>
          <Button
            className="mt-3"
            size="sm"
            onClick={() => navigate("/sites", { replace: true })}
          >
            Done — go to sites
          </Button>
        </Alert>
      ) : null}

      <Card>
        <CardHeader
          title="Name"
          description="Display name and icon. Synced to the Pocket ID OIDC client when auth is enabled."
        />
        <CardBody>
          {error ? (
            <div ref={errorRef} className="mb-4">
              <Alert tone="danger">
                <p className="font-medium">Couldn’t create site</p>
                <p className="mt-1 whitespace-pre-wrap break-words text-sm">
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
          <Field label="Name">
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
        <CardHeader title="Site details" />
        <CardBody>
          <Field label="Kind">
            <Select
              value={kind}
              onChange={(e) => setKind(e.target.value as "proxy" | "redirect")}
            >
              <option value="proxy">Proxy</option>
              <option value="redirect">Redirect</option>
            </Select>
          </Field>

          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Hostname">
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
              <Field
                label="Target URL"
                hint="Absolute URL, e.g. https://new.example.com"
              >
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
                label="Preserve path & query"
                description="Append the request path and query string onto the target URL."
                checked={redirectPreservePath}
                onChange={setRedirectPreservePath}
              />
              <Field label="Status code">
                <Select
                  value={String(redirectStatusCode)}
                  onChange={(e) =>
                    setRedirectStatusCode(
                      Number(e.target.value) as 301 | 302 | 307 | 308,
                    )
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
            value={flags}
            onChange={setFlags}
            hideWebsockets={kind === "redirect"}
          />
          {flags.sslEnabled ? (
            <CertModeSelect
              hostname={hostname}
              value={certModeValue}
              onChange={setCertModeValue}
            />
          ) : null}

          {kind === "proxy" ? (
            <>
              <details className="mb-4 rounded-xl border border-border/80 bg-muted/20 px-4 py-3">
                <summary className="cursor-pointer text-sm font-medium">
                  Advanced
                </summary>
                <div className="mt-3 space-y-1">
                  <Field
                    label="Redirect / to"
                    hint="Leave empty to proxy /. Example: /admin for Pi-hole."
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
                    label="Custom request headers"
                    hint="Sent to the upstream. For forward auth: {http.auth.user.username} / .groups / .email / .name."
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
                        Add forwarded identity headers
                      </Button>
                    </div>
                  </Field>
                </div>
              </details>

              <Field label="Auth mode">
                <Select
                  value={authMode}
                  onChange={(e) =>
                    setAuthMode(e.target.value as typeof authMode)
                  }
                >
                  <option value="none">No auth (plain reverse proxy)</option>
                  <option value="app_oidc">App has its own OIDC</option>
                  <option value="forward_auth">
                    Forward auth via caddy-security + Pocket ID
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
                    Bootstrap Pocket ID OIDC client for this app
                  </label>
                  {bootstrapOidc ? (
                    <Field
                      label="Callback URLs"
                      hint="URL(s) provided by your client. Wildcards are supported."
                    >
                      <StringListEditor
                        values={oidcCallbacks}
                        onChange={setOidcCallbacks}
                        placeholder={`https://${hostname || "app.example.com"}/oauth/callback`}
                        addLabel="Add callback URL"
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
                  <Field label="Protect mode">
                    <Select
                      value={protectMode}
                      onChange={(e) =>
                        setProtectMode(e.target.value as typeof protectMode)
                      }
                    >
                      <option value="all">Protect all paths</option>
                      <option value="include">
                        Protect only matching paths
                      </option>
                      <option value="exclude">
                        Protect all except matching paths
                      </option>
                    </Select>
                  </Field>
                  {protectMode !== "all" ? (
                    <Field
                      label="Path patterns"
                      hint="Wildcards are supported, e.g. /api/* or /assets/*"
                    >
                      <StringListEditor
                        values={pathPatterns}
                        onChange={setPathPatterns}
                        placeholder={
                          protectMode === "include" ? "/admin/*" : "/assets/*"
                        }
                        addLabel="Add path pattern"
                      />
                    </Field>
                  ) : null}
                </div>
              ) : null}

              {authMode === "app_oidc" || authMode === "forward_auth" ? (
                <Field
                  label="Allowed user groups"
                  hint="Restrict the Pocket ID OIDC client to these groups. Leave empty to allow any authenticated user."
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
              Create site
            </Button>
            <Button variant="ghost" onClick={() => navigate("/sites")}>
              Cancel
            </Button>
          </div>
          {error ? (
            <p className="mt-3 text-sm text-destructive">
              Create failed — see the error above.
            </p>
          ) : null}
        </CardBody>
      </Card>
    </div>
  );
}
