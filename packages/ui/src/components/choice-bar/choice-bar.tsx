import { Toggle as TogglePrimitive } from "@base-ui/react/toggle";
import { ToggleGroup as ToggleGroupPrimitive } from "@base-ui/react/toggle-group";
import { keepIdentity } from "@repo/wire";
import { Array as Arr } from "effect";
import {
  type ButtonHTMLAttributes,
  type ComponentType,
  type FocusEventHandler,
  type PointerEventHandler,
  type ReactElement,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { cn } from "../../cn.js";
import { ChevronRightIcon } from "../../icons/lucide-glyphs.js";
import { joinRefs } from "../../join-refs.js";
import { ReplayWords } from "../../session-replay-marks.js";
import { type CountPart, CountParts } from "../choice/count-part.js";
import {
  ROVING_ORIENTATION,
  ROVING_STOP,
  type RovingBox,
  rovingItem,
  useRovingKeys,
} from "../roving-keys/roving-keys.js";
import { SCROLL_AXIS } from "../scroll-area/scroll-area.js";
import { Tooltip } from "../tooltip/hint.js";
import { useChoiceDrag } from "./use-choice-drag.js";
import { useChoiceMorph } from "./use-choice-morph.js";

const CHOICE_ROLE = {
  TAB: "tab",
  RADIO: "radio",
} as const;

type ChoiceRole = (typeof CHOICE_ROLE)[keyof typeof CHOICE_ROLE];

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

const THUMB = {
  PLACED: "placed",
  SLIDING: "sliding",
} as const;

const THUMB_TOWARD = {
  START: "start",
  END: "end",
} as const;

const THUMB_ELEMENT = ":scope > .ui-choice-bar-thumb";

const FOLDABLE_NAME = ".ui-choice-bar-icon + .ui-choice-bar-label";

const OTHER_NAME = `.ui-choice-bar-option:not([aria-selected="true"], [aria-checked="true"]) > ${FOLDABLE_NAME}`;

const FOLDABLE_PART = ".ui-choice-bar-option:has(> .ui-choice-bar-icon) .ui-count-part[data-folds]";

const NAME_FOLD = "--ui-choice-bar-name";
const NAME_FOLDED = "folded";

const NONE_FOLDED: ReadonlySet<string> = new Set();

const FOLD_STEP = {
  NONE: "none",
  OTHERS: "others",
  ALL: "all",
} as const;

type FoldStep = (typeof FOLD_STEP)[keyof typeof FOLD_STEP];

const FOLDED_AT = {
  none: undefined,
  others: `${OTHER_NAME}, ${FOLDABLE_PART}`,
  all: `${FOLDABLE_NAME}, ${FOLDABLE_PART}`,
} as const satisfies Record<FoldStep, string | undefined>;

const CHOSEN = ':scope > [aria-selected="true"], :scope > [aria-checked="true"]';

const BAR =
  "ui-choice-bar ui-scroll-area relative items-center flex-nowrap min-w-0 max-w-full [scrollbar-width:none]";

const WORDS_FRAME =
  "ui-choice-bar-frame relative flex min-w-0 max-w-full self-stretch items-center pe-control-icon [.ui-pane-bar-middle>&]:flex-1 [.ui-pane-bar>.ui-pane-bar-middle>&]:mt-[calc(-1*var(--ui-pane-bar-foot,var(--ui-tight-gap)))] [.ui-pane-bar>.ui-pane-bar-middle>&]:mb-[calc(-1*var(--ui-pane-bar-foot,var(--ui-tight-gap))-1px)]";

const WORDS_BAR = "[.ui-choice-bar-frame>&]:flex-1";

const WORDS_MORE =
  "ui-choice-bar-more absolute inset-y-0 end-0 flex items-center pointer-events-none text-muted-foreground [&>svg]:size-control-icon";

const BAR_LOOK = {
  underline:
    "flex flex-auto [.ui-collection-page-filters>&]:basis-full self-stretch items-stretch @container/ui-choice-bar shadow-[inset_0_-1px_0_var(--ui-color-border)] [.ui-pane-bar_&]:shadow-none [.ui-pane-bar>.ui-pane-bar-middle>&]:mt-[calc(-1*var(--ui-pane-bar-foot,var(--ui-tight-gap)))] [.ui-pane-bar>.ui-pane-bar-middle>&]:mb-[calc(-1*var(--ui-pane-bar-foot,var(--ui-tight-gap))-1px)]",
  segmented: "inline-flex p-0 rounded-choice-tray bg-choice-tray bg-clip-content",
} as const satisfies Record<ChoiceBarLook, string>;

const SEGMENTED_REACH = {
  regular:
    "pointer-coarse:py-choice-reach pointer-coarse:-my-choice-reach pointer-coarse:rounded-choice-trough",
  compact:
    "pointer-coarse:py-choice-reach-compact pointer-coarse:-my-choice-reach-compact pointer-coarse:rounded-choice-trough-compact",
} as const satisfies Record<ChoiceBarSize, string>;

const UNDERLINE_GAP = {
  regular: "gap-5",
  compact: "gap-4",
} as const satisfies Record<ChoiceBarSize, string>;

const SEGMENTED_WIDTH = {
  hug: "flex-initial w-fit",
  stretch: "flex-auto w-auto",
} as const;

const TIGHT_BAR = "fold-tight:data-[fold]:gap-2";

const TIGHT_OPTION = "fold-tight:[[data-fold]_&]:gap-1";

const OPTION = cn(
  "ui-choice-bar-option relative inline-flex items-center justify-center m-0 [border:0] [background:none]",
  "outline-offset-[var(--ui-focus-ring-inset)] text-choice-soft font-ui font-label whitespace-nowrap",
  "[transition:color_var(--ui-choice-ease)_var(--ui-motion-exit)]",
  "cursor-press select-none disabled:cursor-default disabled:opacity-disabled",
  "not-aria-selected:not-aria-checked:not-disabled:hover:text-choice-ink aria-selected:text-foreground aria-checked:text-foreground",
  "pointer-coarse:before:absolute pointer-coarse:before:inset-x-0 pointer-coarse:before:top-1/2 pointer-coarse:before:h-[max(100%,var(--ui-touch-target))] pointer-coarse:before:[transform:translateY(-50%)] pointer-coarse:before:content-['']",
);

const OPTION_LOOK = {
  segmented: {
    regular: "h-choice-segment py-0 px-3 gap-icon-gap-regular text-label",
    compact: "h-choice-segment-compact py-0 px-2.5 gap-icon-gap-regular text-caption",
  },
  underline: {
    regular:
      "h-auto min-h-choice-fill [.ui-pane-bar_&]:min-h-control self-stretch py-0 px-0.5 gap-icon-gap-regular text-label",
    compact:
      "h-auto min-h-choice-fill-compact self-stretch py-0 px-0.5 gap-icon-gap-regular text-caption",
  },
} as const satisfies Record<ChoiceBarLook, Record<ChoiceBarSize, string>>;

const OPTION_LOOK_STATE = {
  segmented:
    "my-choice-inset first-of-type:ms-choice-inset last-of-type:me-choice-inset aria-selected:touch-pan-y aria-checked:touch-pan-y rounded-choice-segment",
  underline: "rounded-none",
} as const satisfies Record<ChoiceBarLook, string>;

const OPTION_FLEX = {
  own: "flex-none",
  shared: "flex-[1_1_0]",
} as const;

const THUMB_BOX =
  "ui-choice-bar-thumb absolute top-0 left-0 hidden [[data-thumb]_&]:block pointer-events-none";

const THUMB_LOOK = {
  underline:
    "after:absolute after:inset-x-0 after:bottom-[calc(-1*var(--ui-tabs-underline-drop,0px))] after:h-ui-2 after:rounded-t-(--ui-space-2) after:bg-foreground after:content-['']",
  segmented: "bg-choice-thumb [box-shadow:var(--ui-shadow-thumb)]",
} as const satisfies Record<ChoiceBarLook, string>;

const ICON =
  "ui-choice-bar-icon inline-flex [--ui-glyph-size:var(--ui-control-icon)] [&>svg]:size-control-icon";

const COUNT =
  "ui-choice-bar-count inline-flex items-center justify-center gap-1 rounded-ui-full bg-fill-strong text-choice-ink text-choice-count tabular-nums font-ui-semibold";

const COUNT_SIZE = {
  regular: "h-4.5 min-w-4.5 px-1.25",
  compact: "h-4 min-w-4 px-1",
} as const satisfies Record<ChoiceBarSize, string>;

const UNAVAILABLE = "opacity-disabled [&>.ui-choice-bar-option]:opacity-100";

interface ThumbBox {
  readonly start: number;
  readonly end: number;
  readonly width: number;
  readonly top: number;
  readonly height: number;
}

const THUMB_SIDES = [
  "start",
  "end",
  "width",
  "top",
  "height",
] as const satisfies readonly (keyof ThumbBox)[];

function thumbAt(thumb: HTMLElement, side: keyof ThumbBox): number {
  return Number(thumb.style.getPropertyValue(`--ui-choice-bar-thumb-${side}`));
}

function gliding(thumb: HTMLElement): boolean {
  return thumb
    .getAnimations()
    .some(
      (each) =>
        each instanceof CSSTransition &&
        each.transitionProperty.startsWith("--ui-choice-bar-thumb-") &&
        each.transitionProperty !== "--ui-choice-bar-thumb-press",
    );
}

function wordsInset(bar: HTMLElement, option: HTMLElement): number {
  if (bar.dataset.look !== CHOICE_BAR_LOOK.UNDERLINE) return 0;

  return Number.parseFloat(getComputedStyle(option).paddingInlineStart) || 0;
}

const THUMB_MOVE = {
  CHOICE: "choice",
  WORDS: "words",
  RESIZE: "resize",
} as const;

type ThumbMove = (typeof THUMB_MOVE)[keyof typeof THUMB_MOVE];

function placeThumb(bar: HTMLElement, by: ThumbMove): void {
  const chosen = bar.querySelector<HTMLElement>(CHOSEN);
  const thumb = bar.querySelector<HTMLElement>(THUMB_ELEMENT);

  if (chosen === null || thumb === null || chosen.offsetWidth === 0) {
    bar.removeAttribute("data-thumb");

    return;
  }

  const inset = wordsInset(bar, chosen);

  const box = {
    start: chosen.offsetLeft + inset,
    end: chosen.offsetLeft + chosen.offsetWidth - inset,
    width: chosen.offsetWidth - 2 * inset,
    top: chosen.offsetTop,
    height: chosen.offsetHeight,
  };

  const shown = bar.hasAttribute("data-thumb");

  if (shown && THUMB_SIDES.every((side) => thumbAt(thumb, side) === box[side])) return;

  if (by === THUMB_MOVE.CHOICE) {
    thumb.dataset.toward =
      box.start < thumbAt(thumb, "start") ? THUMB_TOWARD.START : THUMB_TOWARD.END;
  } else if (by === THUMB_MOVE.WORDS) {
    delete thumb.dataset.toward;
  }

  const slide = by !== THUMB_MOVE.RESIZE;

  bar.setAttribute("data-thumb", shown && (slide || gliding(thumb)) ? THUMB.SLIDING : THUMB.PLACED);

  for (const side of THUMB_SIDES) {
    thumb.style.setProperty(`--ui-choice-bar-thumb-${side}`, String(box[side]));
  }
}

function revealChosen(bar: HTMLElement): void {
  const chosen = bar.querySelector<HTMLElement>(CHOSEN);

  if (chosen === null || bar.scrollWidth <= bar.clientWidth) return;
  const start = chosen.offsetLeft;
  const end = chosen.offsetLeft + chosen.offsetWidth - bar.clientWidth;

  if (start < bar.scrollLeft) bar.scrollLeft = start;
  else if (end > bar.scrollLeft) bar.scrollLeft = end;
}

function useThumb(chosen: string | undefined, placed: OptionsPlaced, words: string) {
  const bar = useRef<HTMLDivElement | null>(null);
  const placedOn = useRef(chosen);
  useLayoutEffect(() => {
    const move = placedOn.current === chosen ? THUMB_MOVE.WORDS : THUMB_MOVE.CHOICE;
    placedOn.current = chosen;

    if (bar.current !== null) placeThumb(bar.current, move);
  }, [chosen, placed, words]);
  useLayoutEffect(() => {
    if (bar.current !== null) revealChosen(bar.current);
  }, [chosen, placed]);

  const optionRef = useCallback((element: HTMLElement | null) => {
    if (element === null || !("ResizeObserver" in globalThis)) return undefined;

    const resized = new ResizeObserver(() => {
      if (bar.current !== null) placeThumb(bar.current, THUMB_MOVE.RESIZE);
    });

    resized.observe(element);

    return () => resized.disconnect();
  }, []);

  const barRef = useCallback(
    (element: HTMLDivElement | null) => {
      bar.current = element;
      const unwatch = optionRef(element);

      return () => {
        bar.current = null;
        unwatch?.();
      };
    },
    [optionRef],
  );

  return { bar, barRef, optionRef };
}

function optionsWidth(bar: HTMLElement): number {
  const options = bar.querySelectorAll<HTMLElement>(".ui-choice-bar-option");
  const last = options[options.length - 1];

  if (last === undefined) return 0;
  const inset = Number.parseFloat(getComputedStyle(bar).paddingInlineEnd) || 0;

  return last.offsetLeft + last.offsetWidth + inset;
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

const UNFOLD_SLACK = 2;

function fits(needs: number, width: number, unfolding: boolean): boolean {
  return needs <= width - (unfolding ? UNFOLD_SLACK : 0);
}

function useMeasuredFold(
  on: boolean,
  inSteps: boolean,
  bar: React.RefObject<HTMLDivElement | null>,
  named: OptionsNamed | undefined,
): FoldStep {
  const [step, setStep] = useState<FoldStep>(FOLD_STEP.NONE);

  const measure = useCallback(() => {
    const element = bar.current;

    if (!on || element === null) return;
    const width = element.clientWidth;
    const whole = optionsWidth(element) + namesRoom(element, FOLDED_AT[step]);
    const others = whole - namesRoom(element, FOLDED_AT.others);
    setStep(
      fits(whole, width, step !== FOLD_STEP.NONE)
        ? FOLD_STEP.NONE
        : inSteps && fits(others, width, step === FOLD_STEP.ALL)
          ? FOLD_STEP.OTHERS
          : FOLD_STEP.ALL,
    );
  }, [on, inSteps, bar, step]);

  useLayoutEffect(measure, [measure, named]);
  useLayoutEffect(() => {
    const element = bar.current;

    if (!on || element === null || !("ResizeObserver" in globalThis)) return undefined;
    const resized = new ResizeObserver(measure);
    resized.observe(element);

    for (const option of element.children) resized.observe(option);

    return () => resized.disconnect();
  }, [on, bar, measure, named]);

  return on ? step : FOLD_STEP.NONE;
}

function foldedAs(folded: ReadonlySet<string>, value: string, now: boolean): ReadonlySet<string> {
  const next = new Set(folded);

  if (now) next.add(value);
  else next.delete(value);

  return next;
}

type UseOwnFoldResult = {
  readonly optionRef: (option: HTMLElement | null) => (() => void) | undefined;
  readonly folded: ReadonlySet<string>;
};

function useOwnFold(on: boolean): UseOwnFoldResult {
  const [folded, setFolded] = useState(NONE_FOLDED);

  const optionRef = useCallback(
    (option: HTMLElement | null) => {
      const value = option?.dataset.value;

      if (!on || option === null || value === undefined) return undefined;

      if (!("ResizeObserver" in globalThis)) return undefined;

      const resized = new ResizeObserver(() => {
        const name = option.querySelector<HTMLElement>(FOLDABLE_NAME);

        const now =
          name !== null &&
          getComputedStyle(name).getPropertyValue(NAME_FOLD).trim() === NAME_FOLDED;

        setFolded((was) => (was.has(value) === now ? was : foldedAs(was, value, now)));
      });

      resized.observe(option);

      return () => resized.disconnect();
    },
    [on],
  );

  return { optionRef, folded };
}

function groupAttributes(
  role: ChoiceRole,
  label: string,
  onKeyDown: RovingBox<HTMLDivElement>["onKeyDown"] | undefined,
): Pick<ToggleGroupPrimitive.Props<string>, "role" | "aria-label" | "onKeyDown"> {
  return {
    role: role === CHOICE_ROLE.TAB ? "tablist" : "radiogroup",
    "aria-label": label,
    onKeyDown: (event) => {
      event.preventBaseUIHandler();
      onKeyDown?.(event);
    },
  };
}

function optionAttributes(
  role: ChoiceRole,
  chosen: boolean,
  ids: ChoicePanelIds | undefined,
): ButtonHTMLAttributes<HTMLButtonElement> {
  return role === CHOICE_ROLE.TAB
    ? {
        role,
        id: ids?.tab,
        "aria-selected": chosen,
        "aria-controls": ids?.panel,
        "aria-pressed": undefined,
      }
    : { role, "aria-checked": chosen, "aria-pressed": undefined };
}

function keepFocus(event: ReactMouseEvent<HTMLButtonElement>): void {
  event.preventDefault();
}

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

function countOf(count: ChoiceItem<string>["count"]): ReactNode {
  if (count === undefined) return undefined;

  return <CountParts parts={isParts(count) ? count : [{ text: count }]} />;
}

function wordsOf(items: readonly ChoiceItem<string>[]): string {
  return JSON.stringify(
    items.map(({ value, label, count }) => [
      value,
      label,
      count === undefined || !isParts(count)
        ? count
        : count.map((part) => [part.text, part.glyphLabel]),
    ]),
  );
}

interface OptionsPlaced {
  readonly look: ChoiceBarLook;
  readonly size: ChoiceBarSize;
  readonly values: readonly string[];
}

interface OptionNamed {
  readonly value: string;
  readonly glyph: boolean;
  readonly label: string;
  readonly count: string | readonly CountPart[] | null;
}

interface OptionsNamed {
  readonly look: ChoiceBarLook;
  readonly size: ChoiceBarSize;
  readonly chosen: string | undefined;
  readonly options: readonly OptionNamed[];
}

function useKept<Value>(next: Value): Value {
  const [held, setHeld] = useState(next);
  const kept = keepIdentity(held, next);

  if (kept !== held) setHeld(kept);

  return kept;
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

  const placed = useKept<OptionsPlaced>({
    look,
    size,
    values: items.map((item) => item.value),
  });

  const wording = wordsOf(items);
  const thumb = useThumb(value, placed, wording);
  const inSteps = fold === CHOICE_BAR_FOLD.CHOSEN_LAST;
  const measured = fold === CHOICE_BAR_FOLD.TOGETHER || inSteps;

  const named = useKept<OptionsNamed | undefined>(
    measured
      ? {
          look,
          size,
          chosen: value,
          options: items.map((item) => ({
            value: item.value,
            glyph: item.icon !== undefined,
            label: item.label,
            count: item.count ?? null,
          })),
        }
      : undefined,
  );

  const step = useMeasuredFold(measured, inSteps, thumb.bar, named);

  const ownFolds = fold === CHOICE_BAR_FOLD.OWN && look === CHOICE_BAR_LOOK.UNDERLINE;

  const ownFold = useOwnFold(ownFolds);

  const morphRef = useChoiceMorph(thumb.bar, wording);

  const optionRef = useMemo(
    () => joinRefs(thumb.optionRef, ownFold.optionRef, morphRef),
    [thumb.optionRef, ownFold.optionRef, morphRef],
  );

  const role = panels === undefined ? CHOICE_ROLE.RADIO : CHOICE_ROLE.TAB;
  const roving = focus === CHOICE_BAR_FOCUS.ROVING;
  const choose = (chosen: Value) => props.onChange(chosen);

  const land = (option: HTMLElement) => {
    if (roving) option.focus();
    const landed = items.find((item) => item.value === option.dataset.value);

    if (landed !== undefined && landed.value !== value) choose(landed.value);
  };

  const keys = useRovingKeys<HTMLDivElement>({
    orientation: role === CHOICE_ROLE.TAB ? ROVING_ORIENTATION.HORIZONTAL : ROVING_ORIENTATION.BOTH,
    stop: roving ? ROVING_STOP.CHOSEN : ROVING_STOP.NONE,
    moveTo: land,
  });

  const segmented = look === CHOICE_BAR_LOOK.SEGMENTED;
  const onPointerDown = useChoiceDrag(segmented, land);

  const barRef = useMemo(() => joinRefs(thumb.barRef, keys.ref), [thumb.barRef, keys.ref]);

  const press = (pressed: readonly Value[]) => {
    const next = pressed[0];

    if (next !== undefined) choose(next);
    else if (props.clearable === true) props.onChange(undefined);
  };

  const tight = !segmented && fold !== CHOICE_BAR_FOLD.OWN;

  const optionClass = cn(
    OPTION,
    OPTION_LOOK[look][size],
    OPTION_LOOK_STATE[look],
    segmented && stretch ? OPTION_FLEX.shared : OPTION_FLEX.own,
    tight && TIGHT_OPTION,
  );

  const words = fold === CHOICE_BAR_FOLD.WORDS;

  const bar = (
    <ToggleGroupPrimitive<Value>
      ref={barRef}
      value={value === undefined ? [] : [value]}
      onValueChange={press}
      data-roving={keys["data-roving"]}
      onFocus={keys.onFocus}
      onPointerDown={onPointerDown}
      {...groupAttributes(role, label, disabled || !roving ? undefined : keys.onKeyDown)}
      {...appAttributes}
      data-axis={SCROLL_AXIS.HORIZONTAL}
      className={cn(
        BAR,
        BAR_LOOK[look],
        segmented
          ? [SEGMENTED_WIDTH[stretch ? "stretch" : "hug"], SEGMENTED_REACH[size]]
          : [UNDERLINE_GAP[size], tight && TIGHT_BAR],
        words && WORDS_BAR,
        disabled && UNAVAILABLE,
      )}
      data-look={look}
      data-size={size}
      data-fold={fold}
      data-folded={step === FOLD_STEP.NONE ? undefined : step}
      data-stretch={stretch ? "true" : undefined}
    >
      <span className={cn(THUMB_BOX, THUMB_LOOK[look])} aria-hidden="true" />
      {items.map((item) => {
        const chosen = item.value === value;
        const count = countOf(item.count);

        const option = (
          <TogglePrimitive<Value>
            key={item.value}
            ref={optionRef}
            {...optionAttributes(role, chosen, panels?.(item.value))}
            value={item.value}
            data-value={item.value}
            {...rovingItem()}
            tabIndex={-1}
            className={optionClass}
            disabled={disabled || item.disabled === true}
            onMouseDown={roving ? undefined : keepFocus}
          >
            {item.icon === undefined || words ? null : (
              <span className={ICON} aria-hidden="true">
                {item.icon}
              </span>
            )}
            <span
              className="ui-choice-bar-label"
              data-name={item.replayMasked === true ? undefined : item.label}
            >
              <span className="ui-choice-bar-name">
                <ReplayWords masked={item.replayMasked}>{item.label}</ReplayWords>
              </span>
            </span>
            {item.mark}
            {count === undefined ? null : (
              <span className={cn(COUNT, COUNT_SIZE[size])}>{count}</span>
            )}
          </TogglePrimitive>
        );

        const foldable = item.icon !== undefined && (measured || ownFolds);

        const nameFolded =
          foldable &&
          (step === FOLD_STEP.ALL ||
            (step === FOLD_STEP.OTHERS && !chosen) ||
            ownFold.folded.has(item.value));

        return item.hint === undefined && !foldable ? (
          option
        ) : (
          <Hint key={item.value} label={item.hint ?? (nameFolded ? item.label : undefined)}>
            {option}
          </Hint>
        );
      })}
    </ToggleGroupPrimitive>
  );

  return words ? (
    <span className={WORDS_FRAME}>
      {bar}
      <span className={WORDS_MORE} aria-hidden="true">
        <ChevronRightIcon />
      </span>
    </span>
  ) : (
    bar
  );
}
