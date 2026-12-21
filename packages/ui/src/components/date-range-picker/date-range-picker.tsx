import {
  cappedRange,
  type DayRange,
  orderedRange,
  rangeThrough,
  sameRange,
  steppedRange,
} from "@repo/features/day-range";
import { formatDayRange } from "@repo/features/time-format";
import { type ReactNode, useRef, useState } from "react";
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
  PICK_LAST: "Pick the last day",
  EARLIER: "Earlier",
  LATER: "Later",
  upTo: (days: number) => `Up to ${days} days`,
  pickEnd: (days: number) => `Pick the last day, up to ${days} days`,
} as const;

const NOTE = "ui-date-range-note m-0 text-caption text-muted-foreground";

function monthOf(day: string): string {
  return day.slice(0, 7);
}

interface RangeChoice<Value extends string> {
  readonly label: string;
  readonly value: DayRange | undefined;
  readonly today: string;
  readonly presets: readonly DateRangePreset<Value>[];
  readonly maxDays: number | undefined;
  readonly cleared: { readonly value: Value; readonly label: string } | undefined;
}

function useRangeChoice<Value extends string>(
  choice: RangeChoice<Value>,
  onChange: (range: DayRange | undefined) => void,
) {
  const [open, setOpen] = useState(false);
  const landing = choice.value?.to ?? choice.today;
  const [month, setMonth] = useState(monthOf(landing));
  const [pending, setPending] = useState<string | undefined>(undefined);
  const box = useRef<HTMLSpanElement>(null);
  const chip = useRef<HTMLButtonElement>(null);

  const shut = () => {
    setOpen(false);
    setPending(undefined);
  };

  const close = () => {
    shut();
    chip.current?.focus();
  };

  const choose = (range: DayRange | undefined) => {
    close();
    onChange(range);
  };

  const pick = (day: string) => {
    if (pending === undefined) {
      setPending(day);

      return;
    }

    const ordered = orderedRange(pending, day);

    choose(choice.maxDays === undefined ? ordered : cappedRange(ordered, choice.maxDays));
  };

  const toggle = () => {
    if (open) {
      shut();

      return;
    }

    setMonth(monthOf(landing));
    setOpen(true);
  };

  return { open, month, setMonth, pending, box, chip, shut, close, choose, pick, toggle };
}

type RangeChoiceState = ReturnType<typeof useRangeChoice>;

function rangeNote(maxDays: number | undefined, pending: string | undefined): string | undefined {
  if (maxDays === undefined) return pending === undefined ? undefined : WORDS.PICK_LAST;

  return pending === undefined ? WORDS.upTo(maxDays) : WORDS.pickEnd(maxDays);
}

function RangePopover<Value extends string>({
  choice,
  state,
}: {
  choice: RangeChoice<Value>;
  state: RangeChoiceState;
}): React.JSX.Element {
  const { value, today, presets, cleared } = choice;

  const preset =
    value === undefined ? undefined : presets.find((each) => sameRange(each.range, value));

  const note = rangeNote(choice.maxDays, state.pending);

  const options = [
    ...(cleared === undefined ? [] : [{ value: cleared.value, label: cleared.label }]),
    ...presets.map((each) => ({ value: each.value, label: each.label })),
  ];

  const chosen = value === undefined ? cleared?.value : preset?.value;

  return (
    <AnchoredPopover open={state.open} align={POPOVER_ALIGN.END} width={POPOVER_WIDTH.FIT}>
      <PopoverPanel
        open={state.open}
        title={choice.label}
        replayUnmasked
        onDismiss={state.close}
        onLeave={(left) => {
          if (!(left instanceof Node && state.box.current?.contains(left))) state.shut();
        }}
      >
        <ReplayUnmask>
          <Inline gap={GAP.BLOCK} align={ALIGN.START}>
            <ChoiceList
              legend={WORDS.PRESETS}
              options={options}
              value={chosen === undefined ? [] : [chosen]}
              look={CHOICE_LOOK.ROWS}
              density={CHOICE_DENSITY.COMPACT}
              onChange={(picked) => {
                if (cleared !== undefined && picked[0] === cleared.value) {
                  state.choose(undefined);

                  return;
                }

                const named = presets.find((each) => each.value === picked[0]);

                if (named !== undefined) state.choose(named.range);
              }}
            />
            <Stack gap={GAP.TIGHT}>
              <Calendar
                month={state.month}
                today={today}
                start={state.pending ?? value?.from}
                end={state.pending === undefined ? value?.to : undefined}
                latest={today}
                onPick={state.pick}
                onShowMonth={state.setMonth}
              />
              {note === undefined ? null : (
                <p className={NOTE} aria-live="polite">
                  {note}
                </p>
              )}
            </Stack>
          </Inline>
        </ReplayUnmask>
      </PopoverPanel>
    </AnchoredPopover>
  );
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
  const choice = { label, value, today, presets, maxDays, cleared: undefined };

  const state = useRangeChoice(choice, (range) => {
    if (range !== undefined) onChange(range);
  });

  const preset = presets.find((each) => sameRange(each.range, value));
  const words = preset?.label ?? formatDayRange(value.from, value.to);

  return (
    <Inline gap={GAP.ICON} wrap={false}>
      <Tooltip label={WORDS.EARLIER} fixedCopy>
        <IconButton
          icon={<BackIcon />}
          label={WORDS.EARLIER}
          size={BUTTON_SIZE.COMPACT}
          onClick={() => onChange(steppedRange(value, -1))}
        />
      </Tooltip>
      <span className="ui-date-range-picker relative inline-flex min-w-0" ref={state.box}>
        <Chip
          ref={state.chip}
          look={CHIP_LOOK.FIELD}
          width={CHIP_WIDTH.AUTO}
          chevron
          aria-label={`${label}: ${formatDayRange(value.from, value.to)}`}
          aria-haspopup="dialog"
          aria-expanded={state.open}
          onClick={state.toggle}
        >
          <ChipName>{words}</ChipName>
        </Chip>
        <RangePopover choice={choice} state={state} />
      </span>
      <Tooltip label={WORDS.LATER} fixedCopy>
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

export function DateRangeChip<Value extends string>({
  label,
  words,
  value,
  today,
  presets,
  cleared,
  glyph,
  onChange,
}: {
  label: string;
  words: string;
  value: DayRange | undefined;
  today: string;
  presets: readonly DateRangePreset<Value>[];
  cleared: { readonly value: Value; readonly label: string };
  glyph?: ReactNode;
  onChange: (range: DayRange | undefined) => void;
}): React.JSX.Element {
  const choice = { label, value, today, presets, maxDays: undefined, cleared };
  const state = useRangeChoice(choice, onChange);

  return (
    <span className="ui-date-range-chip relative inline-flex min-w-0" ref={state.box}>
      <Chip
        ref={state.chip}
        look={CHIP_LOOK.FILTER}
        lit={value !== undefined}
        width={CHIP_WIDTH.AUTO}
        chevron
        aria-label={`${label}: ${words}`}
        aria-haspopup="dialog"
        aria-expanded={state.open}
        onClick={state.toggle}
      >
        {glyph}
        <ChipName>{words}</ChipName>
      </Chip>
      <RangePopover choice={choice} state={state} />
    </span>
  );
}
