import { cn } from "../cn.js";

const VIEW_SIZE = 16;
const RING_CENTER = VIEW_SIZE / 2;
const RING_RADIUS = 6;
const RING_STROKE = 2;
const ARC_PATH = `M${RING_CENTER} ${RING_CENTER - RING_RADIUS}a${RING_RADIUS} ${RING_RADIUS} 0 0 1 ${RING_RADIUS} ${RING_RADIUS}`;

export function ShadcnSpinner({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="spinner"
      aria-hidden="true"
      className={cn("ui-spinner-ring grid size-full", className)}
      {...props}
    >
      <svg
        className="size-full! fill-none stroke-current"
        aria-hidden="true"
        viewBox={`0 0 ${VIEW_SIZE} ${VIEW_SIZE}`}
        strokeWidth={RING_STROKE}
      >
        <circle className="opacity-20" cx={RING_CENTER} cy={RING_CENTER} r={RING_RADIUS} />
        <path d={ARC_PATH} strokeLinecap="round" />
      </svg>
    </span>
  );
}
