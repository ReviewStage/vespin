import { dateLabel } from "@repo/features/date-mention";
import { type KeyboardEvent, useId, useRef, useState } from "react";
import {
  AnchoredPopover,
  POPOVER_ALIGN,
  POPOVER_WIDTH,
} from "../anchored-popover/anchored-popover.js";
import { Calendar } from "../calendar/calendar.js";
import { CHIP_LOOK, CHIP_WIDTH, Chip, ChipName, type ChipWidth } from "../chip/chip.js";
import { POPOVER_PANEL_LOOK, PopoverPanel } from "../popover-panel/popover-panel.js";

const BODY = "max-h-popover-room overflow-y-auto overscroll-contain p-card-inset-snug";

const NO_DATE = "Pick a date";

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
  const chip = useRef<HTMLButtonElement>(null);
  const day = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const words = value === undefined ? NO_DATE : dateLabel({ start: value });

  const show = () => {
    const landing = value ?? today;
    setMonth((earliest !== undefined && landing < earliest ? earliest : landing).slice(0, 7));
    setOpen(true);
  };

  const shut = () => setOpen(false);

  const close = () => {
    shut();
    chip.current?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "ArrowDown" || open) return;
    event.preventDefault();
    show();
  };

  return (
    <span className="ui-date-picker relative inline-flex min-w-0" ref={box}>
      <Chip
        ref={chip}
        look={CHIP_LOOK.FIELD}
        width={width}
        chevron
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
        <ChipName>{words}</ChipName>
      </Chip>
      <AnchoredPopover open={open} align={POPOVER_ALIGN.END} width={POPOVER_WIDTH.FIT}>
        <PopoverPanel
          open={open}
          id={panelId}
          title={label}
          replayUnmasked
          look={POPOVER_PANEL_LOOK.MENU}
          initialFocus={day}
          onDismiss={close}
          onLeave={(left) => {
            if (!(left instanceof Node && box.current?.contains(left))) shut();
          }}
        >
          <div className={BODY}>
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
          </div>
        </PopoverPanel>
      </AnchoredPopover>
    </span>
  );
}
