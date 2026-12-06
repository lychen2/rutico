import type { ComponentPropsWithoutRef, ReactNode } from "react";

import { cn } from "~/lib/utils";

export type KubaiIconMotion = "history";

export interface KubaiIconProps extends ComponentPropsWithoutRef<"span"> {
  readonly motion: KubaiIconMotion;
  readonly children: ReactNode;
}

/**
 * Kubai087 (`kubai-icons`) inspired lightweight micro-interaction icon wrapper.
 * Drives pure GPU `transform` gestures from interactive ancestor hover/focus-within
 * states with zero JS timers, zero layout reads, and automatic `prefers-reduced-motion` opt-out.
 */
export function KubaiIcon({ motion, className, children, ...props }: KubaiIconProps) {
  return (
    <span
      data-slot="kubai-icon"
      data-kubai-motion={motion}
      className={cn("inline-flex shrink-0 items-center justify-center", className)}
      {...props}
    >
      {children}
    </span>
  );
}
