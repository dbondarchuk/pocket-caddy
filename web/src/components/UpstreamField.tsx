import {
  formatUpstream,
  parseUpstream,
  type UpstreamScheme,
} from "@/lib/upstream";
import { useTranslation } from "react-i18next";
import { Field } from "./ui";

export function UpstreamField({
  value,
  onChange,
  label,
  hint,
  placeholder = "192.168.0.10:8080",
}: {
  value: string;
  onChange: (next: string) => void;
  label?: string;
  hint?: string;
  placeholder?: string;
}) {
  const { t } = useTranslation();
  const resolvedLabel = label ?? t("upstream.label");
  const resolvedHint = hint ?? t("upstream.hint");

  const parsed = parseUpstream(value);

  function setScheme(scheme: UpstreamScheme) {
    onChange(formatUpstream(scheme, parsed.dial));
  }

  function setDial(dial: string) {
    onChange(formatUpstream(parsed.scheme, dial));
  }

  return (
    <Field label={resolvedLabel} hint={resolvedHint}>
      <div className="flex h-10 min-w-0 overflow-hidden rounded-lg border border-input bg-background/70 focus-within:ring-2 focus-within:ring-ring/40">
        <select
          className="h-full w-[5.25rem] shrink-0 cursor-pointer border-0 border-r border-input bg-transparent px-2.5 text-sm outline-none"
          value={parsed.scheme}
          onChange={(e) => setScheme(e.target.value as UpstreamScheme)}
          aria-label={t("upstream.schemeAria")}
        >
          <option value="http">http</option>
          <option value="https">https</option>
        </select>
        <input
          className="min-w-0 flex-1 border-0 bg-transparent px-3 text-sm outline-none"
          value={parsed.dial}
          onChange={(e) => setDial(e.target.value)}
          placeholder={placeholder}
          aria-label={t("upstream.hostAria")}
          autoComplete="off"
          spellCheck={false}
        />
      </div>
    </Field>
  );
}
