import { cn } from "../cn.js";

const VIEW_SIZE = 16;
const RING_CENTER = VIEW_SIZE / 2;
const RING_STROKE = 1.5;
const RING_RADIUS = (VIEW_SIZE - RING_STROKE) / 2;
const RING_LENGTH = 100;
const ARC_LENGTH = 25;

export function ShadcnSpinner({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="spinner"
      aria-hidden="true"
      className={cn("ui-spinner-ring grid size-full", className)}
      {...props}
    >
      <svg
        className="size-full! -rotate-135 fill-none stroke-current"
        aria-hidden="true"
        viewBox={`0 0 ${VIEW_SIZE} ${VIEW_SIZE}`}
        strokeWidth={RING_STROKE}
      >
        <circle className="opacity-20" cx={RING_CENTER} cy={RING_CENTER} r={RING_RADIUS} />
        <circle
          className="ui-spinner-arc"
          cx={RING_CENTER}
          cy={RING_CENTER}
          r={RING_RADIUS}
          pathLength={RING_LENGTH}
          strokeDasharray={`${ARC_LENGTH} ${RING_LENGTH - ARC_LENGTH}`}
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
}
