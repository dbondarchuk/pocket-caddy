import { SwitchRow } from "./ui";

export type SiteProxyFlags = {
  enabled: boolean;
  sslEnabled: boolean;
  forceSsl: boolean;
  hsts: boolean;
  websockets: boolean;
};

export function SiteProxySwitches({
  value,
  onChange,
  hideWebsockets = false,
}: {
  value: SiteProxyFlags;
  onChange: (next: SiteProxyFlags) => void;
  hideWebsockets?: boolean;
}) {
  function set<K extends keyof SiteProxyFlags>(key: K, v: SiteProxyFlags[K]) {
    const next = { ...value, [key]: v };
    if (key === "sslEnabled" && !v) {
      next.forceSsl = false;
      next.hsts = false;
    }

    if (key === "forceSsl" && v) next.sslEnabled = true;
    if (key === "hsts" && v) {
      next.sslEnabled = true;
      next.forceSsl = true;
    }

    onChange(next);
  }

  return (
    <div className="mb-4 space-y-0">
      <SwitchRow
        label="Site enabled"
        description="When off, Caddy responds with 503 for this hostname."
        checked={value.enabled}
        onChange={(v) => set("enabled", v)}
      />
      <SwitchRow
        label="SSL certificate"
        description="Automatic HTTPS / ACME for this hostname."
        checked={value.sslEnabled}
        onChange={(v) => set("sslEnabled", v)}
      />
      <SwitchRow
        label="Force SSL"
        description="Redirect HTTP to HTTPS for this hostname."
        checked={value.forceSsl}
        disabled={!value.sslEnabled}
        onChange={(v) => set("forceSsl", v)}
      />
      <SwitchRow
        label="HSTS enabled"
        description="Send Strict-Transport-Security (requires Force SSL)."
        checked={value.hsts}
        disabled={!value.sslEnabled || !value.forceSsl}
        onChange={(v) => set("hsts", v)}
      />
      {hideWebsockets ? null : (
        <SwitchRow
          label="WebSockets support"
          description="Allow WebSocket upgrades through the reverse proxy."
          checked={value.websockets}
          onChange={(v) => set("websockets", v)}
        />
      )}
    </div>
  );
}
