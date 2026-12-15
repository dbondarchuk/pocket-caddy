import { ConfirmDeleteDialog } from "@/components/ConfirmDeleteDialog";
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Input,
  PageHeader,
  Switch,
} from "@/components/ui";
import { api } from "@/lib/api";
import { toastError, toastSuccess } from "@/lib/toast";
import { Globe2, Plus, Search, Settings2, Trash2, Upload } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useNavigate } from "react-router-dom";

type SiteRow = {
  id: string | null;
  hosts: string[];
  handlers: string[];
  meta: {
    id: string;
    hostname: string;
    name?: string;
    iconUrl?: string;
    darkIconUrl?: string;
    kind?: "proxy" | "redirect";
    upstream?: string;
    redirectUrl?: string;
    authMode: string;
    protectMode: string;
    pathPatterns: string[];
    pocketIdClientId: string | null;
    sslEnabled?: boolean;
    enabled?: boolean;
    websockets?: boolean;
    forceSsl?: boolean;
    hsts?: boolean;
    needsOidcProvisioning?: boolean;
  } | null;
};

function authModeLabelKey(mode: string): string {
  switch (mode) {
    case "forward_auth":
      return "sites.badges.forwardAuth";
    case "app_oidc":
      return "sites.badges.ownOidc";
    case "none":
    default:
      return "sites.badges.noAuth";
  }
}

