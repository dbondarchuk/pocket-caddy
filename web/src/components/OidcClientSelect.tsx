import { api } from "@/lib/api";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Field, SelectField } from "./ui";

export type OidcClientOption = {
  id: string;
  name: string;
  isPublic?: boolean;
};

/** "" = create a new client; otherwise an existing Pocket ID client id. */
export function OidcClientSelect({
  value,
  onChange,
  label,
  hint,
}: {
  value: string;
  onChange: (clientId: string) => void;
  label?: string;
  hint?: string;
}) {
  const { t } = useTranslation();
  const resolvedLabel = label ?? t("oidcSelect.label");
  const resolvedHint = hint ?? t("oidcSelect.hint");
  const [clients, setClients] = useState<OidcClientOption[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<OidcClientOption[]>("/api/pocketid/oidc-clients")
      .then((list) => setClients(Array.isArray(list) ? list : []))
      .catch((e: Error) => setError(e.message));
  }, []);

  const known = clients.some((c) => c.id === value);

  return (
    <Field label={resolvedLabel} hint={error ? error : resolvedHint}>
      <SelectField
        value={value}
        onValueChange={onChange}
        options={[
          { value: "", label: t("oidcSelect.createNew") },
          ...(value && !known
            ? [
                {
                  value,
                  label: t("oidcSelect.linked", {
                    id: `${value.slice(0, 8)}…`,
                  }),
                },
              ]
            : []),
          ...clients.map((c) => ({
            value: c.id,
            label: `${c.name}${c.isPublic ? ` ${t("oidcSelect.public")}` : ""} — ${c.id.slice(0, 8)}…`,
          })),
        ]}
      />
    </Field>
  );
}
