import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  PageHeader,
  SwitchRow,
} from "@/components/ui";
import { api } from "@/lib/api";
import { ArrowLeft, FileUp, Upload } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";

type PreviewSite = {
  hostname: string;
  kind?: "proxy" | "redirect";
  upstream?: string;
  redirectUrl?: string;
  redirectPreservePath?: boolean;
  redirectStatusCode?: number;
  sslEnabled?: boolean;
  enabled?: boolean;
  websockets?: boolean;
  forceSsl?: boolean;
  hsts?: boolean;
  npmProxyHostId?: number;
  npmRedirectionHostId?: number;
  authentikForwardAuth?: boolean;
  alreadyExists?: boolean;
};

type PreviewResponse = {
  dryRun: true;
  summary: {
    proxyHosts: number;
    sites: number;
    skippedDeleted: number;
    redirections: number;
    streams: number;
    deadHosts: number;
    authentikForwardAuth: number;
  };
  warnings: Array<{ kind: string; message: string; npmId?: number }>;
  sites: PreviewSite[];
};

type ImportResponse = {
  dryRun: false;
  summary: PreviewResponse["summary"];
  warnings: PreviewResponse["warnings"];
  imported: Array<{
    siteId: string;
    hostname: string;
    upstream: string;
    authMode?: string;
    needsOidcProvisioning?: boolean;
    oidcMatched?: boolean;
    oidcCreated?: boolean;
  }>;
  skipped: Array<{ hostname: string; reason: string }>;
  needsOidcProvisioning: number;
};

async function fileToBase64(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const chunk = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }

  return btoa(binary);
}

