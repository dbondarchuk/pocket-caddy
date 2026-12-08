import { cn } from "@/lib/cn";
import { Plus, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button, Input } from "./ui";

type StringListEditorProps = {
  values: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  addLabel?: string;
  className?: string;
};

/** Editable list of strings — mono inputs with remove + add, Pocket ID–style. */
export function StringListEditor({
  values,
  onChange,
  placeholder = "/path/*",
  addLabel,
  className,
}: StringListEditorProps) {
  const { t } = useTranslation();
  const resolvedAddLabel = addLabel ?? t("common.add");

  const list = values.length ? values : [""];

  function update(i: number, value: string) {
    const next = [...list];
    next[i] = value;
    onChange(next);
  }

  function remove(i: number) {
    const next = list.filter((_, idx) => idx !== i);
    onChange(next.length ? next : [""]);
  }

  function add() {
    onChange([...list, ""]);
  }

  return (
    <div className={cn("space-y-2", className)}>
      {list.map((value, i) => (
        <div key={i} className="flex items-center gap-2">
          <Input
            value={value}
            onChange={(e) => update(i, e.target.value)}
            placeholder={placeholder}
            className="font-mono text-[13px]"
            spellCheck={false}
          />
          <button
            type="button"
            aria-label={t("common.remove")}
            className="flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            onClick={() => remove(i)}
          >
            <X className="size-4" />
          </button>
        </div>
      ))}
      <Button type="button" variant="secondary" size="sm" onClick={add}>
        <Plus className="size-3.5" />
        {resolvedAddLabel}
      </Button>
    </div>
  );
}

export function compactStringList(values: string[]): string[] {
  return values.map((s) => s.trim()).filter(Boolean);
}
