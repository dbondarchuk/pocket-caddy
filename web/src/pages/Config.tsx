import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  Textarea,
} from "@/components/ui";
import { api } from "@/lib/api";
import { useEffect, useState } from "react";

export function ConfigPage() {
  const [config, setConfig] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [snapshots, setSnapshots] = useState<
    Array<{ id: number; label: string; createdAt: string }>
  >([]);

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
        <h1 className="text-2xl font-semibold tracking-tight">Configuration</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Advanced JSON view. Unknown fields are preserved when editing via site
          tools; raw apply replaces the loaded document.
        </p>
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {message ? <Alert tone="success">{message}</Alert> : null}

      <Card>
        <CardHeader
          title="Live Caddy JSON"
          action={
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => load().catch((e: Error) => setError(e.message))}
              >
                Reload
              </Button>
              <Button
                size="sm"
                onClick={async () => {
                  try {
                    const parsed = JSON.parse(config);
                    await api("/api/caddy/config", {
                      method: "PUT",
                      json: { config: parsed },
                    });

                    setMessage("Configuration applied");
                    await load();
                  } catch (e) {
                    setError(e instanceof Error ? e.message : String(e));
                  }
                }}
              >
                Apply
              </Button>
            </div>
          }
        />
        <CardBody>
          <Textarea
            className="min-h-[420px] font-mono text-xs"
            value={config}
            onChange={(e) => setConfig(e.target.value)}
          />
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Snapshots"
          description="Automatic snapshots before mutating changes."
        />
        <CardBody>
          {snapshots.length === 0 ? (
            <p className="text-sm text-muted-foreground">No snapshots yet.</p>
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
                      if (!confirm(`Rollback to snapshot #${s.id}?`)) return;

                      await api(`/api/snapshots/${s.id}/rollback`, {
                        method: "POST",
                        json: {},
                      });

                      setMessage(`Rolled back to #${s.id}`);
                      await load();
                    }}
                  >
                    Rollback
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
