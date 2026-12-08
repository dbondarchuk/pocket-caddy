import {
  Alert,
  Badge,
  Card,
  CardBody,
  CardHeader,
  PageHeader,
} from "@/components/ui";
import { api } from "@/lib/api";
import {
  Activity,
  ArrowRight,
  Globe2,
  Server,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

type Dashboard = {
  caddy: {
    connected: boolean;
    version?: string;
    hasCaddySecurity?: boolean;
    dnsModules?: string[];
    configSummary?: { servers: number; routes: number };
    error?: string;
  };
  sites: number;
  siteList?: Array<{ id: string | null; hosts: string[]; handlers: string[] }>;
  audit: Array<{
    id: number;
    action: string;
    actor: string | null;
    createdAt: string;
  }>;
};

export function DashboardPage() {
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<Dashboard>("/api/dashboard")
      .then(setData)
      .catch((e: Error) => setError(e.message));
  }, []);

  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!data) {
    return (
      <p className="animate-pulse text-muted-foreground">Loading dashboard…</p>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        description="Remote Caddy status, sites, and recent changes."
        action={
          <Link
            to="/sites"
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
          >
            Manage sites
            <ArrowRight className="size-4" />
          </Link>
        }
      />

      <div className="stagger grid gap-4 md:grid-cols-3">
        <Card interactive>
          <CardBody>
            <div className="mb-3 flex min-w-0 items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-secondary">
                  <Server className="size-4" />
                </div>
                <div className="truncate text-sm text-muted-foreground">
                  Caddy
                </div>
              </div>
              <Badge
                className="shrink-0"
                tone={data.caddy.connected ? "success" : "danger"}
              >
                {data.caddy.connected ? "Connected" : "Offline"}
              </Badge>
            </div>
            <div className="text-sm font-medium">
              {data.caddy.version ?? data.caddy.error ?? "Not configured"}
            </div>
          </CardBody>
        </Card>

        <Card interactive>
          <CardBody>
            <div className="mb-3 flex items-center gap-3">
              <div className="flex size-9 items-center justify-center rounded-lg bg-secondary">
                <Globe2 className="size-4" />
              </div>
              <div className="text-sm text-muted-foreground">
                Sites / routes
              </div>
            </div>
            <div className="text-3xl font-semibold tracking-tight">
              {data.sites}
            </div>
            <div className="mt-1 text-xs text-muted-foreground">
              Servers: {data.caddy.configSummary?.servers ?? "—"}
            </div>
          </CardBody>
        </Card>

        <Card interactive>
          <CardBody>
            <div className="mb-3 flex items-center gap-3">
              <div className="flex size-9 items-center justify-center rounded-lg bg-secondary">
                {data.caddy.hasCaddySecurity ? (
                  <ShieldCheck className="size-4 text-success" />
                ) : (
                  <ShieldAlert className="size-4 text-warning" />
                )}
              </div>
              <div className="text-sm text-muted-foreground">Modules</div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Badge tone={data.caddy.hasCaddySecurity ? "success" : "warning"}>
                caddy-security
              </Badge>
              <Badge>DNS: {data.caddy.dnsModules?.length ?? 0}</Badge>
            </div>
          </CardBody>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Configured hosts"
            description="From live Caddy JSON."
            icon={<Globe2 className="size-4" />}
          />
          <CardBody>
            {(data.siteList ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">No sites yet.</p>
            ) : (
              <ul className="divide-y divide-border/70">
                {data.siteList!.map((s, i) => (
                  <li
                    key={i}
                    className="flex items-center justify-between gap-3 py-3 text-sm"
                  >
                    <span className="font-medium">
                      {s.hosts.join(", ") || s.id || "route"}
                    </span>
                    <span className="text-muted-foreground">
                      {s.handlers.join(", ")}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="Recent activity"
            icon={<Activity className="size-4" />}
          />
          <CardBody>
            {data.audit.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No audit events yet.
              </p>
            ) : (
              <ul className="space-y-2.5 text-sm">
                {data.audit.map((a) => (
                  <li key={a.id} className="flex justify-between gap-4">
                    <span>
                      <span className="font-medium">{a.action}</span>
                      {a.actor ? (
                        <span className="text-muted-foreground">
                          {" "}
                          · {a.actor}
                        </span>
                      ) : null}
                    </span>
                    <span className="shrink-0 text-muted-foreground">
                      {new Date(a.createdAt).toLocaleString()}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
