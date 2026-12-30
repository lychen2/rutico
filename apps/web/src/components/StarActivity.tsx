import { FLIGHT_PATH } from "./starShape";
import "./starActivity.css";

export function StarActivity({
  running = false,
  className,
}: {
  readonly running?: boolean;
  readonly className?: string | undefined;
}) {
  return (
    <svg
      aria-hidden
      className={className}
      data-star-activity={running ? "run" : "think"}
      data-workdesk-run-ring={running ? "" : undefined}
      width="16"
      height="16"
      viewBox="0 0 32 32"
    >
      {running ? null : (
        <g transform="translate(26 5)">
          <g data-star-part="lamp" fill="light-dark(#d88715,#ffc253)">
            <path d="M0 -5 Q.75 -.8 4.6 0 Q.75 .75 0 5 Q-.8 .75 -4.6 0 Q-.75 -.8 0 -5Z" />
          </g>
        </g>
      )}
      <g data-star-part={running ? "fly" : "ponder"}>
        <g transform={running ? "translate(1 1) scale(.30)" : "translate(0 5.6) scale(.26)"}>
          <path d={FLIGHT_PATH} fill="currentColor" />
          {running ? (
            <path
              data-star-part="dash"
              d="M4 77L14 73"
              stroke="currentColor"
              strokeWidth="5.5"
              strokeLinecap="round"
            />
          ) : null}
          <g data-star-part={running ? undefined : "watch"}>
            <g fill="var(--color-white)" data-star-part="blink">
              <rect x="43" y="39" rx="5.5" width="11" height="24" />
              <rect x="63" y="39" rx="5.5" width="11" height="24" />
            </g>
          </g>
        </g>
      </g>
    </svg>
  );
}
