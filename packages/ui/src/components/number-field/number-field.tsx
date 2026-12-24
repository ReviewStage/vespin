import { NumberField as NumberFieldPrimitive } from "@base-ui/react/number-field";
import { type KeyboardEvent, type PointerEvent, type Ref, useReducer, useRef } from "react";
import { isComposingKey } from "../../composing-key.js";
import { MinusIcon, PlusIcon } from "../../icons/lucide-glyphs.js";
import { joinRefs } from "../../join-refs.js";
import { MOTION_TOKEN, tokenTiming } from "../../motion-timing.js";
import type { FieldControl } from "../form-field/form-field.js";

const SHELL =
  "ui-number-field box-border flex h-number-field w-chip-field min-w-number-field-least max-w-full cursor-text items-center gap-ui-4 rounded-control border border-border bg-field ps-control-inset pe-number-field-end font-body text-body font-text tabular-nums text-foreground shadow-number-field transition-[border-color,background-color] duration-(--ui-duration-quick) ease-plain hover:not-data-disabled:not-focus-within:border-border-strong focus-within:not-data-disabled:border-number-field-focus data-refused:animate-field-shake data-refused:border-destructive/45 data-refused:bg-destructive/5 data-refused:hover:not-data-disabled:not-focus-within:border-destructive/45 data-refused:focus-within:not-data-disabled:border-destructive data-disabled:cursor-default data-disabled:bg-well data-disabled:shadow-none data-disabled:opacity-disabled";

const STEPS = "ms-auto flex flex-none gap-ui-2 ps-ui-4";

const STEPPER =
  "m-0 flex size-number-field-step flex-none items-center justify-center rounded-ui-6 border-0 bg-transparent p-0 text-soft-foreground cursor-press select-none touch-manipulation transition-[color,background-color] duration-(--ui-duration-quick) ease-plain hover:not-data-disabled:bg-muted hover:not-data-disabled:text-foreground active:not-data-disabled:bg-fill-strong data-disabled:cursor-default data-disabled:opacity-disabled [&>svg]:size-control-icon [&>svg]:transition-transform [&>svg]:duration-(--ui-duration-quick) [&>svg]:ease-pane active:not-data-disabled:[&>svg]:scale-[0.86]";

const INPUT =
  "m-0 h-full min-w-[2ch] max-w-full flex-initial field-sizing-content border-0 bg-transparent p-0 text-start text-inherit [font:inherit] outline-none";

const UNIT = "flex-none text-soft-foreground select-none";

const ROLL_FROM = { opacity: 0.35, filter: "blur(1.5px)" } as const;

const ROLL_TO = { transform: "none", opacity: 1, filter: "none" } as const;

const ROLLED_BY: ReadonlySet<string> = new Set<NumberFieldPrimitive.Root.ChangeEventReason>([
  "keyboard",
  "increment-press",
  "decrement-press",
]);

function rollValue(input: HTMLInputElement | null, up: boolean): void {
  if (input === null) return;
  const timing = tokenTiming(input, MOTION_TOKEN.DURATION_PANE, MOTION_TOKEN.EASE_PANE);

  if (timing === undefined) return;
  input.animate(
    [{ ...ROLL_FROM, transform: `translateY(${up ? "5px" : "-5px"})` }, ROLL_TO],
    timing,
  );
}

function focusFromBox(event: PointerEvent<HTMLElement>, input: HTMLInputElement | null): void {
  const pressed = event.target;

  if (pressed === input || (pressed instanceof Element && pressed.closest("button") !== null))
    return;
  event.preventDefault();
  input?.focus();
}

const WHOLE_NUMBER = { maximumFractionDigits: 0 } as const;

const LARGE_STEP = { UP: "ArrowUp", DOWN: "ArrowDown" } as const;

type LargeStep = (typeof LARGE_STEP)[keyof typeof LARGE_STEP];

function stepLarge(event: KeyboardEvent<HTMLInputElement>, arrow: LargeStep): void {
  event.preventDefault();
  event.currentTarget.dispatchEvent(
    new globalThis.KeyboardEvent("keydown", {
      key: arrow,
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    }),
  );
}

export function NumberField({
  field,
  value,
  onChange,
  min,
  max,
  step = 1,
  largeStep = step * 10,
  unit = "",
  disabled = false,
  selectOnFocus = false,
  onEnter,
  ref,
}: {
  field: FieldControl;
  value: number | undefined;
  onChange: (value: number | undefined) => void;
  min: number;
  max: number;
  step?: number | undefined;
  largeStep?: number | undefined;
  unit?: string | undefined;
  disabled?: boolean | undefined;
  selectOnFocus?: boolean | undefined;
  onEnter?: (() => void) | undefined;
  ref?: Ref<HTMLInputElement> | undefined;
}): React.JSX.Element {
  const [, redrawValue] = useReducer((drawn: number) => drawn + 1, 0);
  const input = useRef<HTMLInputElement | null>(null);

  return (
    <NumberFieldPrimitive.Root
      id={field.id}
      className={SHELL}
      value={value ?? null}
      onValueChange={(next, { reason }) => {
        onChange(next ?? undefined);

        if (next !== null && ROLLED_BY.has(reason)) rollValue(input.current, next > (value ?? min));
      }}
      onPointerDown={(event) => focusFromBox(event, input.current)}
      min={min}
      max={max}
      step={step}
      largeStep={largeStep}
      format={WHOLE_NUMBER}
      disabled={disabled}
      data-refused={field["aria-invalid"]}
    >
      <NumberFieldPrimitive.Input
        ref={joinRefs(input, ref)}
        className={INPUT}
        role="spinbutton"
        aria-roledescription={undefined}
        aria-labelledby={field.labelId}
        aria-describedby={field["aria-describedby"]}
        aria-invalid={field["aria-invalid"]}
        aria-required={field["aria-required"]}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={value === undefined ? undefined : `${String(value)}${unit}`}
        onFocus={selectOnFocus ? (event) => event.target.select() : undefined}
        onBlur={redrawValue}
        onPaste={(event) => event.preventBaseUIHandler()}
        onKeyDown={(event) => {
          if (event.key === "PageUp") stepLarge(event, LARGE_STEP.UP);

          if (event.key === "PageDown") stepLarge(event, LARGE_STEP.DOWN);

          if (event.key !== "Enter" || onEnter === undefined || isComposingKey(event)) return;
          event.preventDefault();
          event.currentTarget.blur();
          event.currentTarget.focus();
          onEnter();
        }}
      />
      {unit === "" ? null : (
        <span aria-hidden className={UNIT}>
          {unit}
        </span>
      )}
      <span className={STEPS}>
        <NumberFieldPrimitive.Decrement className={STEPPER}>
          <MinusIcon />
        </NumberFieldPrimitive.Decrement>
        <NumberFieldPrimitive.Increment className={STEPPER}>
          <PlusIcon />
        </NumberFieldPrimitive.Increment>
      </span>
    </NumberFieldPrimitive.Root>
  );
}
