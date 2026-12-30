import { useId } from "react";
import { cn } from "../../lib/utils";

/** Muteki brand emblem using the native stylized M mark and wisteria-to-peach gradient. */
export function MutekiMark({ className }: { readonly className?: string }) {
  const gradId = useId();
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-kawaii-lavender/20 to-kawaii-pink/20 ring-1 ring-kawaii-lavender/25",
        className,
      )}
    >
      <svg
        viewBox="20 20 88 88"
        fill="none"
        className="size-4/5"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient
            id={gradId}
            x1="25"
            y1="23"
            x2="103"
            y2="102"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="var(--color-kawaii-lavender)" />
            <stop offset="55%" stopColor="var(--color-kawaii-pink)" />
            <stop offset="100%" stopColor="var(--color-primary)" />
          </linearGradient>
        </defs>
        <path
          d="M31 61.5V28.8C31 25.8 33.5 23.3 36.5 23.3H38.5C40.5 23.3 42.3 24.3 43.4 25.9L64 48.2L84.6 25.9C85.7 24.3 87.5 23.3 89.5 23.3H91.5C94.5 23.3 97 25.8 97 28.8V61.5C97 63.2 95.7 64.5 94 64.5H86.5C84.8 64.5 83.5 63.2 83.5 61.5V42.8L68 59.3C65.8 61.6 62.2 61.6 60 59.3L44.5 42.8V61.5C44.5 63.2 43.2 64.5 41.5 64.5H34C32.3 64.5 31 63.2 31 61.5Z"
          fill={`url(#${gradId})`}
        />
        <rect
          x="25"
          y="72.5"
          width="22"
          height="5.8"
          rx="2.9"
          fill={`url(#${gradId})`}
          fillOpacity={0.68}
        />
        <rect
          x="52"
          y="71.2"
          width="24"
          height="6.4"
          rx="3.2"
          fill={`url(#${gradId})`}
          fillOpacity={0.88}
        />
        <rect
          x="81"
          y="72.5"
          width="22"
          height="5.8"
          rx="2.9"
          fill={`url(#${gradId})`}
          fillOpacity={0.68}
        />
        <path
          d="M40 86.2 H84.5 C87.4 86.2 89.1 89.3 87.6 91.8 L83.8 98.2 C82.5 100.4 80.1 101.7 77.6 101.7 H54 C51.9 101.7 50.5 99.6 51.4 97.7 C52 96.5 53.2 95.8 54.6 95.8 H77.2 L79.8 91.6 H40 C38.5 91.6 37.3 90.4 37.3 88.9 C37.3 87.4 38.5 86.2 40 86.2 Z"
          fill={`url(#${gradId})`}
          fillOpacity={0.85}
        />
        <rect
          x="38"
          y="96"
          width="9"
          height="5.2"
          rx="2.6"
          fill={`url(#${gradId})`}
          fillOpacity={0.5}
        />
      </svg>
    </span>
  );
}
