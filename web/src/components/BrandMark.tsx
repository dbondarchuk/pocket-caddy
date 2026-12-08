import { cn } from "@/lib/cn";

/** Caddy icon used for Pocket-Caddy chrome (sidebar, setup, favicon twin). */
export function BrandMark({
  className,
  size = "md",
}: {
  className?: string;
  size?: "sm" | "md" | "lg";
}) {
  const box = size === "sm" ? "size-8" : size === "lg" ? "size-11" : "size-10";

  return (
    <div
      className={cn(
        "flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-border/60",
        box,
        className,
      )}
      aria-hidden
    >
      <img src="/caddy-icon.svg" alt="" className="size-[72%] object-contain" />
    </div>
  );
}
