import {
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
  type Ref,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import { cn } from "../../cn.js";
import { joinRefs } from "../../join-refs.js";
import { ReplayPrivate } from "../../session-replay-marks.js";
import {
  ROVING_ORIENTATION,
  ROVING_STOP,
  rovingItem,
  useRovingKeys,
} from "../roving-keys/roving-keys.js";

export const SEGMENT_SIZE = {
  SM: "sm",
  MD: "md",
} as const;

export type SegmentSize = (typeof SEGMENT_SIZE)[keyof typeof SEGMENT_SIZE];

export const SEGMENT_VARIANT = {
  TRAY: "tray",
  UNDERLINE: "underline",
} as const;

export type SegmentVariant = (typeof SEGMENT_VARIANT)[keyof typeof SEGMENT_VARIANT];

export const SEGMENT_KIND = {
  RADIO: "radio",
  TABS: "tabs",
} as const;

export type SegmentKind = (typeof SEGMENT_KIND)[keyof typeof SEGMENT_KIND];

const MOUSE_SLOP = 3;
const TOUCH_SLOP = 8;

const ACTIVE = ":scope > .ui-seg__opt[data-active]";

export interface SegmentCount {
  readonly text: string;
  readonly drawn: ReactNode;
}

export interface SegmentOption<T extends string> {
  readonly value: T;
  readonly label: string;
  readonly icon?: ReactNode;
  readonly mark?: ReactNode;
  readonly count?: SegmentCount | undefined;
  readonly disabled?: boolean | undefined;
  readonly replayMasked?: boolean | undefined;
  readonly id?: string | undefined;
  readonly controls?: string | undefined;
}

export type SegmentElement = ReactElement<HTMLAttributes<HTMLElement>>;

export interface SegmentedControlProps<T extends string> {
  ref?: Ref<HTMLDivElement> | undefined;
  options: readonly SegmentOption<T>[];
  value: T | undefined;
  onChange: (value: T) => void;
  onClear?: (() => void) | undefined;
  size: SegmentSize;
  variant: SegmentVariant;
  kind: SegmentKind;
  fullWidth: boolean;
  focusable: boolean;
  disabled: boolean;
  label: string;
  folded?: string | undefined;
  frame: (value: T, option: SegmentElement) => ReactElement;
  className?: string | undefined;
}

interface Press {
  readonly id: number;
  readonly touch: boolean;
  readonly drag: boolean;
  readonly x: number;
  moved: boolean;
}

function optionAttributes(
  kind: SegmentKind,
  option: SegmentOption<string>,
  active: boolean,
): ButtonHTMLAttributes<HTMLButtonElement> {
  return kind === SEGMENT_KIND.TABS
    ? { role: "tab", id: option.id, "aria-selected": active, "aria-controls": option.controls }
    : { role: "radio", id: option.id, "aria-checked": active };
}

function buttonsOf(track: HTMLElement): HTMLElement[] {
  return [...track.querySelectorAll<HTMLElement>(":scope > .ui-seg__opt")];
}

function place(track: HTMLElement, pill: HTMLElement, animate: boolean): void {
  const button = track.querySelector<HTMLElement>(ACTIVE);
  const content = button?.firstElementChild;

  if (button === null || button.offsetWidth === 0 || !(content instanceof HTMLElement)) {
    pill.style.opacity = "0";

    return;
  }

  const underline = pill.dataset.variant === SEGMENT_VARIANT.UNDERLINE;
  const left = button.offsetLeft + (underline ? content.offsetLeft : 0);
  const width = underline ? content.offsetWidth : button.offsetWidth;
  const previous = Number(pill.style.getPropertyValue("--ui-seg-left"));

  const instant =
    pill.dataset.ready === undefined || (!animate && pill.getAnimations().length === 0);

  if (!instant && left !== previous) pill.dataset.dir = left > previous ? "right" : "left";

  if (instant) pill.style.transition = "none";
  pill.style.opacity = "1";
  pill.style.setProperty("--ui-seg-left", String(left));
  pill.style.setProperty("--ui-seg-right", String(left + width));
  pill.style.setProperty("--ui-seg-width", String(width));

  if (instant) {
    pill.dataset.ready = "";
    pill.getBoundingClientRect();
    pill.style.transition = "";
  }
}

function fade(root: HTMLElement, scroller: HTMLElement): void {
  const most = scroller.scrollWidth - scroller.clientWidth;
  root.toggleAttribute("data-overflow", most > 1);
  scroller.toggleAttribute("data-fade-left", scroller.scrollLeft > 1);
  scroller.toggleAttribute("data-fade-right", scroller.scrollLeft < most - 1);
}

function reveal(scroller: HTMLElement, track: HTMLElement, smooth: boolean): void {
  const button = track.querySelector<HTMLElement>(ACTIVE);

  if (button === null || scroller.scrollWidth <= scroller.clientWidth + 1) return;

  const left =
    track.offsetLeft + button.offsetLeft - (scroller.clientWidth - button.offsetWidth) / 2;

  scroller.scrollTo({ left: Math.max(0, left), behavior: smooth ? "smooth" : "auto" });
}

export function SegmentedControl<T extends string>({
  ref,
  options,
  value,
  onChange,
  onClear,
  size,
  variant,
  kind,
  fullWidth,
  focusable,
  disabled,
  label,
  folded,
  frame,
  className,
  ...appAttributes
}: SegmentedControlProps<T>): React.JSX.Element {
  const root = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  const latest = useRef(value);
  latest.current = value;
  const placed = useRef<T | undefined>(undefined);
  const press = useRef<Press | null>(null);
  const answered = useRef(false);
  const values = options.map((option) => option.value).join("\n");

  const select = (next: T) => {
    const option = options.find((each) => each.value === next);

    if (option === undefined || option.disabled === true || disabled) return;

    if (next === latest.current) return;
    latest.current = next;
    onChange(next);
  };

  useLayoutEffect(() => {
    const box = root.current;
    const view = scroller.current;
    const row = track.current;
    const thumb = pill.current;

    if (box === null || view === null || row === null || thumb === null) return undefined;

    const sync = () => {
      place(row, thumb, false);
      fade(box, view);
    };

    sync();

    if (!("ResizeObserver" in globalThis)) return undefined;
    const resized = new ResizeObserver(sync);

    for (const each of [view, row, ...buttonsOf(row)]) resized.observe(each);

    return () => resized.disconnect();
  }, [values, fullWidth, variant, size]);

  useLayoutEffect(() => {
    const view = scroller.current;
    const row = track.current;
    const thumb = pill.current;

    if (view === null || row === null || thumb === null || placed.current === value) return;
    const first = placed.current === undefined;
    placed.current = value;
    place(row, thumb, !first);
    reveal(view, row, !first);

    if (!first && row.contains(document.activeElement)) {
      row.querySelector<HTMLElement>(ACTIVE)?.focus({ preventScroll: true });
    }
  }, [value]);

  const optionOf = (button: HTMLElement | undefined) =>
    options.find((option) => option.value === button?.dataset.value);

  const keys = useRovingKeys<HTMLDivElement>({
    orientation:
      kind === SEGMENT_KIND.RADIO ? ROVING_ORIENTATION.BOTH : ROVING_ORIENTATION.HORIZONTAL,
    stop: focusable ? ROVING_STOP.CHOSEN : ROVING_STOP.NONE,
    moveTo: (button) => {
      button.focus();
      const option = optionOf(button);

      if (option !== undefined) select(option.value);
    },
  });

  const trackRef = useMemo(() => joinRefs(track, keys.ref), [keys.ref]);
  const rootRef = useMemo(() => joinRefs(root, ref), [ref]);

  const optionAt = (row: HTMLElement, x: number) => {
    let best: HTMLElement | undefined;
    let least = Number.POSITIVE_INFINITY;

    for (const button of buttonsOf(row)) {
      const box = button.getBoundingClientRect();
      const away = Math.max(box.left - x, x - box.right, 0);

      if (away >= least) continue;
      least = away;
      best = button;
    }

    return optionOf(best);
  };

  const endPress = () => {
    press.current = null;
    root.current?.removeAttribute("data-pressed");
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (disabled || event.button !== 0) return;
    const option = optionAt(event.currentTarget, event.clientX);

    if (option === undefined || option.disabled === true) return;
    const touch = event.pointerType === "touch";
    const held = option.value === latest.current;
    const drag = !touch || held;
    press.current = { id: event.pointerId, touch, drag, x: event.clientX, moved: false };
    answered.current = !touch && !held;

    if (drag) root.current?.setAttribute("data-pressed", "");

    if (!touch) select(option.value);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const held = press.current;

    if (held === null || held.id !== event.pointerId) return;

    if (!held.moved) {
      if (Math.abs(event.clientX - held.x) < (held.touch ? TOUCH_SLOP : MOUSE_SLOP)) return;
      held.moved = true;
      answered.current = true;

      if (!held.touch) event.currentTarget.setPointerCapture(event.pointerId);
    }

    if (!held.drag) return;
    const option = optionAt(event.currentTarget, event.clientX);

    if (option !== undefined) select(option.value);
  };

  const onPress = (next: T) => {
    if (answered.current) return;

    if (next === latest.current) onClear?.();
    else select(next);
  };

  const trackAttributes: HTMLAttributes<HTMLDivElement> = {
    role: kind === SEGMENT_KIND.TABS ? "tablist" : "radiogroup",
    "aria-label": label,
    "aria-disabled": disabled ? true : undefined,
    onFocus: keys.onFocus,
    onKeyDown: disabled || !focusable ? undefined : keys.onKeyDown,
    onPointerDown,
    onPointerMove,
    onPointerUp: endPress,
    onPointerCancel: endPress,
    onPointerLeave: endPress,
    onClick: () => {
      answered.current = false;
    },
  };

  return (
    <div
      ref={rootRef}
      className={cn("ui-seg", className)}
      data-size={size}
      data-variant={variant}
      data-full={fullWidth ? "" : undefined}
      data-disabled={disabled ? "" : undefined}
      data-folded={folded}
    >
      <div
        ref={scroller}
        className="ui-seg__scroller"
        onScroll={(event) => {
          if (root.current !== null) fade(root.current, event.currentTarget);
        }}
      >
        <div
          ref={trackRef}
          className="ui-seg__track"
          data-roving={keys["data-roving"]}
          {...trackAttributes}
          {...appAttributes}
        >
          <span ref={pill} className="ui-seg__pill" data-variant={variant} aria-hidden="true" />
          {options.map((option) => {
            const active = option.value === value;

            return frame(
              option.value,
              <button
                key={option.value}
                type="button"
                className="ui-seg__opt"
                {...optionAttributes(kind, option, active)}
                data-active={active ? "" : undefined}
                data-value={option.value}
                {...rovingItem()}
                disabled={option.disabled === true || disabled}
                tabIndex={-1}
                onMouseDown={focusable ? undefined : (event) => event.preventDefault()}
                onClick={() => onPress(option.value)}
              >
                <span className="ui-seg__content">
                  {option.icon === undefined ? null : (
                    <span className="ui-seg__icon" aria-hidden="true">
                      {option.icon}
                    </span>
                  )}
                  <span className="ui-seg__label" dir="auto">
                    {option.replayMasked === true ? (
                      <ReplayPrivate>
                        <span className="ui-seg__text">{option.label}</span>
                        <span className="ui-seg__text ui-seg__text-bold" aria-hidden="true">
                          {option.label}
                        </span>
                      </ReplayPrivate>
                    ) : (
                      <>
                        <span className="ui-seg__text">{option.label}</span>
                        <span
                          className="ui-seg__text ui-seg__text-bold"
                          data-text={option.label}
                          aria-hidden="true"
                        />
                      </>
                    )}
                  </span>
                  {option.mark}
                  {option.count === undefined ? null : (
                    <span key={option.count.text} className="ui-seg__count">
                      {option.count.drawn}
                    </span>
                  )}
                </span>
              </button>,
            );
          })}
        </div>
      </div>
    </div>
  );
}