export function SitesPage() {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const [sites, setSites] = useState<SiteRow[]>([]);
  const [query, setQuery] = useState("");
  const [kindFilter, setKindFilter] = useState<"all" | "proxy" | "redirect">(
    "all",
  );

  const [togglingId, setTogglingId] = useState<string | null>(null);
  const toastedNav = useRef<string | null>(null);

  const [devMode, setDevMode] = useState(false);
  const [deletingAll, setDeletingAll] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{
    id: string;
    hostname: string;
  } | null>(null);

  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [offline, setOffline] = useState<boolean | null>(null);
  const readOnly = offline !== false;

  async function load() {
    const data = await api<{ sites: SiteRow[]; offline: boolean }>(
      "/api/sites?view=status",
    );

    setSites(data.sites);
    setOffline(data.offline);
  }

  useEffect(() => {
    const text = (location.state as { message?: string } | null)?.message;
    if (text && toastedNav.current !== text) {
      toastedNav.current = text;
      toastSuccess(text);
    }
  }, [location.state]);

  useEffect(() => {
    load().catch((e: Error) => toastError(e));
    api<{ status: string; dev?: boolean }>("/api/health")
      .then((h) => setDevMode(Boolean(h.dev)))
      .catch(() => setDevMode(import.meta.env.DEV));
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const forwardedHost = (s: SiteRow) =>
      (s.meta?.hostname || s.hosts[0] || "").toLowerCase();

    const list = sites.filter((s) => {
      const kind = s.meta?.kind === "redirect" ? "redirect" : "proxy";
      if (kindFilter !== "all" && s.meta && kind !== kindFilter) return false;
      if (kindFilter === "redirect" && !s.meta) return false;
      if (!q) return true;

      const hay = [
        ...s.hosts,
        s.meta?.name,
        s.meta?.hostname,
        s.meta?.upstream,
        s.meta?.redirectUrl,
        s.meta?.kind,
        s.meta?.authMode,
        s.id,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      return hay.includes(q);
    });

    return [...list].sort((a, b) =>
      forwardedHost(a).localeCompare(forwardedHost(b)),
    );
  }, [sites, query, kindFilter]);

  async function confirmDelete() {
    if (!deleteTarget) return;

    setDeleting(true);
    setDeleteError(null);
    try {
      await api(`/api/sites/${deleteTarget.id}`, { method: "DELETE" });
      toastSuccess(t("sites.deleted", { hostname: deleteTarget.hostname }));

      setDeleteTarget(null);
      await load();
    } catch (e) {
      setDeleteError(e instanceof Error ? e.message : String(e));
    } finally {
      setDeleting(false);
    }
  }

  async function toggleEnabled(site: SiteRow, enabled: boolean) {
    const manageId = site.meta?.id;
    if (!manageId) return;

    setTogglingId(manageId);
    // Optimistic update
    setSites((prev) =>
      prev.map((s) =>
        s.meta?.id === manageId && s.meta
          ? { ...s, meta: { ...s.meta, enabled } }
          : s,
      ),
    );

    try {
      await api(`/api/sites/${manageId}`, {
        method: "PATCH",
        json: { enabled },
      });

      toastSuccess(
        enabled
          ? t("sites.enabledMsg", { hostname: site.meta?.hostname ?? "" })
          : t("sites.disabledMsg", { hostname: site.meta?.hostname ?? "" }),
      );
    } catch (e) {
      toastError(e);
      await load().catch(() => undefined);
    } finally {
      setTogglingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("sites.title")}
        description={t(offline ? "sites.offline" : "sites.description")}
        action={
          <div className="flex flex-wrap gap-2">
            {devMode ? (
              <Button
                variant="destructive"
                loading={deletingAll}
                disabled={
                  readOnly || !sites.some((s) => s.meta?.id) || deletingAll
                }
                onClick={() => {
                  const count = sites.filter((s) => s.meta?.id).length;
                  if (!confirm(t("sites.deleteAllConfirm", { count }))) {
                    return;
                  }

                  void (async () => {
                    setDeletingAll(true);
                    try {
                      const result = await api<{ deleted: number }>(
                        "/api/sites",
                        { method: "DELETE", json: {} },
                      );

                      toastSuccess(`Deleted ${result.deleted} site(s)`);
                      await load();
                    } catch (e) {
                      toastError(e);
                    } finally {
                      setDeletingAll(false);
                    }
                  })();
                }}
              >
                <Trash2 className="size-4" />
                {t("sites.deleteAll")}
              </Button>
            ) : null}
            <Button disabled={readOnly} onClick={() => navigate("/sites/new")}>
              <Plus className="size-4" />
              {t("sites.create")}
            </Button>
          </div>
        }
      />

      <Card className="@container gap-2">
        <CardHeader
          className="flex-wrap @max-3xl:px-4 @max-3xl:pb-4 @max-xs:[&>div:first-child]:hidden"
          title={t("sites.current")}
          icon={<Globe2 className="size-4" />}
          action={
            <div className="flex flex-wrap items-center gap-2 @max-3xl:contents">
              <div className="flex rounded-lg border border-border/80 p-0.5 text-xs @max-3xl:order-2 @max-3xl:w-full @max-3xl:[&>button]:flex-1 @max-3xl:[&>button]:py-2">
                {(
                  [
                    ["all", "sites.filterAll"],
                    ["proxy", "sites.filterProxy"],
                    ["redirect", "sites.filterRedirects"],
                  ] as const
                ).map(([value, labelKey]) => (
                  <button
                    key={value}
                    type="button"
                    className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                      kindFilter === value
                        ? "bg-muted text-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                    onClick={() => setKindFilter(value)}
                  >
                    {t(labelKey)}
                  </button>
                ))}
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="text-muted-foreground"
                disabled={readOnly}
                onClick={() => navigate("/sites/import")}
              >
                <Upload className="size-3.5" />
                {t("sites.importNpm")}
              </Button>
              <div className="relative w-full @3xl:w-56 @max-3xl:order-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t("sites.searchPlaceholder")}
                  className="h-9 pl-9"
                  aria-label={t("sites.searchAria")}
                />
              </div>
            </div>
          }
        />
        <CardBody className="@max-3xl:px-4">
          {sites.length === 0 ? (
            <div className="space-y-3 py-6 text-center">
              <p className="text-sm text-muted-foreground">
                {offline === null
                  ? t("dashboard.loading")
                  : offline
                    ? t("sites.noSaved")
                    : t("sites.empty")}
              </p>
              {!readOnly && (
                <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
                  <Link
                    to="/sites/new"
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground underline-offset-4 hover:underline"
                  >
                    <Plus className="size-3.5" />
                    {t("sites.createFirst")}
                  </Link>
                  <Link
                    to="/sites/import"
                    className="inline-flex items-center gap-1.5 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                  >
                    <Upload className="size-3.5" />
                    {t("sites.importFromNpm")}
                  </Link>
                </div>
              )}
            </div>
          ) : filtered.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              {t("sites.noMatch")}
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {filtered.map((s, i) => {
                const host = s.meta?.hostname || s.hosts[0] || null;

                const hostLabel =
                  s.hosts.join(", ") || host || s.id || t("sites.route");

                const displayName = s.meta?.name?.trim() || null;
                // No custom name → show hostname as the title
                const title = displayName || host || hostLabel;
                // Managed meta id, or raw Caddy @id for unmanaged routes
                const manageId = s.meta?.id || s.id || null;
                const isManaged = Boolean(s.meta);
                const enabled = s.meta?.enabled !== false;
                const isRedirect = s.meta?.kind === "redirect";
                const target = isRedirect
                  ? s.meta?.redirectUrl?.trim() || ""
                  : s.meta?.upstream?.trim() || "";

                const routeLine = [hostLabel, target ? `→ ${target}` : ""]
                  .filter(Boolean)
                  .join(" ");

                return (
                  <li
                    key={manageId || i}
                    className="flex flex-wrap items-center justify-between gap-3 py-3 @max-2xl:flex-col @max-2xl:items-stretch @max-2xl:py-5"
                  >
                    <div className="flex min-w-0 items-center gap-3 @max-2xl:grid @max-2xl:grid-cols-[auto_1fr_auto] @max-2xl:gap-2">
                      {isManaged && manageId ? (
                        <Switch
                          className="@max-2xl:col-start-3 @max-2xl:row-start-1"
                          checked={enabled}
                          disabled={readOnly || togglingId === manageId}
                          aria-label={
                            enabled
                              ? t("sites.disableAria")
                              : t("sites.enableAria")
                          }
                          onChange={(next) => void toggleEnabled(s, next)}
                        />
                      ) : null}
                      {(() => {
                        const iconSrc =
                          s.meta?.iconUrl || s.meta?.darkIconUrl || "";

                        const monogram = (title || "?")
                          .trim()
                          .charAt(0)
                          .toUpperCase();

                        return iconSrc ? (
                          <div className="size-9 shrink-0 overflow-hidden rounded-lg border border-border/70 bg-white">
                            <img
                              src={iconSrc}
                              alt=""
                              className="size-full object-contain p-1"
                            />
                          </div>
                        ) : (
                          <div
                            className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-muted/50 text-sm font-semibold text-muted-foreground"
                            aria-hidden
                          >
                            {monogram || "?"}
                          </div>
                        );
                      })()}
                      <div className="min-w-0 @max-2xl:contents">
                        {host ? (
                          <a
                            href={`${s.meta?.sslEnabled === false ? "http" : "https"}://${host}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-medium text-foreground underline-offset-4 hover:underline wrap-anywhere"
                            title={t("common.openUrl", {
                              url: `${s.meta?.sslEnabled === false ? "http" : "https"}://${host}`,
                            })}
                          >
                            {title}
                          </a>
                        ) : (
                          <div className="font-medium wrap-anywhere">
                            {title}
                          </div>
                        )}
                        {routeLine ? (
                          <div className="mt-0.5 text-xs text-muted-foreground @2xl:truncate @max-2xl:col-span-full @max-2xl:wrap-anywhere @max-2xl:text-sm">
                            {routeLine}
                          </div>
                        ) : null}
                        <div className="mt-1 flex flex-wrap gap-2 text-xs @max-2xl:col-span-full @max-2xl:gap-1.5">
                          {manageId ? (
                            <Badge tone={enabled ? "success" : "danger"}>
                              {enabled
                                ? t("sites.badges.enabled")
                                : t("sites.badges.disabled")}
                            </Badge>
                          ) : null}
                          {s.meta ? (
                            <Badge tone="neutral">
                              {isRedirect
                                ? t("sites.badges.redirect")
                                : t("sites.badges.proxy")}
                            </Badge>
                          ) : null}
                          {s.meta ? (
                            <Badge
                              tone={
                                s.meta.sslEnabled === false
                                  ? "warning"
                                  : "success"
                              }
                            >
                              {s.meta.sslEnabled === false
                                ? t("sites.badges.http")
                                : t("sites.badges.ssl")}
                            </Badge>
                          ) : null}
                          {s.meta?.forceSsl ? (
                            <Badge>{t("sites.badges.forceSsl")}</Badge>
                          ) : null}
                          {s.meta?.hsts ? (
                            <Badge>{t("sites.badges.hsts")}</Badge>
                          ) : null}
                          {!isRedirect && s.meta?.websockets === false ? (
                            <Badge tone="warning">
                              {t("sites.badges.noWs")}
                            </Badge>
                          ) : !isRedirect && s.meta ? (
                            <Badge>{t("sites.badges.websockets")}</Badge>
                          ) : null}
                          {s.meta && !isRedirect ? (
                            <Badge
                              tone={
                                s.meta.needsOidcProvisioning
                                  ? "warning"
                                  : s.meta.authMode === "none" ||
                                      !s.meta.authMode
                                    ? "neutral"
                                    : "success"
                              }
                            >
                              {t(authModeLabelKey(s.meta.authMode))}
                            </Badge>
                          ) : !s.meta ? (
                            <Badge>{t("sites.badges.unmanaged")}</Badge>
                          ) : null}
                          {s.meta?.needsOidcProvisioning ? (
                            <Badge tone="danger">
                              {t("sites.badges.missingOidc")}
                            </Badge>
                          ) : null}
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2 @max-2xl:empty:hidden @max-2xl:[&>button]:h-10 @max-2xl:[&>button]:flex-1">
                      {isManaged && manageId ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => navigate(`/sites/${manageId}`)}
                        >
                          <Settings2 className="size-3.5" />
                          {t("sites.manage")}
                        </Button>
                      ) : null}
                      {manageId ? (
                        <Button
                          disabled={readOnly}
                          variant="destructive"
                          size="sm"
                          onClick={() => {
                            setDeleteError(null);
                            setDeleteTarget({
                              id: manageId,
                              hostname:
                                s.meta?.hostname || s.hosts[0] || manageId,
                            });
                          }}
                        >
                          {t("sites.delete")}
                        </Button>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardBody>
      </Card>

      <ConfirmDeleteDialog
        open={Boolean(deleteTarget)}
        title={t("sites.deleteTitle")}
        description={
          deleteTarget
            ? t("sites.deleteDescription", { hostname: deleteTarget.hostname })
            : ""
        }
        confirmValue={deleteTarget?.hostname ?? ""}
        confirmLabel={t("sites.confirmHostname")}
        busy={deleting}
        error={deleteError}
        onCancel={() => {
          if (deleting) return;

          setDeleteTarget(null);
          setDeleteError(null);
        }}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
