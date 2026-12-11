import { api } from "@/lib/api";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Field, Input, SelectField } from "./ui";

export type CertMode =
  "new_host" | "existing_host" | "new_wildcard" | "existing_wildcard";

export type AcmeChallenge = "dns" | "http";

export type CertOption = {
  id: string;
  mode: CertMode;
  label: string;
  subjects: string[];
  available: boolean;
  reason?: string;
};

type CertOptionsResponse = {
  hostname: string;
  hasDnsProvider: boolean;
  options: CertOption[];
};

type DnsProviderOption = {
  id: string;
  name: string;
  configured: boolean;
  isDefault?: boolean;
  appliedToCaddy?: boolean;
  status: string;
};

export type CertModeValue = {
  certMode: CertMode;
  certSubjects: string[];
  optionId: string;
  /** ACME challenge for new certificates */
  challenge: AcmeChallenge;
  /** DNS provider id when challenge is dns; empty = auto */
  dnsProviderId: string;
  /** Optional ACME email override; empty = Settings default */
  acmeEmail: string;
};

/**
 * Certificate mode picker backed by Caddy TLS automation policies.
 */
export function CertModeSelect({
  hostname,
  value,
  onChange,
  disabled,
  /** Prefer an existing covering policy when options load (edit form). */
  preferExisting = false,
  /** Settings ACME email shown as placeholder for the override field. */
  defaultAcmeEmail = "",
  /** Challenge / DNS / email fields for issuing a new cert (site forms). */
  showIssueOptions = true,
}: {
  hostname: string;
  value: CertModeValue;
  onChange: (next: CertModeValue) => void;
  disabled?: boolean;
  preferExisting?: boolean;
  defaultAcmeEmail?: string;
  showIssueOptions?: boolean;
}) {
  const { t } = useTranslation();
  const [options, setOptions] = useState<CertOption[]>([]);
  const [hasDnsProvider, setHasDnsProvider] = useState(false);
  const [dnsProviders, setDnsProviders] = useState<DnsProviderOption[]>([]);
  const [error, setError] = useState<string | null>(null);
  const preferredRef = useRef(false);

  useEffect(() => {
    preferredRef.current = false;
  }, [hostname]);

  useEffect(() => {
    const host = hostname.trim().toLowerCase();
    const timer = window.setTimeout(() => {
      api<CertOptionsResponse>(
        `/api/certs/options?hostname=${encodeURIComponent(host)}`,
      )
        .then((res) => {
          setOptions(Array.isArray(res.options) ? res.options : []);
          setHasDnsProvider(Boolean(res.hasDnsProvider));
          setError(null);
        })
        .catch((e: Error) => {
          setOptions([]);
          setError(e.message);
        });
    }, 250);

    return () => window.clearTimeout(timer);
  }, [hostname]);

  useEffect(() => {
    api<DnsProviderOption[]>("/api/dns/providers")
      .then((list) => setDnsProviders(Array.isArray(list) ? list : []))
      .catch(() => setDnsProviders([]));
  }, []);

  // After load, prefer an existing policy so edit doesn't always show "New certificate".
  useEffect(() => {
    if (!preferExisting || preferredRef.current || options.length === 0) return;

    preferredRef.current = true;
    if (value.certMode !== "new_host" && value.certMode !== "new_wildcard") {
      return;
    }

    const existing = options.find(
      (o) =>
        o.available &&
        (o.mode === "existing_host" || o.mode === "existing_wildcard"),
    );

    if (!existing) return;

    onChange({
      ...value,
      certMode: existing.mode,
      certSubjects: existing.subjects,
      optionId: existing.id,
    });
    // Intentionally once per hostname options load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options, preferExisting]);

  const isNewMode =
    value.certMode === "new_host" || value.certMode === "new_wildcard";

  const challengeForcedDns = value.certMode === "new_wildcard";
  const challenge: AcmeChallenge = challengeForcedDns ? "dns" : value.challenge;
  const configuredDns = dnsProviders.filter((p) => p.configured);

  const selectValue = options.find((o) => o.id === value.optionId)?.available
    ? value.optionId
    : options.find((o) => o.mode === value.certMode && o.available)?.id ||
      options.find((o) => o.id === "new_host")?.id ||
      value.optionId;

  return (
    <div className="space-y-3">
      <Field
        label={t("certMode.label")}
        hint={
          error
            ? error
            : hasDnsProvider
              ? t("certMode.hintWithDns")
              : t("certMode.hintNoDns")
        }
      >
        <SelectField
          value={selectValue}
          disabled={disabled}
          onValueChange={(next) => {
            const opt = options.find((o) => o.id === next);
            if (!opt || !opt.available) return;

            const nextChallenge: AcmeChallenge =
              opt.mode === "new_wildcard" ? "dns" : value.challenge;

            onChange({
              ...value,
              certMode: opt.mode,
              certSubjects: opt.subjects,
              optionId: opt.id,
              challenge: nextChallenge,
            });
          }}
          options={options.map((o) => ({
            value: o.id,
            disabled: !o.available,
            label: `${o.label}${!o.available && o.reason ? ` — ${o.reason}` : ""}`,
          }))}
        />
      </Field>

      {showIssueOptions && isNewMode ? (
        <>
          <Field
            label={t("certMode.challenge")}
            hint={
              challengeForcedDns
                ? t("certMode.challengeWildcardHint")
                : t("certMode.challengeHint")
            }
          >
            <SelectField
              value={challenge}
              disabled={disabled || challengeForcedDns}
              onValueChange={(next) =>
                onChange({
                  ...value,
                  challenge: next as AcmeChallenge,
                })
              }
              options={[
                { value: "dns", label: t("certMode.challengeDns") },
                {
                  value: "http",
                  label: t("certMode.challengeHttp"),
                  disabled: challengeForcedDns,
                },
              ]}
            />
          </Field>

          {challenge === "dns" ? (
            <Field
              label={t("certMode.dnsProvider")}
              hint={t("certMode.dnsProviderHint")}
            >
              <SelectField
                value={value.dnsProviderId}
                disabled={disabled || configuredDns.length === 0}
                onValueChange={(next) =>
                  onChange({ ...value, dnsProviderId: next })
                }
                options={[
                  {
                    value: "",
                    label: configuredDns.length
                      ? t("certMode.dnsAuto")
                      : t("certMode.dnsNoneConfigured"),
                  },
                  ...configuredDns.map((p) => ({
                    value: p.id,
                    label: `${p.name}${p.isDefault ? ` ${t("certMode.dnsApplied")}` : ""}${
                      p.status === "missing"
                        ? ` ${t("certMode.dnsModuleMissing")}`
                        : ""
                    }`,
                  })),
                ]}
              />
            </Field>
          ) : null}

          <Field
            label={t("certMode.acmeEmail")}
            hint={t("certMode.acmeEmailHint")}
          >
            <Input
              type="email"
              value={value.acmeEmail}
              disabled={disabled}
              onChange={(e) =>
                onChange({ ...value, acmeEmail: e.target.value })
              }
              placeholder={
                defaultAcmeEmail.trim() || t("certMode.acmeEmailPlaceholder")
              }
              autoComplete="email"
            />
          </Field>
        </>
      ) : null}
    </div>
  );
}

export const defaultCertModeValue: CertModeValue = {
  certMode: "new_host",
  certSubjects: [],
  optionId: "new_host",
  challenge: "dns",
  dnsProviderId: "",
  acmeEmail: "",
};

/** Map UI cert value to API dnsProviderId / omit for auto. */
export function dnsProviderIdForApi(value: CertModeValue): string | undefined {
  const isNew =
    value.certMode === "new_host" || value.certMode === "new_wildcard";

  if (!isNew) return undefined;

  const challenge = value.certMode === "new_wildcard" ? "dns" : value.challenge;

  if (challenge === "http") return "none";

  return value.dnsProviderId.trim() || undefined;
}
