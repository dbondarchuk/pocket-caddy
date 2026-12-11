import { cn } from "@/lib/cn";

/** Pocket-Caddy mark (pass-key) for chrome — sidebar, setup, etc. */
export function BrandMark({
  className,
  size = "md",
}: {
  className?: string;
  size?: "xs" | "sm" | "md" | "lg";
}) {
  const box =
    size === "xs"
      ? "size-6 rounded-md"
      : size === "sm"
        ? "size-8 rounded-xl"
        : size === "lg"
          ? "size-11 rounded-xl"
          : "size-10 rounded-xl";

  return (
    <div
      className={cn(
        "flex shrink-0 items-center justify-center overflow-hidden bg-white shadow-sm ring-1 ring-border/60",
        box,
        className,
      )}
      aria-hidden
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 256 256"
        className="size-[72%]"
      >
        <path
          fill="#000"
          d="M 84 20 L 172 20 A 64 64 0 0 1 236 84 L 236 90 A 16 16 0 0 1 220 106 L 186.99 106 A 13 13 0 0 1 176.73 100.98 A 44 44 0 1 0 176.73 155.02 A 13 13 0 0 1 186.99 150 L 220 150 A 16 16 0 0 1 236 166 L 236 172 A 64 64 0 0 1 172 236 L 84 236 A 64 64 0 0 1 20 172 L 20 84 A 64 64 0 0 1 84 20 Z"
        />
      </svg>
    </div>
  );
}
