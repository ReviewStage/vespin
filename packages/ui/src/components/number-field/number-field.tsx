import { NumberField as NumberFieldPrimitive } from "@base-ui/react/number-field";
import { type KeyboardEvent, type Ref, useReducer } from "react";
import { isComposingKey } from "../../composing-key.js";
import { MinusIcon, PlusIcon } from "../../icons/lucide-glyphs.js";
import type { FieldControl } from "../form-field/form-field.js";

const SHELL =
  "ui-number-field box-border inline-flex h-control max-w-full items-stretch rounded-control border border-border-strong bg-field font-body text-body font-text text-foreground transition-[border-color,background-color] duration-(--ui-duration-hover) ease-plain focus-within:bg-field-focus data-refused:animate-field-shake data-refused:border-destructive data-disabled:opacity-disabled";

const STEPPER =
  "m-0 flex w-control flex-none items-center justify-center border-0 bg-transparent p-0 text-muted-foreground cursor-press transition-[color,background-color,opacity] duration-(--ui-duration-hover) ease-motion-exit hover:not-data-disabled:bg-fill-strong hover:not-data-disabled:text-foreground active:not-data-disabled:bg-fill-pressed data-disabled:cursor-default data-disabled:opacity-disabled [&>svg]:size-control-icon";

const STEPPER_START = `${STEPPER} rounded-s-control`;

const STEPPER_END = `${STEPPER} rounded-e-control`;

const VALUE = "flex min-w-ui-48 items-center justify-center gap-ui-2 px-ui-2 tabular-nums";

const INPUT =
  "m-0 min-w-[1ch] flex-initial field-sizing-content border-0 bg-transparent p-0 text-end text-inherit [font:inherit] outline-none";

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

  return (
    <NumberFieldPrimitive.Root
      id={field.id}
      className={SHELL}
      value={value ?? null}
      onValueChange={(next) => onChange(next ?? undefined)}
      min={min}
      max={max}
      step={step}
      largeStep={largeStep}
      format={WHOLE_NUMBER}
      disabled={disabled}
      data-refused={field["aria-invalid"]}
    >
      <NumberFieldPrimitive.Decrement className={STEPPER_START}>
        <MinusIcon />
      </NumberFieldPrimitive.Decrement>
      <span className={VALUE}>
        <NumberFieldPrimitive.Input
          ref={ref}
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
          <span aria-hidden className="pointer-events-none flex-none text-muted-foreground">
            {unit}
          </span>
        )}
      </span>
      <NumberFieldPrimitive.Increment className={STEPPER_END}>
        <PlusIcon />
      </NumberFieldPrimitive.Increment>
    </NumberFieldPrimitive.Root>
  );
}
