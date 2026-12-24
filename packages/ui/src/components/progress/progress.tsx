import { cn } from "../../cn.js";
import { Progress as ShadcnProgress } from "../../shadcn/progress.js";

export const PROGRESS_TONE = {
  WORKING: "working",
  ATTENTION: "attention",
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

function percentOf(value: number): number {
  if (!Number.isFinite(value)) return 0;

  return Math.min(100, Math.max(0, value));
}

export function Progress({
  value,
  label,
  tone = PROGRESS_TONE.WORKING,
  size = PROGRESS_SIZE.REGULAR,
  width = PROGRESS_WIDTH.METER,
  mark,
}: {
  value: number;
  label?: string | undefined;
  tone?: ProgressTone | undefined;
  size?: ProgressSize | undefined;
  width?: ProgressWidth | undefined;
  mark?: number | undefined;
}): React.JSX.Element {
  const percent = percentOf(value);

  const read =
    label === undefined
      ? ({
          "aria-hidden": true,
          role: undefined,
          "aria-valuemin": undefined,
          "aria-valuemax": undefined,
          "aria-valuenow": undefined,
          "aria-valuetext": undefined,
        } as const)
      : ({
          role: "progressbar",
          "aria-label": label,
          "aria-valuemin": 0,
          "aria-valuemax": 100,
          "aria-valuenow": Math.round(percent),
          "aria-valuetext": undefined,
        } as const);

  return (
    <ShadcnProgress
      value={percent}
      data-tone={tone}
      data-size={size}
      className={cn("relative", WIDTH_CLASS[width])}
      {...read}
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
