import { MonacoJsonEditor } from "@/components/MonacoJsonEditor";
import { Alert, Button, Card, CardBody, CardHeader } from "@/components/ui";
import { api } from "@/lib/api";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

export function ConfigPage() {
  const { t } = useTranslation();
  const [config, setConfig] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [snapshots, setSnapshots] = useState<
    Array<{ id: number; label: string; createdAt: string }>
  >([]);

  function clearFeedback() {
    setError(null);
    setMessage(null);
  }

  async function load() {
    const data = await api<unknown>("/api/caddy/config");
    setConfig(JSON.stringify(data, null, 2));
    setSnapshots(await api("/api/snapshots"));
  }

  useEffect(() => {
    load().catch((e: Error) => setError(e.message));
  }, []);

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
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {message ? <Alert tone="success">{message}</Alert> : null}

      <Card>
        <CardHeader
          title={t("config.liveJson")}
          action={
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  clearFeedback();
                  load().catch((e: Error) => setError(e.message));
                }}
              >
                {t("common.reload")}
              </Button>
              <Button
                size="sm"
                onClick={async () => {
                  clearFeedback();
                  try {
                    const parsed = JSON.parse(config);
                    await api("/api/caddy/config", {
                      method: "PUT",
                      json: { config: parsed },
                    });

                    setMessage(t("config.applied"));
                    await load();
                  } catch (e) {
                    setError(e instanceof Error ? e.message : String(e));
                  }
                }}
              >
                {t("common.apply")}
              </Button>
            </div>
          }
        />
        <CardBody>
          <MonacoJsonEditor value={config} onChange={setConfig} height={420} />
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
                    variant="outline"
                    onClick={async () => {
                      if (
                        !confirm(
                          t("config.rollbackConfirm", { label: `#${s.id}` }),
                        )
                      )
                        return;

                      clearFeedback();
                      try {
                        await api(`/api/snapshots/${s.id}/rollback`, {
                          method: "POST",
                          json: {},
                        });

                        setMessage(
                          t("config.rolledBack", { label: `#${s.id}` }),
                        );

                        await load();
                      } catch (e) {
                        setError(e instanceof Error ? e.message : String(e));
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
