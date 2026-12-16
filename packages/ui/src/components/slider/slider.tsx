import { Predicate } from "effect";
import { cn } from "../../cn.js";
import { Slider as ShadcnSlider } from "../../shadcn/slider.js";
import { Tooltip } from "../tooltip/hint.js";

export const SLIDER_LENGTH = {
  COMFORTABLE: "comfortable",
  FILL: "fill",
} as const;

export type SliderLength = (typeof SLIDER_LENGTH)[keyof typeof SLIDER_LENGTH];

const LENGTH = {
  comfortable: "data-horizontal:w-[min(320px,100%)]",
  fill: "flex-[1_1_auto] data-horizontal:w-auto min-w-0",
} as const satisfies Record<SliderLength, string>;

export const SLIDER_LOOK = {
  TRACK: "track",
  BARE: "bare",
  SEGMENTED: "segmented",
} as const;

export type SliderLook = (typeof SLIDER_LOOK)[keyof typeof SLIDER_LOOK];

export interface SliderSegment {
  readonly label: string;
  readonly start: number;
  readonly end: number;
  readonly valueText?: string | undefined;
  readonly note?: string | undefined;
}

const LOOK = {
  track: "",
  bare: "absolute inset-0 [&>*]:h-full [&_[data-slot=slider-track]]:bg-transparent [&_[data-slot=slider-range]]:bg-transparent [&_[data-slot=slider-thumb]]:bg-transparent [&_[data-slot=slider-thumb]]:shadow-none",
  segmented: "",
} as const satisfies Record<SliderLook, string>;

function segmentFill(value: number, start: number, end: number): number {
  const span = end - start;

  if (span <= 0) return value >= start ? 1 : 0;

  return Math.min(1, Math.max(0, (value - start) / span));
}

function segmentTooltip(segment: SliderSegment): string {
  return [segment.label, segment.valueText, segment.note]
    .filter((part) => part !== undefined)
    .join(" · ");
}

function SegmentedSlider({
  value,
  onChange,
  label,
  length,
  segments,
}: {
  value: number;
  onChange: (value: number) => void;
  label: string;
  length: SliderLength;
  segments: readonly SliderSegment[];
}): React.JSX.Element {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a segmented scrubber is a strip of chapter jumps, not a form's fieldset.
    <span
      role="group"
      aria-label={label}
      className={cn(
        "ui-slider ui-slider-segmented flex h-ui-16 items-center gap-ui-2",
        LENGTH[length],
      )}
      data-length={length}
      data-look={SLIDER_LOOK.SEGMENTED}
      data-orientation="horizontal"
    >
      {segments.map((segment, index) => {
        const span = Math.max(segment.end - segment.start, 0);
        const played = segmentFill(value, segment.start, segment.end);
        const hint = segmentTooltip(segment);

        return (
          <Tooltip key={`${String(index)}-${segment.label}`} label={hint}>
            <button
              type="button"
              className="ui-slider-segment group/segment relative flex h-full min-w-ui-4 basis-0 cursor-press items-center border-0 bg-transparent p-0 focus-visible:outline-none"
              style={{ flexGrow: span > 0 ? span : 1 }}
              aria-label={hint}
              onClick={() => onChange(segment.start)}
            >
              <span className="ui-slider-segment-track relative block h-ui-4 w-full overflow-hidden rounded-ui-full transition-transform duration-(--ui-duration-fast) ease-spring-fast group-hover/segment:scale-y-150">
                <span
                  className="ui-slider-segment-fill block h-full"
                  style={{ width: `${String(played * 100)}%` }}
                />
              </span>
            </button>
          </Tooltip>
        );
      })}
    </span>
  );
}

export function Slider({
  value,
  onChange,
  label,
  min = 0,
  max = 100,
  step,
  length = SLIDER_LENGTH.COMFORTABLE,
  look = SLIDER_LOOK.TRACK,
  segments,
  valueText,
}: {
  value: number;
  onChange: (value: number) => void;
  label: string;
  min?: number | undefined;
  max?: number | undefined;
  step?: number | undefined;
  length?: SliderLength | undefined;
  look?: SliderLook | undefined;
  segments?: readonly SliderSegment[] | undefined;
  valueText?: string | undefined;
}): React.JSX.Element {
  if (look === SLIDER_LOOK.SEGMENTED && segments !== undefined && segments.length > 0) {
    return (
      <SegmentedSlider
        value={value}
        onChange={onChange}
        label={label}
        length={length}
        segments={segments}
      />
    );
  }

  return (
    <ShadcnSlider
      className={cn("ui-slider", LENGTH[length], LOOK[look])}
      data-length={length}
      min={min}
      max={max}
      step={step}
      value={value}
      thumbLabel={label}
      thumbValueText={valueText}
      onValueChange={(next) => onChange(Predicate.isNumber(next) ? next : (next[0] ?? min))}
    />
  );
}
