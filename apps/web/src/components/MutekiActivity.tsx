import { cn } from "../lib/utils";

/** Compact Muteki status indicator replacing Stardust's star spinner. */
export function MutekiActivity({
  running = true,
  className,
}: {
  readonly running?: boolean;
  readonly className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn("inline-flex size-3.5 shrink-0 items-center justify-center", className)}
    >
      <span
        className={cn(
          "size-2 rounded-full bg-gradient-to-tr from-kawaii-lavender to-kawaii-pink",
          running ? "ring-2 ring-kawaii-lavender/35" : "opacity-70",
        )}
      />
    </span>
  );
}
