import {
  formatUpstream,
  parseUpstream,
  type UpstreamScheme,
} from "@/lib/upstream";
import { useTranslation } from "react-i18next";
import {
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui";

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
      <div className="flex h-9 min-w-0 overflow-hidden rounded-md border border-input shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50 dark:bg-input/30">
        <Select
          value={parsed.scheme}
          onValueChange={(next) => setScheme(next as UpstreamScheme)}
        >
          <SelectTrigger
            aria-label={t("upstream.schemeAria")}
            className="w-24 rounded-none border-0 shadow-none focus-visible:ring-0 dark:bg-transparent"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="http">http</SelectItem>
            <SelectItem value="https">https</SelectItem>
          </SelectContent>
        </Select>
        <Input
          className="rounded-none border-0 shadow-none focus-visible:ring-0 dark:bg-transparent"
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
