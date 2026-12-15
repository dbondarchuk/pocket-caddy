import { Badge, Card, CardBody, CardHeader } from "@/components/ui";
import { api } from "@/lib/api";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

type CertsResponse = {
  note: string;
  offline: boolean;
  snapshotAt: string | null;
  automation: { policies: unknown[] } | null;
  served: Array<{
    hostname: string;
    subject: string;
    issuer: string;
    validTo: string;
    daysRemaining: number;
    san: string[];
    error?: string;
  }>;
};

export function CertsPage() {
  const { t } = useTranslation();
  const [data, setData] = useState<CertsResponse | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    api<CertsResponse>("/api/certs")
      .then(setData)
      .catch(() => setFailed(true));
  }, []);

  if (!data && failed) {
    return (
      <div>
        <h1 className="font-display text-[28px] leading-9 font-normal tracking-[-0.015em]">
          {t("certs.title")}
        </h1>
        <p className="text-muted-foreground">{t("certs.failed")}</p>
      </div>
    );
  }

  if (!data)
    return <p className="text-muted-foreground">{t("certs.loading")}</p>;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-[28px] leading-9 font-normal tracking-[-0.015em]">
          {t("certs.title")}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {data.offline ? t("certs.offline") : data.note}
        </p>
      </div>

      <Card>
        <CardHeader
          title={t("certs.automation")}
          description={
            data.snapshotAt
              ? t("certs.snapshot", {
                  date: new Date(data.snapshotAt).toLocaleString(),
                })
              : data.automation
                ? t("certs.policies", {
                    count: data.automation.policies.length,
                  })
                : undefined
          }
        />
        <CardBody>
          {data.automation ? (
            <pre className="overflow-auto rounded-md bg-muted/50 p-3 text-xs">
              {JSON.stringify(data.automation.policies, null, 2)}
            </pre>
          ) : (
            <p className="text-sm text-muted-foreground">
              {t("certs.noPolicies")}
            </p>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title={t("certs.served")}
          description={t("certs.servedHint")}
        />
        <CardBody>
          {data.served.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("certs.empty")}</p>
          ) : (
            <ul className="divide-y divide-border">
              {data.served.map((c) => (
                <li key={c.hostname} className="py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{c.hostname}</span>
                    {c.error ? (
                      <Badge tone="danger">{t("certs.error")}</Badge>
                    ) : (
                      <Badge
                        tone={
                          c.daysRemaining < 14
                            ? "warning"
                            : c.daysRemaining < 0
                              ? "danger"
                              : "success"
                        }
                      >
                        {c.daysRemaining}d
                      </Badge>
                    )}
                  </div>
                  {c.error ? (
                    <p className="mt-1 text-sm text-destructive">{c.error}</p>
                  ) : (
                    <p className="mt-1 text-sm text-muted-foreground">
                      {t("certs.expires", {
                        date: c.validTo,
                        issuer: c.issuer,
                      })}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
