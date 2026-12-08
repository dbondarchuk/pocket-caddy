import { api } from "@/lib/api";
import { useEffect, useState } from "react";
import { Field, Select } from "./ui";

export type CertMode =
  "new_host" | "existing_host" | "new_wildcard" | "existing_wildcard";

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

export type CertModeValue = {
  certMode: CertMode;
  certSubjects: string[];
  optionId: string;
};

/**
 * Certificate mode picker backed by Caddy TLS automation policies.
 */
export function CertModeSelect({
  hostname,
  value,
  onChange,
  disabled,
}: {
  hostname: string;
  value: CertModeValue;
  onChange: (next: CertModeValue) => void;
  disabled?: boolean;
}) {
  const [options, setOptions] = useState<CertOption[]>([]);
  const [hasDnsProvider, setHasDnsProvider] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  const selectValue = options.find((o) => o.id === value.optionId)?.available
    ? value.optionId
    : options.find((o) => o.mode === value.certMode && o.available)?.id ||
      options.find((o) => o.id === "new_host")?.id ||
      value.optionId;

  return (
    <Field
      label="TLS certificate"
      hint={
        error
          ? error
          : hasDnsProvider
            ? "Wildcards need DNS-01. Existing modes reuse Caddy automation policies (no new ACME)."
            : "Save a DNS provider under DNS to enable new wildcard certificates."
      }
    >
      <Select
        value={selectValue}
        disabled={disabled}
        onChange={(e) => {
          const opt = options.find((o) => o.id === e.target.value);
          if (!opt || !opt.available) return;

          onChange({
            certMode: opt.mode,
            certSubjects: opt.subjects,
            optionId: opt.id,
          });
        }}
      >
        {options.map((o) => (
          <option key={o.id} value={o.id} disabled={!o.available}>
            {o.label}
            {!o.available && o.reason ? ` — ${o.reason}` : ""}
          </option>
        ))}
      </Select>
    </Field>
  );
}

export const defaultCertModeValue: CertModeValue = {
  certMode: "new_host",
  certSubjects: [],
  optionId: "new_host",
};
