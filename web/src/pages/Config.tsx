import { CopyBlock } from "@/components/CopyBlock";
import { MonacoJsonEditor } from "@/components/MonacoJsonEditor";
import { Alert, Button, Card, CardBody, CardHeader } from "@/components/ui";
import { api } from "@/lib/api";
import { toastError, toastSuccess } from "@/lib/toast";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

export function ConfigPage() {
  const { t } = useTranslation();
  const [config, setConfig] = useState("");
  const [snapshots, setSnapshots] = useState<
    Array<{ id: number; label: string; createdAt: string }>
  >([]);

  type Bootstrap = { config: unknown; clientExpires: string };
  type Snapshot = { id: number; createdAt: string; config: unknown };
  const [bootstrap, setBootstrap] = useState<Bootstrap | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [status, setStatus] = useState<"loading" | "live" | "offline">(
    "loading",
  );

  const [lastLive, setLastLive] = useState("");
  const generation = useRef(0);

  const load = useCallback(async (hasLive = false) => {
    const id = ++generation.current;
    setStatus("loading");
    api<{ adminBootstrap: Bootstrap | null }>("/api/settings")
      .then((data) => {
        if (id === generation.current) setBootstrap(data.adminBootstrap);
      })
      .catch(toastError);

    api<typeof snapshots>("/api/snapshots")
      .then((rows) => {
        if (id === generation.current) setSnapshots(rows);
      })
      .catch(toastError);

    try {
      const data = await api<unknown>("/api/caddy/config");
      if (id !== generation.current) return;

      const json = JSON.stringify(data, null, 2);
      setLastLive(json);
      setConfig(json);
      setStatus("live");
    } catch {
      if (id !== generation.current) return;

      setStatus("offline");

      if (!hasLive) {
        const data = await api<{ snapshot: Snapshot | null }>(
          "/api/snapshots/latest",
        );

        if (id === generation.current) setSnapshot(data.snapshot);
      }
    }
  }, []);

  useEffect(() => {
    load().catch(toastError);
  }, [load]);

  const offline = status === "offline";
  const fallback =
    lastLive ||
    JSON.stringify(snapshot?.config ?? bootstrap?.config ?? null, null, 2);

  const source = lastLive
    ? t("config.lastLive")
    : snapshot
      ? t("config.savedSnapshot", {
          id: snapshot.id,
          date: new Date(snapshot.createdAt).toLocaleString(),
        })
      : bootstrap
        ? t("config.adminOnly")
        : t("config.noBootstrap");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-[28px] leading-9 font-normal tracking-[-0.015em]">
          {t("config.title")}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("config.description")}
        </p>
      </div>

      <Card>
        <CardHeader
          title={t(offline ? "config.offlineJson" : "config.liveJson")}
          action={
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  load(Boolean(lastLive)).catch(toastError);
                }}
              >
                {t("common.reload")}
              </Button>
              <Button
                disabled={status !== "live"}
                size="sm"
                onClick={async () => {
                  try {
                    const parsed = JSON.parse(config);
                    await api("/api/caddy/config", {
                      method: "PUT",
                      json: { config: parsed },
                    });

                    toastSuccess(t("config.applied"));
                    await load(true);
                  } catch (e) {
                    toastError(e);
                  }
                }}
              >
                {t("common.apply")}
              </Button>
            </div>
          }
        />
        <CardBody>
          {offline && <Alert className="mb-3">{source}</Alert>}
          <MonacoJsonEditor
            key={status}
            readOnly={status !== "live"}
            value={
              offline
                ? lastLive || snapshot || bootstrap
                  ? fallback
                  : ""
                : config
            }
            onChange={setConfig}
            height={420}
          />
        </CardBody>
      </Card>

      <Card>
        <CardHeader title={t("config.showBootstrap")} />
        <CardBody>
          {bootstrap ? (
            <div className="space-y-3">
              <p>{t("config.bootstrapHint")}</p>
              <p>
                {t("config.clientExpiry", {
                  date: new Date(bootstrap.clientExpires).toLocaleString(),
                })}
              </p>
              {Date.parse(bootstrap.clientExpires) <= Date.now() && (
                <Alert>{t("config.clientExpired")}</Alert>
              )}
              <CopyBlock
                label="admin.json"
                value={JSON.stringify(bootstrap.config, null, 2)}
                maxLines={16}
              />
              <p>{t("config.reloadHint")}</p>
              <CopyBlock
                label="Caddy"
                value={
                  'config="$(curl -fsS http://localhost:2019/config/)" && test -n "$config" && printf %s "$config" | curl -fsS -H "Content-Type: application/json" -H "Cache-Control: must-revalidate" --data-binary @- http://localhost:2019/load'
                }
              />
            </div>
          ) : (
            <p>{t("config.noBootstrap")}</p>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title={t("config.snapshots")}
          description={t("config.snapshotsHint")}
        />
        <CardBody>
          {snapshots.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("config.emptySnapshots")}
            </p>
          ) : (
            <ul className="space-y-2">
              {snapshots.map((s) => (
                <li
                  key={s.id}
                  className="flex items-center justify-between gap-3 text-sm"
                >
                  <span>
                    #{s.id} {s.label}
                    <span className="text-muted-foreground">
                      {" "}
                      · {new Date(s.createdAt).toLocaleString()}
                    </span>
                  </span>
                  <Button
                    size="sm"
                    disabled={status !== "live"}
                    variant="outline"
                    onClick={async () => {
                      if (
                        !confirm(
                          t("config.rollbackConfirm", { label: `#${s.id}` }),
                        )
                      )
                        return;

                      try {
                        await api(`/api/snapshots/${s.id}/rollback`, {
                          method: "POST",
                          json: {},
                        });

                        toastSuccess(
                          t("config.rolledBack", { label: `#${s.id}` }),
                        );

                        await load(true);
                      } catch (e) {
                        toastError(e);
                      }
                    }}
                  >
                    {t("config.rollback")}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
