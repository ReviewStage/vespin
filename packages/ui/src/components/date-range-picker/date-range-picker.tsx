import {
  cappedRange,
  type DayRange,
  orderedRange,
  rangeThrough,
  sameRange,
  steppedRange,
} from "@repo/features/day-range";
import { formatDayRange } from "@repo/features/time-format";
import { useRef, useState } from "react";
import { BackIcon, ForwardIcon } from "../../icons/lucide-glyphs.js";
import { ReplayUnmask } from "../../session-replay-marks.js";
import {
  AnchoredPopover,
  POPOVER_ALIGN,
  POPOVER_WIDTH,
} from "../anchored-popover/anchored-popover.js";
import { BUTTON_SIZE, IconButton } from "../button/button.js";
import { Calendar } from "../calendar/calendar.js";
import { CHIP_LOOK, CHIP_WIDTH, Chip, ChipName } from "../chip/chip.js";
import { CHOICE_DENSITY, CHOICE_LOOK, ChoiceList } from "../choice-list/choice-list.js";
import { ALIGN, GAP, Inline, Stack } from "../layout/layout.js";
import { PopoverPanel } from "../popover-panel/popover-panel.js";
import { Tooltip } from "../tooltip/hint.js";

export interface DateRangePreset<Value extends string> {
  readonly value: Value;
  readonly label: string;
  readonly range: DayRange;
}

const WORDS = {
  PRESETS: "Presets",
  EARLIER: "Earlier",
  LATER: "Later",
  upTo: (days: number) => `Up to ${days} days`,
  pickEnd: (days: number) => `Pick the last day, up to ${days} days`,
} as const;

const NOTE = "ui-date-range-note m-0 text-caption text-muted-foreground";

function monthOf(day: string): string {
  return day.slice(0, 7);
}

export function DateRangePicker<Value extends string>({
  label,
  value,
  today,
  presets,
  maxDays,
  onChange,
}: {
  label: string;
  value: DayRange;
  today: string;
  presets: readonly DateRangePreset<Value>[];
  maxDays: number;
  onChange: (range: DayRange) => void;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(monthOf(value.to));
  const [pending, setPending] = useState<string | undefined>(undefined);
  const box = useRef<HTMLSpanElement>(null);
  const chip = useRef<HTMLButtonElement>(null);
  const preset = presets.find((each) => sameRange(each.range, value));
  const words = preset?.label ?? formatDayRange(value.from, value.to);

  const shut = () => {
    setOpen(false);
    setPending(undefined);
  };

  const close = () => {
    shut();
    chip.current?.focus();
  };

  const choose = (range: DayRange) => {
    close();
    onChange(range);
  };

  const pick = (day: string) => {
    if (pending === undefined) {
      setPending(day);

      return;
    }

    choose(cappedRange(orderedRange(pending, day), maxDays));
  };

  const toggle = () => {
    if (open) {
      shut();

      return;
    }

    setMonth(monthOf(value.to));
    setOpen(true);
  };

  return (
    <Inline gap={GAP.ICON} wrap={false}>
      <Tooltip label={WORDS.EARLIER}>
        <IconButton
          icon={<BackIcon />}
          label={WORDS.EARLIER}
          size={BUTTON_SIZE.COMPACT}
          onClick={() => onChange(steppedRange(value, -1))}
        />
      </Tooltip>
      <span className="ui-date-range-picker relative inline-flex min-w-0" ref={box}>
        <Chip
          ref={chip}
          look={CHIP_LOOK.FIELD}
          width={CHIP_WIDTH.AUTO}
          chevron
          aria-label={`${label}: ${formatDayRange(value.from, value.to)}`}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={toggle}
        >
          <ChipName>{words}</ChipName>
        </Chip>
        <AnchoredPopover open={open} align={POPOVER_ALIGN.END} width={POPOVER_WIDTH.FIT}>
          <PopoverPanel
            open={open}
            title={label}
            replayUnmasked
            onDismiss={close}
            onLeave={(left) => {
              if (!(left instanceof Node && box.current?.contains(left))) shut();
            }}
          >
            <ReplayUnmask>
              <Inline gap={GAP.BLOCK} align={ALIGN.START}>
                <ChoiceList
                  legend={WORDS.PRESETS}
                  options={presets.map((each) => ({ value: each.value, label: each.label }))}
                  value={preset === undefined ? [] : [preset.value]}
                  look={CHOICE_LOOK.ROWS}
                  density={CHOICE_DENSITY.COMPACT}
                  onChange={(chosen) => {
                    const picked = presets.find((each) => each.value === chosen[0]);

                    if (picked !== undefined) choose(picked.range);
                  }}
                />
                <Stack gap={GAP.TIGHT}>
                  <Calendar
                    month={month}
                    today={today}
                    start={pending ?? value.from}
                    end={pending === undefined ? value.to : undefined}
                    latest={today}
                    onPick={pick}
                    onShowMonth={setMonth}
                  />
                  <p className={NOTE} aria-live="polite">
                    {pending === undefined ? WORDS.upTo(maxDays) : WORDS.pickEnd(maxDays)}
                  </p>
                </Stack>
              </Inline>
            </ReplayUnmask>
          </PopoverPanel>
        </AnchoredPopover>
      </span>
      <Tooltip label={WORDS.LATER}>
        <IconButton
          icon={<ForwardIcon />}
          label={WORDS.LATER}
          size={BUTTON_SIZE.COMPACT}
          disabled={value.to >= today}
          onClick={() => onChange(rangeThrough(steppedRange(value, 1), today))}
        />
      </Tooltip>
    </Inline>
  );
}
