import { type KeyboardEvent, useId, useRef, useState } from "react";
import { cn } from "../../cn.js";
import { ChevronDownIcon, DateIcon } from "../../icons/lucide-glyphs.js";
import {
  AnchoredPopover,
  POPOVER_ALIGN,
  POPOVER_SIDE,
  POPOVER_WIDTH,
} from "../anchored-popover/anchored-popover.js";
import { Calendar } from "../calendar/calendar.js";
import { CHIP_WIDTH, CHIP_WIDTH_BOX, type ChipWidth } from "../chip/chip.js";
import { POPOVER_PANEL_LOOK, PopoverPanel } from "../popover-panel/popover-panel.js";
import { TEXT_ELEMENT, TEXT_VARIANT, Text } from "../text/text.js";

const FIELD =
  "ui-date-picker-field group/date m-0 flex h-control max-w-full min-w-0 cursor-press items-center gap-ui-8 rounded-control border border-border bg-surface ps-control-inset pe-ui-10 text-start font-body text-body font-text text-foreground shadow-picker-field transition-[border-color,background-color] duration-(--ui-duration-quick) ease-plain hover:not-disabled:border-border-strong aria-expanded:border-picker-edge-open aria-expanded:hover:not-disabled:border-picker-edge-open aria-invalid:border-destructive aria-invalid:bg-destructive/6 disabled:cursor-default disabled:opacity-disabled";

const GLYPH = "grid flex-none grid-cols-1 place-items-center text-soft-foreground";

const CHEVRON =
  "transition-transform duration-(--ui-duration-pane) ease-pane group-aria-expanded/date:rotate-180 [&>svg]:size-menu-chevron";

const NO_DATE = "Pick a date";

function dayWords(day: string): string {
  return new Date(`${day}T00:00:00.000Z`).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function DatePicker({
  label,
  value,
  today,
  earliest,
  latest,
  width = CHIP_WIDTH.AUTO,
  describedBy,
  invalid,
  disabled,
  onChange,
}: {
  label: string;
  value: string | undefined;
  today: string;
  earliest?: string | undefined;
  latest?: string | undefined;
  width?: ChipWidth | undefined;
  describedBy?: string | undefined;
  invalid?: boolean | undefined;
  disabled?: boolean | undefined;
  onChange: (day: string) => void;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState("");
  const box = useRef<HTMLSpanElement>(null);
  const field = useRef<HTMLButtonElement>(null);
  const day = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const words = value === undefined ? NO_DATE : dayWords(value);

  const show = () => {
    const landing = value ?? today;
    setMonth((earliest !== undefined && landing < earliest ? earliest : landing).slice(0, 7));
    setOpen(true);
  };

  const shut = () => setOpen(false);

  const close = () => {
    shut();
    field.current?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "ArrowDown" || open) return;
    event.preventDefault();
    show();
  };

  return (
    <span className="ui-date-picker relative inline-flex min-w-0" ref={box}>
      <button
        ref={field}
        type="button"
        className={cn(FIELD, CHIP_WIDTH_BOX[width])}
        aria-label={`${label}: ${words}`}
        aria-describedby={describedBy}
        aria-invalid={invalid}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        disabled={disabled}
        onClick={open ? shut : show}
        onKeyDown={onKeyDown}
      >
        <span className={cn(GLYPH, "[&>svg]:size-control-icon")}>
          <DateIcon />
        </span>
        <Text
          key={words}
          as={TEXT_ELEMENT.SPAN}
          variant={TEXT_VARIANT.INHERIT}
          truncate
          className={cn(
            "flex-1 tabular-nums",
            value === undefined ? "text-soft-foreground" : "animate-picker-value",
          )}
        >
          {words}
        </Text>
        <span className={cn(GLYPH, CHEVRON)}>
          <ChevronDownIcon />
        </span>
      </button>
      <AnchoredPopover
        open={open}
        align={POPOVER_ALIGN.START}
        side={POPOVER_SIDE.BELOW}
        width={POPOVER_WIDTH.FIT}
      >
        <PopoverPanel
          open={open}
          id={panelId}
          title={label}
          replayUnmasked
          look={POPOVER_PANEL_LOOK.PICKER}
          initialFocus={day}
          onDismiss={close}
          onLeave={(left) => {
            if (!(left instanceof Node && box.current?.contains(left))) shut();
          }}
        >
          <Calendar
            month={month}
            today={today}
            start={value}
            earliest={earliest}
            latest={latest}
            focusRef={day}
            onPick={(picked) => {
              close();
              onChange(picked);
            }}
            onShowMonth={setMonth}
          />
        </PopoverPanel>
      </AnchoredPopover>
    </span>
  );
}