export function SitesImportPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [file, setFile] = useState<File | null>(null);
  const [skipExisting, setSkipExisting] = useState(true);
  const [mapAuthentik, setMapAuthentik] = useState(true);
  const [autoProvisionOidc, setAutoProvisionOidc] = useState(false);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResponse | null>(null);
  const [dragOver, setDragOver] = useState(false);

  function acceptFile(next: File | null | undefined) {
    if (!next) return;

    setFile(next);
    setPreview(null);
    setResult(null);
    setDragOver(false);
    void runPreview(next);
  }

  const selectable = useMemo(() => {
    if (!preview) return [];

    return preview.sites.filter((s) => !(skipExisting && s.alreadyExists));
  }, [preview, skipExisting]);

  async function runPreview(nextFile: File) {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const sqliteBase64 = await fileToBase64(nextFile);
      const data = await api<PreviewResponse>("/api/sites/import/npm", {
        method: "POST",
        json: { sqliteBase64, dryRun: true, skipExisting: true },
      });

      setPreview(data);
      setSelected(
        new Set(
          data.sites.filter((s) => !s.alreadyExists).map((s) => s.hostname),
        ),
      );
    } catch (e) {
      setPreview(null);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function runImport() {
    if (!file || !preview) return;

    setBusy(true);
    setError(null);
    try {
      const sqliteBase64 = await fileToBase64(file);
      const data = await api<ImportResponse>("/api/sites/import/npm", {
        method: "POST",
        json: {
          sqliteBase64,
          dryRun: false,
          skipExisting,
          mapAuthentikToForwardAuth: mapAuthentik,
          autoProvisionForwardAuthOidc: mapAuthentik && autoProvisionOidc,
          hostnames: [...selected],
        },
      });

      setResult(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("sitesImport.title")}
        description={t("sitesImport.description")}
        action={
          <Button variant="outline" onClick={() => navigate("/sites")}>
            <ArrowLeft className="size-4" />
            {t("common.backToSites")}
          </Button>
        }
      />

      {error ? <Alert tone="danger">{error}</Alert> : null}

      {result ? (
        <Card>
          <CardHeader
            title={t("sitesImport.complete")}
            action={
              <Badge tone="success">
                {t("sitesImport.importedCount", {
                  count: result.imported.length,
                })}
              </Badge>
            }
          />
          <CardBody className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Skipped {result.skipped.length} · warnings{" "}
              {result.warnings.length}
            </p>
            {result.needsOidcProvisioning > 0 ? (
              <Alert tone="neutral">
                {result.needsOidcProvisioning} site(s) are marked forward auth
                but still need Pocket ID OIDC provisioning — open each site’s
                Manage page (or re-import with auto-provision).
              </Alert>
            ) : null}
            {result.imported.length ? (
              <ul className="max-h-48 overflow-auto text-sm">
                {result.imported.map((s) => (
                  <li key={s.siteId}>
                    {s.hostname}
                    {s.upstream ? ` → ${s.upstream}` : ""}
                    {s.authMode === "forward_auth" ? " · forward_auth" : ""}
                    {s.needsOidcProvisioning ? " · needs OIDC" : ""}
                    {s.oidcMatched ? " · matched OIDC" : ""}
                    {s.oidcCreated ? " · created OIDC" : ""}
                  </li>
                ))}
              </ul>
            ) : null}
            {result.skipped.length ? (
              <details className="text-sm">
                <summary className="cursor-pointer text-muted-foreground">
                  Skipped ({result.skipped.length})
                </summary>
                <ul className="mt-2 space-y-1">
                  {result.skipped.map((s) => (
                    <li key={`${s.hostname}-${s.reason}`}>
                      {s.hostname}: {s.reason}
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
            <div className="flex gap-2 pt-2">
              <Button onClick={() => navigate("/sites")}>
                {t("sitesImport.viewSites")}
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  setResult(null);
                  setPreview(null);
                  setFile(null);
                }}
              >
                {t("sitesImport.importAnother")}
              </Button>
            </div>
          </CardBody>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader title={t("sitesImport.databaseFile")} />
            <CardBody className="space-y-4">
              <label
                className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-10 text-center transition-colors ${
                  dragOver
                    ? "border-primary bg-primary/10"
                    : "border-border/80 bg-muted/20 hover:bg-muted/30"
                }`}
                onDragEnter={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setDragOver(true);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  e.dataTransfer.dropEffect = "copy";
                  setDragOver(true);
                }}
                onDragLeave={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (e.currentTarget.contains(e.relatedTarget as Node)) return;

                  setDragOver(false);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setDragOver(false);
                  const next = e.dataTransfer.files?.[0] ?? null;

                  acceptFile(next);
                }}
              >
                <FileUp className="size-6 text-muted-foreground" />
                <span className="text-sm font-medium">
                  {file ? file.name : t("sitesImport.drop")}
                </span>
                <span className="text-xs text-muted-foreground">
                  {t("sitesImport.pathHint")}
                </span>
                <input
                  type="file"
                  accept=".sqlite,.db,application/x-sqlite3,application/octet-stream"
                  className="sr-only"
                  onChange={(e) => {
                    acceptFile(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </label>
              <SwitchRow
                label={t("sitesImport.skipExisting")}
                description={t("sitesImport.skipExistingHint")}
                checked={skipExisting}
                onChange={setSkipExisting}
              />
              {preview?.summary.authentikForwardAuth ? (
                <>
                  <SwitchRow
                    label={t("sitesImport.mapAuthentik", {
                      count: preview.summary.authentikForwardAuth,
                    })}
                    description={t("sitesImport.mapAuthentikHint")}
                    checked={mapAuthentik}
                    onChange={(next) => {
                      setMapAuthentik(next);
                      if (!next) setAutoProvisionOidc(false);
                    }}
                  />
                  <SwitchRow
                    label={t("sitesImport.autoOidc")}
                    description={t("sitesImport.autoOidcHint")}
                    checked={autoProvisionOidc}
                    disabled={!mapAuthentik}
                    onChange={setAutoProvisionOidc}
                  />
                </>
              ) : null}
            </CardBody>
          </Card>

          {preview ? (
            <Card>
              <CardHeader
                title={t("sitesImport.preview")}
                description={t("sitesImport.previewSummary", {
                  proxy: preview.summary.proxyHosts,
                  redirect: preview.summary.redirections,
                  sites: preview.summary.sites,
                })}
                action={
                  <Button
                    loading={busy}
                    disabled={!selected.size}
                    onClick={() => void runImport()}
                  >
                    <Upload className="size-4" />
                    Import {selected.size}
                  </Button>
                }
              />
              <CardBody className="space-y-4">
                {preview.warnings.length ? (
                  <Alert tone="neutral">
                    <ul className="list-disc space-y-1 pl-4 text-sm">
                      {preview.warnings.map((w, i) => (
                        <li key={`${w.kind}-${i}`}>{w.message}</li>
                      ))}
                    </ul>
                  </Alert>
                ) : null}

                <div className="flex flex-wrap gap-2 text-sm">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setSelected(new Set(selectable.map((s) => s.hostname)))
                    }
                  >
                    {t("sitesImport.selectImportable")}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setSelected(new Set())}
                  >
                    {t("sitesImport.clear")}
                  </Button>
                  <span className="self-center text-muted-foreground">
                    {selected.size} selected · {selectable.length} importable ·{" "}
                    {preview.sites.filter((s) => s.alreadyExists).length}{" "}
                    already exist
                  </span>
                </div>

                <div className="max-h-[28rem] overflow-auto rounded-xl border border-border/70">
                  <table className="w-full text-left text-sm">
                    <thead className="sticky top-0 bg-background text-xs text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 font-medium">
                          {t("sitesImport.colImport")}
                        </th>
                        <th className="px-3 py-2 font-medium">
                          {t("sitesImport.colHost")}
                        </th>
                        <th className="px-3 py-2 font-medium">
                          {t("sitesImport.colTarget")}
                        </th>
                        <th className="px-3 py-2 font-medium">
                          {t("sitesImport.colFlags")}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {preview.sites.map((s) => {
                        const blocked = Boolean(
                          skipExisting && s.alreadyExists,
                        );

                        const isRedirect = s.kind === "redirect";
                        const target = isRedirect
                          ? s.redirectUrl || ""
                          : s.upstream || "";

                        const rowKey = `${s.npmProxyHostId ?? s.npmRedirectionHostId}-${s.hostname}`;

                        const checked = selected.has(s.hostname);
                        return (
                          <tr
                            key={rowKey}
                            className={blocked ? "opacity-50" : undefined}
                          >
                            <td className="px-3 py-2">
                              <input
                                type="checkbox"
                                disabled={blocked || busy}
                                checked={checked && !blocked}
                                onChange={(e) => {
                                  setSelected((prev) => {
                                    const next = new Set(prev);
                                    if (e.target.checked) next.add(s.hostname);
                                    else next.delete(s.hostname);

                                    return next;
                                  });
                                }}
                              />
                            </td>
                            <td className="px-3 py-2 font-medium">
                              {s.hostname}
                              {s.alreadyExists ? (
                                <span className="ml-2 text-xs text-muted-foreground">
                                  exists
                                </span>
                              ) : null}
                            </td>
                            <td className="px-3 py-2 text-muted-foreground">
                              {target}
                            </td>
                            <td className="px-3 py-2">
                              <div className="flex flex-wrap gap-1">
                                {isRedirect ? (
                                  <Badge tone="neutral">
                                    {t("sites.badges.redirect")}
                                  </Badge>
                                ) : (
                                  <Badge tone="neutral">
                                    {t("sites.badges.proxy")}
                                  </Badge>
                                )}
                                {isRedirect && s.redirectStatusCode ? (
                                  <Badge tone="neutral">
                                    {s.redirectStatusCode}
                                  </Badge>
                                ) : null}
                                {isRedirect &&
                                s.redirectPreservePath === false ? (
                                  <Badge tone="warning">
                                    {t("sitesImport.noPath")}
                                  </Badge>
                                ) : null}
                                {s.enabled === false ? (
                                  <Badge tone="warning">
                                    {t("sites.badges.disabled")}
                                  </Badge>
                                ) : null}
                                {s.sslEnabled ? (
                                  <Badge tone="success">
                                    {t("sites.badges.ssl")}
                                  </Badge>
                                ) : (
                                  <Badge tone="neutral">
                                    {t("sites.badges.http")}
                                  </Badge>
                                )}
                                {s.forceSsl ? (
                                  <Badge tone="neutral">
                                    {t("sites.badges.forceSsl")}
                                  </Badge>
                                ) : null}
                                {s.hsts ? (
                                  <Badge tone="neutral">
                                    {t("sites.badges.hsts")}
                                  </Badge>
                                ) : null}
                                {!isRedirect && s.websockets === false ? (
                                  <Badge tone="warning">
                                    {t("sites.badges.noWs")}
                                  </Badge>
                                ) : null}
                                {s.authentikForwardAuth ? (
                                  <Badge tone="warning">
                                    {mapAuthentik
                                      ? t("sitesImport.authentikMapped")
                                      : t("sitesImport.authentik")}
                                  </Badge>
                                ) : null}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </CardBody>
            </Card>
          ) : null}
        </>
      )}

      <p className="text-xs text-muted-foreground">
        {t("sitesImport.limitations")}{" "}
        <Link to="/sites" className="underline-offset-2 hover:underline">
          {t("common.backToSites")}
        </Link>
      </p>
    </div>
  );
}
