import { ActionBar } from "@/components/ActionBar";
import { usePending } from "@/state/pending";
import { useTranslation } from "react-i18next";

export function UnappliedBar() {
  const { t } = useTranslation();
  const { count, items, busy, error, apply, discard, clearError } =
    usePending();

  if (count <= 0 && !error) return null;

  const label =
    count === 1
      ? t("pending.one")
      : count > 1
        ? t("pending.many", { count })
        : t("pending.applyFailed");

  const detail = items[0]?.title
    ? `${items[0].title}${count > 1 ? ` ${t("common.moreCount", { count: count - 1 })}` : ""}`
    : null;

  return (
    <ActionBar
      label={label}
      detail={detail}
      error={error}
      busy={busy}
      actionsDisabled={count === 0}
      primaryLabel={t("common.apply")}
      discardLabel={t("common.discard")}
      dismissLabel={t("common.dismissError")}
      onPrimary={() => void apply().catch(() => undefined)}
      onDiscard={() => void discard().catch(() => undefined)}
      onClearError={() => clearError()}
    />
  );
}
