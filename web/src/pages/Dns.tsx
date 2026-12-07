import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  PageHeader,
} from "@/components/ui";
import { api } from "@/lib/api";
import { notifyPendingChanged } from "@/state/pending";
import { useEffect, useState } from "react";

type Provider = {
  id: string;
  name: string;
  module: string;
  xcaddyPackage: string;
  status: "available" | "missing" | "unknown";
  configured: boolean;
  hasSecrets: boolean;
  values: Record<string, string>;
  secretFieldsSet: string[];
  appliedToCaddy: boolean;
  fields: Array<{
    key: string;
    label: string;
    secret?: boolean;
    required?: boolean;
    placeholder?: string;
  }>;
};

export function DnsPage() {
  const [providers, setProviders] = useState<Provider[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Record<string, string>>>(
    {},
  );

  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function load() {
    const list = await api<Provider[]>("/api/dns/providers");
    setProviders(list);
    setDrafts(
      Object.fromEntries(
        list.map((p) => [
          p.id,
          Object.fromEntries(
            p.fields.map((f) => [
              f.key,
              f.secret ? "" : (p.values[f.key] ?? ""),
            ]),
          ),
        ]),
      ),
    );
  }

  useEffect(() => {
    load().catch((e: Error) => setError(e.message));
    const onPending = () => {
      load().catch(() => undefined);
    };

    window.addEventListener("pocket-caddy:pending-changed", onPending);
    return () =>
      window.removeEventListener("pocket-caddy:pending-changed", onPending);
  }, []);

  if (error && !providers.length) return <Alert tone="danger">{error}</Alert>;

  return (
    <div className="space-y-6">
      <PageHeader
        title="DNS providers"
        description="Saving stores credentials and immediately applies the provider to Caddy for ACME DNS-01."
      />

      {error ? <Alert tone="danger">{error}</Alert> : null}
      {message ? <Alert tone="success">{message}</Alert> : null}

      <div className="grid gap-4 lg:grid-cols-2">
        {providers.map((p) => (
          <Card key={p.id}>
            <CardHeader
              title={p.name}
              description={p.module}
              action={
                <div className="flex flex-wrap items-center gap-2">
                  {p.appliedToCaddy ? (
                    <Badge tone="success">applied</Badge>
                  ) : null}
                  {p.configured ? <Badge>saved</Badge> : null}
                  <Badge
                    tone={
                      p.status === "available"
                        ? "success"
                        : p.status === "missing"
                          ? "danger"
                          : "warning"
                    }
                  >
                    {p.status}
                  </Badge>
                </div>
              }
            />
            <CardBody className="space-y-3">
              <p className="break-all text-xs text-muted-foreground">
                xcaddy: <code>{p.xcaddyPackage}</code>
              </p>

              {p.fields.map((f) => (
                <Field
                  key={f.key}
                  label={f.label}
                  hint={
                    f.secret && p.secretFieldsSet.includes(f.key)
                      ? "Leave blank to keep the saved secret"
                      : undefined
                  }
                >
                  <Input
                    type={f.secret ? "password" : "text"}
                    autoComplete="off"
                    placeholder={f.placeholder}
                    value={drafts[p.id]?.[f.key] ?? ""}
                    onChange={(e) =>
                      setDrafts((prev) => ({
                        ...prev,
                        [p.id]: {
                          ...(prev[p.id] ?? {}),
                          [f.key]: e.target.value,
                        },
                      }))
                    }
                  />
                </Field>
              ))}

              <div className="flex flex-wrap gap-2 pt-1">
                <Button
                  size="sm"
                  loading={busyId === p.id}
                  onClick={async () => {
                    setBusyId(p.id);
                    setError(null);
                    setMessage(null);
                    try {
                      await api(`/api/dns/providers/${p.id}`, {
                        method: "PUT",
                        json: {
                          values: drafts[p.id] ?? {},
                          applyToCaddy: true,
                        },
                      });

                      setMessage(`Saved and applied ${p.name} to Caddy.`);
                      await load();
                      notifyPendingChanged();
                    } catch (e) {
                      setError(e instanceof Error ? e.message : String(e));
                    } finally {
                      setBusyId(null);
                    }
                  }}
                >
                  Save & apply
                </Button>
                {p.configured ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={async () => {
                      if (!confirm(`Remove saved ${p.name} credentials?`))
                        return;

                      setBusyId(`${p.id}-del`);
                      try {
                        await api(`/api/dns/providers/${p.id}`, {
                          method: "DELETE",
                        });

                        setMessage(`Cleared ${p.name}`);
                        await load();
                        notifyPendingChanged();
                      } catch (e) {
                        setError(e instanceof Error ? e.message : String(e));
                      } finally {
                        setBusyId(null);
                      }
                    }}
                  >
                    Clear
                  </Button>
                ) : null}
              </div>

              {p.status === "missing" ? (
                <Alert tone="danger">
                  Module not detected in your Caddy build. Rebuild with{" "}
                  <code className="text-xs">{p.xcaddyPackage}</code>.
                </Alert>
              ) : null}
            </CardBody>
          </Card>
        ))}
      </div>
    </div>
  );
}
