import { Alert, Badge, Card, CardBody, CardHeader } from "@/components/ui";
import { api } from "@/lib/api";
import { useEffect, useState } from "react";

type CertsResponse = {
  note: string;
  automation: { policies: unknown[] };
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
  const [data, setData] = useState<CertsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<CertsResponse>("/api/certs")
      .then(setData)
      .catch((e: Error) => setError(e.message));
  }, []);

  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!data) return <p className="text-muted-foreground">Loading…</p>;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Certificates</h1>
        <p className="mt-1 text-sm text-muted-foreground">{data.note}</p>
      </div>

      <Card>
        <CardHeader
          title="TLS automation policies"
          description={`${data.automation.policies.length} policies in Caddy config`}
        />
        <CardBody>
          <pre className="overflow-auto rounded-md bg-muted/50 p-3 text-xs">
            {JSON.stringify(data.automation.policies, null, 2)}
          </pre>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Served certificates"
          description="From TLS handshakes to configured hostnames."
        />
        <CardBody>
          {data.served.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No hostnames to inspect.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {data.served.map((c) => (
                <li key={c.hostname} className="py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{c.hostname}</span>
                    {c.error ? (
                      <Badge tone="danger">error</Badge>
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
                      Expires {c.validTo} · Issuer {c.issuer}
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
