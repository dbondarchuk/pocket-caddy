import { useTranslation } from "react-i18next";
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
  const { t } = useTranslation();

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
        label={t("proxySwitches.enabled")}
        description={t("proxySwitches.enabledHint")}
        checked={value.enabled}
        onChange={(v) => set("enabled", v)}
      />
      <SwitchRow
        label={t("proxySwitches.ssl")}
        description={t("proxySwitches.sslHint")}
        checked={value.sslEnabled}
        onChange={(v) => set("sslEnabled", v)}
      />
      <SwitchRow
        label={t("proxySwitches.forceSsl")}
        description={t("proxySwitches.forceSslHint")}
        checked={value.forceSsl}
        disabled={!value.sslEnabled}
        onChange={(v) => set("forceSsl", v)}
      />
      <SwitchRow
        label={t("proxySwitches.hsts")}
        description={t("proxySwitches.hstsHint")}
        checked={value.hsts}
        disabled={!value.sslEnabled || !value.forceSsl}
        onChange={(v) => set("hsts", v)}
      />
      {hideWebsockets ? null : (
        <SwitchRow
          label={t("proxySwitches.websockets")}
          description={t("proxySwitches.websocketsHint")}
          checked={value.websockets}
          onChange={(v) => set("websockets", v)}
        />
      )}
    </div>
  );
}
