import { ActionBar } from "@/components/ActionBar";
import { useTranslation } from "react-i18next";

/** Bottom bar for a form with unsaved edits. */
export function FloatingDirtyBar({
  dirty,
  busy,
  error,
  label,
  detail,
  saveLabel,
  discardLabel,
  saveDisabled,
  onSave,
  onDiscard,
  onClearError,
}: {
  dirty: boolean;
  busy?: boolean;
  error?: string | null;
  label?: string;
  detail?: string | null;
  saveLabel?: string;
  discardLabel?: string;
  saveDisabled?: boolean;
  onSave: () => void;
  onDiscard: () => void;
  onClearError?: () => void;
}) {
  const { t } = useTranslation();

  if (!dirty && !error) return null;

  return (
    <ActionBar
      label={label ?? t("dirtyBar.unsaved")}
      detail={detail}
      error={error}
      busy={busy}
      actionsDisabled={!dirty}
      primaryLabel={saveLabel ?? t("common.save")}
      discardLabel={discardLabel ?? t("common.discard")}
      primaryDisabled={saveDisabled}
      dismissLabel={t("common.dismissError")}
      onPrimary={onSave}
      onDiscard={onDiscard}
      onClearError={onClearError}
    />
  );
}
