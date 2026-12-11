import { cn } from "@/lib/cn";
import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from "react";

export function Button({
  className,
  variant = "default",
  size = "default",
  loading,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "default" | "secondary" | "outline" | "ghost" | "destructive";
  size?: "default" | "sm" | "lg" | "icon";
  loading?: boolean;
}) {
  return (
    <button
      className={cn(
        "inline-flex cursor-pointer items-center justify-center gap-2 rounded-sm text-sm font-medium whitespace-nowrap outline-none transition-colors duration-(--dur-fast) ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-45 active:not-disabled:scale-[0.98]",
        size === "default" && "h-10.5 px-4",
        size === "sm" && "h-8.5 px-3 text-[13px]",
        size === "lg" && "h-12 px-6",
        size === "icon" && "size-10.5",
        variant === "default" &&
          "bg-primary text-primary-foreground hover:bg-primary-hover",
        variant === "secondary" &&
          "bg-primary/12 text-foreground hover:bg-primary/16",
        variant === "outline" &&
          "border border-border bg-transparent hover:bg-fill-hover",
        variant === "ghost" && "hover:bg-fill-hover",
        variant === "destructive" &&
          "bg-destructive text-white hover:opacity-90",
        className,
      )}
      {...props}
      disabled={props.disabled || loading}
      aria-busy={loading || undefined}
    >
      <span
        className={cn(
          "inline-flex max-w-full min-w-0 items-center justify-center gap-2",
          loading && "animate-text-shimmer",
        )}
      >
        {children}
      </span>
    </button>
  );
}

export function Input({
  className,
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        "flex h-10.5 w-full rounded-sm border border-transparent bg-muted px-3.5 text-[15px] outline-none transition-colors hover:bg-accent focus-visible:border-ring focus-visible:bg-background focus-visible:ring-[3px] focus-visible:ring-ring/25 dark:border-foreground/10 dark:bg-foreground/6 dark:hover:bg-foreground/9 dark:focus-visible:bg-foreground/7",
        className,
      )}
      {...props}
    />
  );
}

export function Textarea({
  className,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(
        "flex min-h-24 w-full rounded-sm border border-transparent bg-muted px-3.5 py-2.5 text-[15px] outline-none transition-colors hover:bg-accent focus-visible:border-ring focus-visible:bg-background focus-visible:ring-[3px] focus-visible:ring-ring/25 dark:border-foreground/10 dark:bg-foreground/6 dark:hover:bg-foreground/9 dark:focus-visible:bg-foreground/7",
        className,
      )}
      {...props}
    />
  );
}

export function Select({
  className,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        "flex h-10.5 w-full rounded-sm border border-transparent bg-muted px-3.5 text-[15px] outline-none transition-colors hover:bg-accent focus-visible:border-ring focus-visible:bg-background focus-visible:ring-[3px] focus-visible:ring-ring/25 dark:border-foreground/10 dark:bg-foreground/6 dark:hover:bg-foreground/9 dark:focus-visible:bg-foreground/7",
        className,
      )}
      {...props}
    />
  );
}

export function Label({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={cn("mb-1.5 block text-sm font-medium", className)}>
      {children}
    </label>
  );
}

export function Card({
  children,
  className,
  interactive,
}: {
  children: ReactNode;
  className?: string;
  interactive?: boolean;
}) {
  return (
    <div
      className={cn(
        "overflow-hidden rounded-lg border border-border bg-card text-card-foreground",
        interactive && "depth-card",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function CardHeader({
  title,
  description,
  action,
  icon,
  className,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  icon?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-4 border-b border-border/70 px-5 py-4",
        className,
      )}
    >
      <div className="flex items-center gap-3">
        {icon ? (
          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-foreground">
            {icon}
          </div>
        ) : null}
        <div>
          <h2 className="text-[15px] font-semibold">{title}</h2>
          {description ? (
            <p className="mt-1 text-sm text-muted-foreground">{description}</p>
          ) : null}
        </div>
      </div>
      {action}
    </div>
  );
}

export function CardBody({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={cn("p-5", className)}>{children}</div>;
}

export function Badge({
  children,
  tone = "neutral",
  className,
}: {
  children: ReactNode;
  tone?: "neutral" | "success" | "warning" | "danger";
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium",
        tone === "neutral" && "bg-secondary text-secondary-foreground",
        tone === "success" && "bg-success/15 text-success",
        tone === "warning" && "bg-warning/20 text-foreground",
        tone === "danger" && "bg-destructive/15 text-destructive",
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Alert({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "danger" | "success";
}) {
  return (
    <div
      className={cn(
        "animate-rise rounded-lg border px-3 py-2.5 text-sm",
        tone === "neutral" && "border-border bg-muted/50",
        tone === "danger" &&
          "border-destructive/30 bg-destructive/10 text-destructive",
        tone === "success" && "border-success/30 bg-success/10",
      )}
    >
      {children}
    </div>
  );
}

export function Field({
  label,
  children,
  className,
  hint,
}: {
  label: string;
  children: ReactNode;
  className?: string;
  hint?: ReactNode;
}) {
  return (
    <div className={cn("mb-4", className)}>
      <Label>{label}</Label>
      {children}
      {hint ? (
        <div className="mt-1 text-xs text-muted-foreground">{hint}</div>
      ) : null}
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  disabled,
  "aria-label": ariaLabel,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  "aria-label"?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative h-6 w-11 shrink-0 rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        // Use success (not primary) so ON is obvious in dark theme where primary is near-white.
        checked ? "border-success/40 bg-success" : "border-border bg-muted",
      )}
    >
      <span
        className={cn(
          "absolute top-px left-0.5 size-5 rounded-full bg-white shadow-sm ring-1 ring-black/10 transition-transform",
          checked && "translate-x-4.5",
        )}
      />
    </button>
  );
}

/** NPM-style toggle row */
export function SwitchRow({
  label,
  description,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label
      className={cn(
        "mb-3 flex cursor-pointer items-center justify-between gap-4 rounded-md border border-border bg-fill/40 px-3.5 py-3",
        disabled && "cursor-not-allowed opacity-60",
      )}
    >
      <span className="min-w-0">
        <span className="block text-sm font-medium">{label}</span>
        {description ? (
          <span className="mt-0.5 block text-xs text-muted-foreground">
            {description}
          </span>
        ) : null}
      </span>
      <Switch
        checked={checked}
        onChange={onChange}
        disabled={disabled}
        aria-label={label}
      />
    </label>
  );
}

export function PageHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3 animate-rise">
      <div>
        <h1 className="font-display text-[28px] leading-9 font-normal tracking-[-0.015em]">
          {title}
        </h1>
        {description ? (
          <div className="mt-1 text-sm text-muted-foreground">
            {description}
          </div>
        ) : null}
      </div>
      {action}
    </div>
  );
}
