import { useEffect, useRef, useState } from "react";

import { useBackdropPreset } from "~/hooks/useBackdropPreset";
import { cn } from "~/lib/utils";

export function RuticoHeroBackdrop({
  variant = "hero",
}: {
  readonly variant?: "hero" | "workspace";
}) {
  const [backdropPreset] = useBackdropPreset();
  const isWorkspace = variant === "workspace";
  const isClassic = backdropPreset === "classic";
  const src = isClassic ? "/rutico-hero-desktop.webp" : "/muteki-hero-desktop.webp";
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const loaded = loadedSrc === src;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- decodes hero artwork off the main thread before revealing to eliminate partial-decode flashes
  useEffect(() => {
    const node = imgRef.current;
    if (!node) return;
    let cancelled = false;
    const reveal = () => {
      if (!cancelled) setLoadedSrc(src);
    };

    if (node.complete && node.naturalWidth > 0) {
      if (typeof node.decode === "function") {
        void node.decode().then(reveal, reveal);
      } else {
        reveal();
      }
      return () => {
        cancelled = true;
      };
    }

    const onLoad = () => {
      if (typeof node.decode === "function") {
        void node.decode().then(reveal, reveal);
      } else {
        reveal();
      }
    };
    node.addEventListener("load", onLoad, { once: true });
    return () => {
      cancelled = true;
      node.removeEventListener("load", onLoad);
    };
  }, [src]);

  return (
    <div
      aria-hidden="true"
      className={cn(
        "pointer-events-none z-0 select-none overflow-hidden contain-strict transform-gpu",
        isWorkspace ? "fixed inset-0" : "absolute inset-0",
      )}
    >
      <img
        ref={imgRef}
        src={src}
        alt=""
        decoding="async"
        className={cn(
          "h-full w-full object-cover transition-[opacity,transform] duration-500 ease-(--spring-gentle) motion-reduce:scale-100 motion-reduce:transition-none",
          isClassic ? (isWorkspace ? "object-[80%_28%]" : "object-[78%_76%]") : "object-[70%_50%]",
          !loaded
            ? "scale-[1.03] opacity-0"
            : isWorkspace
              ? "scale-100 opacity-64 contrast-more:opacity-18 dark:opacity-50 dark:brightness-90 dark:contrast-106 dark:saturate-98 dark:contrast-more:opacity-14"
              : "scale-100 opacity-78 contrast-more:opacity-20 dark:opacity-62 dark:brightness-95 dark:contrast-106 dark:saturate-98 dark:contrast-more:opacity-14",
        )}
      />
      <div
        className={cn(
          "absolute inset-0",
          isWorkspace ? "rutico-backdrop-scrim-workspace" : "rutico-backdrop-scrim-hero",
        )}
      />
    </div>
  );
}
