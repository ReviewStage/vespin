import { keepIdentity } from "@repo/wire";
import { Array as Arr } from "effect";
import {
  type ComponentType,
  type FocusEventHandler,
  type PointerEventHandler,
  type ReactElement,
  type ReactNode,
  type RefObject,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { cn } from "../../cn.js";
import { type CountPart, CountParts } from "../choice/count-part.js";
import {
  SEGMENT_KIND,
  SEGMENT_SIZE,
  SEGMENT_VARIANT,
  type SegmentCount,
  type SegmentElement,
  SegmentedControl,
  type SegmentSize,
  type SegmentVariant,
} from "../segmented-control/segmented-control.js";
import { Tooltip } from "../tooltip/hint.js";

export const CHOICE_BAR_LOOK = {
  SEGMENTED: "segmented",
  UNDERLINE: "underline",
} as const;

export type ChoiceBarLook = (typeof CHOICE_BAR_LOOK)[keyof typeof CHOICE_BAR_LOOK];

export const CHOICE_BAR_SIZE = {
  REGULAR: "regular",
  COMPACT: "compact",
} as const;

export type ChoiceBarSize = (typeof CHOICE_BAR_SIZE)[keyof typeof CHOICE_BAR_SIZE];

export const CHOICE_BAR_FOCUS = {
  ROVING: "roving",
  NONE: "none",
} as const;

export type ChoiceBarFocus = (typeof CHOICE_BAR_FOCUS)[keyof typeof CHOICE_BAR_FOCUS];

export const CHOICE_BAR_FOLD = {
  OWN: "own",
  TOGETHER: "together",
  CHOSEN_LAST: "chosen-last",
  WORDS: "words",
} as const;

export type ChoiceBarFold = (typeof CHOICE_BAR_FOLD)[keyof typeof CHOICE_BAR_FOLD];

export interface ChoicePanelIds {
  readonly tab: string;
  readonly panel: string;
}

export type ChoiceAppAttributes = { [attribute: `data-${string}`]: string | undefined };

const VARIANT = {
  [CHOICE_BAR_LOOK.SEGMENTED]: SEGMENT_VARIANT.TRAY,
  [CHOICE_BAR_LOOK.UNDERLINE]: SEGMENT_VARIANT.UNDERLINE,
} as const satisfies Record<ChoiceBarLook, SegmentVariant>;

const SIZE = {
  [CHOICE_BAR_SIZE.REGULAR]: SEGMENT_SIZE.MD,
  [CHOICE_BAR_SIZE.COMPACT]: SEGMENT_SIZE.SM,
} as const satisfies Record<ChoiceBarSize, SegmentSize>;

const UNDERLINE_SEAT =
  "flex flex-auto items-end self-stretch [.ui-collection-page-filters>&]:basis-full [.ui-pane-bar_&]:shadow-none [.ui-pane-bar>.ui-pane-bar-middle>&]:mt-[calc(-1*var(--ui-pane-bar-foot,var(--ui-tight-gap)))] [.ui-pane-bar>.ui-pane-bar-middle>&]:mb-[calc(-1*var(--ui-pane-bar-foot,var(--ui-tight-gap))-1px)]";

const FOLD_STEP = {
  NONE: "none",
  OTHERS: "others",
  ALL: "all",
} as const;

type FoldStep = (typeof FOLD_STEP)[keyof typeof FOLD_STEP];

const OTHER_NAME = ".ui-seg__opt:not([data-active]) .ui-seg__icon + .ui-seg__label";
const FOLDABLE_NAME = ".ui-seg__icon + .ui-seg__label";
const FOLDABLE_PART = ".ui-seg__icon ~ .ui-seg__count .ui-count-part[data-folds]";

const FOLDED_AT = {
  none: undefined,
  others: `${OTHER_NAME}, ${FOLDABLE_PART}`,
  all: `${FOLDABLE_NAME}, ${FOLDABLE_PART}`,
} as const satisfies Record<FoldStep, string | undefined>;

const OWN_FOLD_WIDTH = 520;

const UNFOLD_SLACK = 2;

export interface ChoiceItem<Value extends string> {
  readonly value: Value;
  readonly label: string;
  readonly icon?: ReactNode;
  readonly mark?: ReactNode;
  readonly count?: string | readonly CountPart[] | undefined;
  readonly hint?: string | undefined;
  readonly disabled?: boolean | undefined;
  readonly replayMasked?: boolean | undefined;
}

interface ChoiceBarHintProps {
  "aria-describedby"?: string | undefined;
  onPointerEnter?: PointerEventHandler<HTMLElement> | undefined;
  onPointerLeave?: PointerEventHandler<HTMLElement> | undefined;
  onPointerDown?: PointerEventHandler<HTMLElement> | undefined;
  onFocus?: FocusEventHandler<HTMLElement> | undefined;
  onBlur?: FocusEventHandler<HTMLElement> | undefined;
}

export type ChoiceBarHint = ComponentType<{
  label: string | undefined;
  children: ReactElement<ChoiceBarHintProps>;
}>;

interface ChoiceBarBase<Value extends string> {
  label: string;
  items: readonly ChoiceItem<Value>[];
  value: Value | undefined;
  look: ChoiceBarLook;
  size?: ChoiceBarSize | undefined;
  panels?: ((value: Value) => ChoicePanelIds) | undefined;
  focus?: ChoiceBarFocus | undefined;
  fold?: ChoiceBarFold | undefined;
  stretch?: boolean | undefined;
  hint?: ChoiceBarHint | undefined;
  disabled?: boolean | undefined;
}

interface ChoiceBarFixed<Value extends string> extends ChoiceBarBase<Value> {
  clearable?: false | undefined;
  onChange: (value: Value) => void;
}

interface ChoiceBarClearable<Value extends string> extends ChoiceBarBase<Value> {
  clearable: boolean;
  onChange: (value: Value | undefined) => void;
}

export type ChoiceBarProps<Value extends string> = (
  | ChoiceBarFixed<Value>
  | ChoiceBarClearable<Value>
) &
  ChoiceAppAttributes;

function isParts(count: string | readonly CountPart[]): count is readonly CountPart[] {
  return Arr.isArray(count);
}

function countOf(count: ChoiceItem<string>["count"]): SegmentCount | undefined {
  if (count === undefined) return undefined;
  const parts = isParts(count) ? count : [{ text: count }];

  return { text: parts.map((part) => part.text).join(" "), drawn: <CountParts parts={parts} /> };
}

function optionsWidth(bar: HTMLElement): number {
  const last = [...bar.querySelectorAll<HTMLElement>(".ui-seg__opt")].at(-1);

  return last === undefined ? 0 : last.offsetLeft + last.offsetWidth;
}

function namesRoom(bar: HTMLElement, selector: string | undefined): number {
  if (selector === undefined) return 0;
  let room = 0;

  for (const folded of bar.querySelectorAll<HTMLElement>(selector)) {
    const row = folded.parentElement;
    const gap = row === null ? 0 : Number.parseFloat(getComputedStyle(row).columnGap) || 0;
    room += folded.scrollWidth + gap;
  }

  return room;
}

function fits(needs: number, width: number, unfolding: boolean): boolean {
  return needs <= width - (unfolding ? UNFOLD_SLACK : 0);
}

function foldAt(bar: HTMLElement, fold: ChoiceBarFold, step: FoldStep, chosen: boolean): FoldStep {
  const width = bar.clientWidth;

  if (width === 0) return step;

  if (fold === CHOICE_BAR_FOLD.OWN) {
    return chosen && width < OWN_FOLD_WIDTH ? FOLD_STEP.OTHERS : FOLD_STEP.NONE;
  }

  const whole = optionsWidth(bar) + namesRoom(bar, FOLDED_AT[step]);

  if (fits(whole, width, step !== FOLD_STEP.NONE)) return FOLD_STEP.NONE;
  const others = whole - namesRoom(bar, FOLDED_AT.others);

  return fold === CHOICE_BAR_FOLD.CHOSEN_LAST && fits(others, width, step === FOLD_STEP.ALL)
    ? FOLD_STEP.OTHERS
    : FOLD_STEP.ALL;
}

interface OptionsNamed {
  readonly size: ChoiceBarSize;
  readonly chosen: string | undefined;
  readonly options: readonly {
    readonly value: string;
    readonly glyph: boolean;
    readonly label: string;
    readonly count: string | undefined;
  }[];
}

function useKept<Value>(next: Value): Value {
  const [held, setHeld] = useState(next);
  const kept = keepIdentity(held, next);

  if (kept !== held) setHeld(kept);

  return kept;
}

function useFold(
  on: boolean,
  fold: ChoiceBarFold,
  bar: RefObject<HTMLDivElement | null>,
  named: OptionsNamed,
): FoldStep {
  const [step, setStep] = useState<FoldStep>(FOLD_STEP.NONE);
  const chosen = named.chosen !== undefined;

  const measure = useCallback(() => {
    if (on && bar.current !== null) setStep(foldAt(bar.current, fold, step, chosen));
  }, [on, fold, bar, step, chosen]);

  useLayoutEffect(measure, [measure, named]);
  useLayoutEffect(() => {
    const element = bar.current;

    if (!on || element === null || !("ResizeObserver" in globalThis)) return undefined;
    const resized = new ResizeObserver(measure);

    for (const each of [element, ...element.querySelectorAll(".ui-seg__opt")]) {
      resized.observe(each);
    }

    return () => resized.disconnect();
  }, [on, bar, measure, named]);

  return on ? step : FOLD_STEP.NONE;
}

export function ChoiceBar<Value extends string>(props: ChoiceBarProps<Value>): React.JSX.Element {
  const {
    label,
    items,
    value,
    look,
    size = CHOICE_BAR_SIZE.REGULAR,
    panels,
    focus = CHOICE_BAR_FOCUS.ROVING,
    fold = CHOICE_BAR_FOLD.OWN,
    stretch = false,
    hint: Hint = Tooltip,
    disabled = false,
    clearable: _,
    onChange: __,
    ...appAttributes
  } = props;

  const bar = useRef<HTMLDivElement>(null);
  const underline = look === CHOICE_BAR_LOOK.UNDERLINE;
  const words = fold === CHOICE_BAR_FOLD.WORDS;
  const folds = !words && (underline || fold !== CHOICE_BAR_FOLD.OWN);

  const options = items.map((item) => {
    const ids = panels?.(item.value);

    return {
      value: item.value,
      label: item.label,
      icon: words ? undefined : item.icon,
      mark: item.mark,
      count: countOf(item.count),
      disabled: item.disabled,
      replayMasked: item.replayMasked,
      id: ids?.tab,
      controls: ids?.panel,
    };
  });

  const named = useKept<OptionsNamed>({
    size,
    chosen: value,
    options: options.map((option) => ({
      value: option.value,
      glyph: option.icon !== undefined,
      label: option.label,
      count: option.count?.text,
    })),
  });

  const step = useFold(folds, fold, bar, named);

  const hinted = (each: Value, option: SegmentElement) => {
    const item = items.find((candidate) => candidate.value === each);
    const foldable = folds && item?.icon !== undefined;

    if (item === undefined || (item.hint === undefined && !foldable)) return option;

    const folded =
      foldable && (step === FOLD_STEP.ALL || (step === FOLD_STEP.OTHERS && each !== value));

    return (
      <Hint key={each} label={item.hint ?? (folded ? item.label : undefined)}>
        {option}
      </Hint>
    );
  };

  return (
    <SegmentedControl<Value>
      {...appAttributes}
      ref={bar}
      label={label}
      options={options}
      value={value}
      onChange={(next) => props.onChange(next)}
      onClear={props.clearable === true ? () => props.onChange(undefined) : undefined}
      size={SIZE[size]}
      variant={VARIANT[look]}
      kind={panels === undefined ? SEGMENT_KIND.RADIO : SEGMENT_KIND.TABS}
      fullWidth={stretch && !underline}
      focusable={focus === CHOICE_BAR_FOCUS.ROVING}
      disabled={disabled}
      folded={step === FOLD_STEP.NONE ? undefined : step}
      frame={hinted}
      className={cn(underline && UNDERLINE_SEAT)}
    />
  );
}
