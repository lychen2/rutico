import type { ReactNode } from "react";
import { FLIGHT_PATH } from "../starShape";
import "./stardustMark.css";

export function StardustMark({
  className,
  tone = "brand",
  children,
}: {
  children?: ReactNode;
  className?: string;
  tone?: "neutral" | "brand";
}) {
  return (
    <svg
      aria-hidden
      data-stardust-mark
      data-tone={tone}
      viewBox="0 0 100 100"
      className={className}
      focusable="false"
    >
      <g transform="translate(3.15 3.15) scale(.937)">
        <path
          d={FLIGHT_PATH}
          fill={children || tone === "neutral" ? "currentColor" : "var(--flight-ink)"}
        />
        {children ? (
          <g transform="translate(59 53) scale(.18) translate(-512 -514)">{children}</g>
        ) : (
          <g data-flight-eyes="" fill="var(--flight-eyes)">
            <rect x="43.8" y="39.5" rx="5.2" width="10.4" height="23" />
            <rect x="63.8" y="39.5" rx="5.2" width="10.4" height="23" />
          </g>
        )}
      </g>
    </svg>
  );
}
