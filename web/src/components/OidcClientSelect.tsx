import { api } from "@/lib/api";
import { useEffect, useState } from "react";
import { Field, Select } from "./ui";

export type OidcClientOption = {
  id: string;
  name: string;
  isPublic?: boolean;
};

/** "" = create a new client; otherwise an existing Pocket ID client id. */
export function OidcClientSelect({
  value,
  onChange,
  label = "OIDC client",
  hint = "Create a new client, or reuse one from Pocket ID (a new secret is minted when the selection changes).",
}: {
  value: string;
  onChange: (clientId: string) => void;
  label?: string;
  hint?: string;
}) {
  const [clients, setClients] = useState<OidcClientOption[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<OidcClientOption[]>("/api/pocketid/oidc-clients")
      .then((list) => setClients(Array.isArray(list) ? list : []))
      .catch((e: Error) => setError(e.message));
  }, []);

  const known = clients.some((c) => c.id === value);

  return (
    <Field label={label} hint={error ? error : hint}>
      <Select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Create new OIDC client</option>
        {value && !known ? (
          <option value={value}>Linked client — {value.slice(0, 8)}…</option>
        ) : null}
        {clients.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
            {c.isPublic ? " (public)" : ""} — {c.id.slice(0, 8)}…
          </option>
        ))}
      </Select>
    </Field>
  );
}
