import { cn } from "../../cn.js";
import { Progress as ShadcnProgress } from "../../shadcn/progress.js";

export const PROGRESS_TONE = {
  WORKING: "working",
  MUTED: "muted",
  ATTENTION: "attention",
  DANGER: "danger",
} as const;

export type ProgressTone = (typeof PROGRESS_TONE)[keyof typeof PROGRESS_TONE];

export const PROGRESS_SIZE = {
  REGULAR: "regular",
  THIN: "thin",
} as const;

export type ProgressSize = (typeof PROGRESS_SIZE)[keyof typeof PROGRESS_SIZE];

export const PROGRESS_WIDTH = {
  METER: "meter",
  FILL: "fill",
} as const;

export type ProgressWidth = (typeof PROGRESS_WIDTH)[keyof typeof PROGRESS_WIDTH];

const WIDTH_CLASS = {
  [PROGRESS_WIDTH.METER]: undefined,
  [PROGRESS_WIDTH.FILL]: "max-w-none",
} as const satisfies Record<ProgressWidth, string | undefined>;

const UNREAD = {
  "aria-hidden": true,
  role: undefined,
  "aria-valuemin": undefined,
  "aria-valuemax": undefined,
  "aria-valuenow": undefined,
  "aria-valuetext": undefined,
} as const;

function percentOf(value: number): number {
  if (!Number.isFinite(value)) return 0;

  return Math.min(100, Math.max(0, value));
}

export function Progress({
  value,
  tone = PROGRESS_TONE.WORKING,
  size = PROGRESS_SIZE.REGULAR,
  width = PROGRESS_WIDTH.METER,
  mark,
  label,
}: {
  value: number;
  tone?: ProgressTone | undefined;
  size?: ProgressSize | undefined;
  width?: ProgressWidth | undefined;
  mark?: number | undefined;
  label?: string | undefined;
}): React.JSX.Element {
  const percent = percentOf(value);

  return (
    <ShadcnProgress
      value={percent}
      data-tone={tone}
      data-size={size}
      className={cn("relative", WIDTH_CLASS[width])}
      {...(label === undefined ? UNREAD : { "aria-label": label })}
    >
      {mark === undefined ? null : (
        <span
          className="ui-progress-mark pointer-events-none absolute top-1/2 z-1 h-progress-mark w-progress-mark-width -translate-1/2 rounded-full bg-muted-foreground"
          style={{ left: `${String(percentOf(mark))}%` }}
          aria-hidden="true"
        />
      )}
    </ShadcnProgress>
  );
}
