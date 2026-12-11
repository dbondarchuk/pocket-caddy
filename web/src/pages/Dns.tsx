import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  PageHeader,
  SelectField,
  SwitchRow,
} from "@/components/ui";
import { api } from "@/lib/api";
import { toastError, toastSuccess } from "@/lib/toast";
import { notifyPendingChanged } from "@/state/pending";
import { Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

type DnsField = {
  key: string;
  label: string;
  secret?: boolean;
  required?: boolean;
  placeholder?: string;
};

type Provider = {
  id: string;
  kind: string;
  name: string;
  module: string;
  xcaddyPackage: string;
  status: "available" | "missing" | "unknown";
  hasSecrets: boolean;
  values: Record<string, string>;
  secretFieldsSet: string[];
  isDefault: boolean;
  fields: DnsField[];
};

type ProviderType = {
  id: string;
  name: string;
  module: string;
  xcaddyPackage: string;
  status: "available" | "missing" | "unknown";
  fields: DnsField[];
};

type DialogState = { mode: "create" } | { mode: "edit"; provider: Provider };

export function DnsPage() {
  const { t } = useTranslation();
  const [providers, setProviders] = useState<Provider[]>([]);
  const [types, setTypes] = useState<ProviderType[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [removing, setRemoving] = useState<Provider | null>(null);

  async function load() {
    const [list, catalog] = await Promise.all([
      api<Provider[]>("/api/dns/providers"),
      api<ProviderType[]>("/api/dns/provider-types"),
    ]);

    setProviders(list);
    setTypes(catalog);
  }

  useEffect(() => {
    load().catch((e: Error) => toastError(e));
    const onPending = () => {
      load().catch(() => undefined);
    };

    window.addEventListener("pocket-caddy:pending-changed", onPending);
    return () =>
      window.removeEventListener("pocket-caddy:pending-changed", onPending);
  }, []);

  async function setDefault(provider: Provider) {
    setBusyId(provider.id);
    try {
      await api(`/api/dns/providers/${provider.id}/default`, {
        method: "POST",
      });

      toastSuccess(t("dns.defaultSet", { name: provider.name }));
      await load();
      notifyPendingChanged();
    } catch (e) {
      toastError(e);
      await load().catch(() => undefined);
    } finally {
      setBusyId(null);
    }
  }

  async function remove(provider: Provider) {
    setBusyId(`${provider.id}-del`);
    try {
      await api(`/api/dns/providers/${provider.id}`, { method: "DELETE" });
      toastSuccess(t("dns.deleted", { name: provider.name }));
      setRemoving(null);
      await load();
      notifyPendingChanged();
    } catch (e) {
      toastError(e);
    } finally {
      setBusyId(null);
    }
  }

  const typeName = new Map(types.map((item) => [item.id, item.name]));

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("dns.title")}
        description={t("dns.description")}
        action={
          <Button onClick={() => setDialog({ mode: "create" })}>
            <Plus className="size-4" />
            {t("dns.add")}
          </Button>
        }
      />

      <Card className="gap-2">
        <CardHeader
          title={t("dns.savedTitle")}
          description={t("dns.savedDescription")}
        />
        <CardBody>
          {providers.length === 0 ? (
            <div className="space-y-3 py-6 text-center">
              <p className="text-sm text-muted-foreground">{t("dns.empty")}</p>
              <button
                type="button"
                className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground underline-offset-4 hover:underline"
                onClick={() => setDialog({ mode: "create" })}
              >
                <Plus className="size-3.5" />
                {t("dns.addFirst")}
              </button>
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {providers.map((provider) => (
                <li
                  key={provider.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{provider.name}</span>
                      {provider.isDefault ? (
                        <Badge tone="success">{t("dns.default")}</Badge>
                      ) : null}
                      {provider.status === "missing" ? (
                        <Badge tone="danger">{t("dns.missing")}</Badge>
                      ) : null}
                    </div>
                    <div className="mt-0.5 truncate text-xs text-muted-foreground">
                      {typeName.get(provider.kind) ?? provider.kind}
                      {" · "}
                      {provider.module}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {provider.isDefault ? null : (
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={busyId === provider.id}
                        onClick={() => void setDefault(provider)}
                      >
                        {t("dns.setDefault")}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => setDialog({ mode: "edit", provider })}
                    >
                      {t("dns.edit")}
                    </Button>
                    <Button
                      size="sm"
                      variant="destructive"
                      loading={busyId === `${provider.id}-del`}
                      onClick={() => setRemoving(provider)}
                    >
                      {t("dns.delete")}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      <DnsProviderDialog
        key={
          dialog?.mode === "edit"
            ? `edit:${dialog.provider.id}`
            : `create:${types[0]?.id ?? "pending"}`
        }
        open={Boolean(dialog)}
        mode={dialog?.mode ?? "create"}
        provider={dialog?.mode === "edit" ? dialog.provider : null}
        types={types}
        forceDefault={providers.length === 0}
        onClose={() => setDialog(null)}
        onSaved={async (text) => {
          setDialog(null);
          toastSuccess(text);
          await load();
          notifyPendingChanged();
        }}
      />

      <DnsRemoveDialog
        provider={removing}
        busy={Boolean(removing && busyId === `${removing.id}-del`)}
        othersRemain={providers.length > 1}
        onClose={() => {
          if (busyId) return;

          setRemoving(null);
        }}
        onConfirm={() => {
          if (removing) void remove(removing);
        }}
      />
    </div>
  );
}

function DnsRemoveDialog({
  provider,
  busy,
  othersRemain,
  onClose,
  onConfirm,
}: {
  provider: Provider | null;
  busy: boolean;
  othersRemain: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();

  return (
    <Dialog
      open={provider != null}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
    >
      <DialogContent
        className="border-destructive/40 sm:max-w-md"
        onEscapeKeyDown={(event) => {
          if (busy) event.preventDefault();
        }}
        onInteractOutside={(event) => {
          if (busy) event.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t("dns.dialogRemove")}</DialogTitle>
          <DialogDescription>
            {provider ? t("dns.deleteConfirm", { name: provider.name }) : null}
            {provider?.isDefault && othersRemain
              ? ` ${t("dns.deleteDefaultHint")}`
              : ""}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="destructive" loading={busy} onClick={onConfirm}>
            {t("dns.delete")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DnsProviderDialog({
  open,
  mode,
  provider,
  types,
  forceDefault,
  onClose,
  onSaved,
}: {
  open: boolean;
  mode: "create" | "edit";
  provider: Provider | null;
  types: ProviderType[];
  forceDefault: boolean;
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
}) {
  const { t } = useTranslation();
  const editing = mode === "edit" ? provider : null;
  const initialType =
    (editing ? types.find((item) => item.id === editing.kind) : types[0]) ??
    types[0];

  const [kind, setKind] = useState(initialType?.id ?? "cloudflare");
  const [name, setName] = useState(editing?.name ?? initialType?.name ?? "");
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      (editing?.fields ?? initialType?.fields ?? []).map((field) => [
        field.key,
        field.secret ? "" : (editing?.values[field.key] ?? ""),
      ]),
    ),
  );

  const [makeDefault, setMakeDefault] = useState(
    Boolean(editing?.isDefault) || forceDefault,
  );

  const [busy, setBusy] = useState(false);

  const selected =
    mode === "edit"
      ? (types.find((item) => item.id === provider?.kind) ?? null)
      : (types.find((item) => item.id === kind) ?? types[0] ?? null);

  const lockedDefault = forceDefault || Boolean(provider?.isDefault);

  function selectKind(nextKind: string) {
    const next = types.find((item) => item.id === nextKind);
    setKind(nextKind);
    setName(next?.name ?? "");
    setValues(
      Object.fromEntries((next?.fields ?? []).map((field) => [field.key, ""])),
    );
  }

  async function submit() {
    if (!selected) return;

    setBusy(true);
    const payload = {
      name: name.trim(),
      values,
      makeDefault: lockedDefault || makeDefault,
    };

    try {
      if (mode === "edit" && provider) {
        await api(`/api/dns/providers/${provider.id}`, {
          method: "PUT",
          json: payload,
        });
      } else {
        await api("/api/dns/providers", {
          method: "POST",
          json: { kind: selected.id, ...payload },
        });
      }

      await onSaved(t("dns.saved", { name: name.trim() || selected.name }));
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) {
          setName("");
          setValues({});
          setMakeDefault(false);
          setKind(initialType?.id ?? "cloudflare");
          onClose();
        }
      }}
    >
      <DialogContent
        className="max-h-[min(40rem,calc(100dvh-2rem))] overflow-y-auto sm:max-w-lg"
        onEscapeKeyDown={(event) => {
          if (busy) event.preventDefault();
        }}
        onInteractOutside={(event) => {
          if (busy) event.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>
            {mode === "edit" ? t("dns.dialogEdit") : t("dns.dialogAdd")}
          </DialogTitle>
          <DialogDescription>{t("dns.dialogDescription")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <Field label={t("dns.name")} hint={t("dns.nameHint")}>
            <Input
              value={name}
              autoFocus
              onChange={(e) => setName(e.target.value)}
              placeholder={selected?.name}
            />
          </Field>
          <Field label={t("dns.type")}>
            <SelectField
              value={selected?.id ?? ""}
              disabled={mode === "edit" || busy}
              onValueChange={selectKind}
              options={types.map((item) => ({
                value: item.id,
                label: item.name,
              }))}
            />
          </Field>
          {selected?.fields.map((field) => (
            <Field
              key={field.key}
              label={field.label}
              hint={
                field.secret && provider?.secretFieldsSet.includes(field.key)
                  ? t("dns.keepSecret")
                  : undefined
              }
            >
              <Input
                type={field.secret ? "password" : "text"}
                autoComplete="off"
                placeholder={field.placeholder}
                value={values[field.key] ?? ""}
                onChange={(e) =>
                  setValues((prev) => ({
                    ...prev,
                    [field.key]: e.target.value,
                  }))
                }
              />
            </Field>
          ))}
          <SwitchRow
            label={t("dns.makeDefault")}
            description={t("dns.makeDefaultHint")}
            checked={lockedDefault || makeDefault}
            disabled={lockedDefault || busy}
            onChange={setMakeDefault}
          />
          {selected?.status === "missing" ? (
            <Alert tone="danger">
              {t("dns.moduleMissing", { module: selected.xcaddyPackage })}
            </Alert>
          ) : null}
        </div>

        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            loading={busy}
            disabled={!selected}
            onClick={() => void submit()}
          >
            {t("common.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
