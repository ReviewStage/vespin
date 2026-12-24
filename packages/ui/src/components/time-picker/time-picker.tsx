import { clockOfWords } from "@repo/features/date-mention";
import { clockText, clockTime } from "@repo/features/time-format";
import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { cn } from "../../cn.js";
import { cssCustomProperties } from "../../css.js";
import { GLYPH } from "../../icons/glyph-registry.js";
import { CheckIcon, ChevronDownIcon } from "../../icons/lucide-glyphs.js";
import { COMBOBOX_ITEM, COMBOBOX_ITEM_END, COMBOBOX_ITEM_LABEL } from "../../shadcn/combobox.js";
import { useDisclosure } from "../../use-disclosure.js";
import {
  AnchoredPopover,
  POPOVER_ALIGN,
  POPOVER_SIDE,
} from "../anchored-popover/anchored-popover.js";
import { ComboboxListBox, comboboxOptionId } from "../combobox/combobox.js";
import { useComboboxField } from "../combobox/use-combobox-field.js";
import { MENU_SURFACE_INSET, MenuSurface } from "../menu/menu-surface.js";
import { TEXT_FIELD_SIZE, TextField } from "../text-field/text-field.js";

const HOUR_MINUTES = 60;

const STEP_MINUTES = 15;

const HOUR_ROWS = HOUR_MINUTES / STEP_MINUTES;

const TIMES = Array.from({ length: 24 * HOUR_ROWS }, (_, index) => {
  const minutes = index * STEP_MINUTES;

  return clockTime({ hour: Math.floor(minutes / HOUR_MINUTES), minute: minutes % HOUR_MINUTES });
});

const LAST = TIMES.length - 1;

const FIELD =
  "ui-time-picker-field flex h-control w-full min-w-0 cursor-text items-center gap-icon-gap rounded-control border border-border bg-surface ps-control-inset pe-ui-2 text-body font-text text-foreground tabular-nums shadow-card-soft transition-[border-color,background-color] duration-(--ui-duration-hover) ease-plain not-focus-within:hover:border-border-strong focus-within:border-border-menu-open data-[open=true]:border-border-menu-open has-aria-invalid:border-destructive has-aria-invalid:bg-time-invalid";

const FIELD_CLOCK =
  "inline-flex flex-none text-soft-foreground [&>svg]:size-control-icon [&>svg]:stroke-[1.5]";

const FIELD_TOGGLE =
  "m-0 inline-flex size-search-clear flex-none cursor-press items-center justify-center rounded-control-compact border-0 bg-transparent p-0 text-soft-foreground transition-[background-color,color] duration-(--ui-duration-hover) ease-plain hover:bg-muted hover:text-foreground [&>svg]:size-menu-chevron [&>svg]:transition-transform [&>svg]:duration-(--ui-duration-pane) [&>svg]:ease-pane aria-expanded:[&>svg]:rotate-180";

const LIST_SURFACE =
  "animate-time-list-in origin-top in-data-[side=above]:origin-bottom in-data-[side=above]:[--ui-time-list-lift:var(--ui-space-4)] [--ui-combobox-list-max:min(264px,var(--ui-popover-room,264px))] [--ui-menu-radius:var(--ui-radius-14)] [--ui-menu-row-radius:calc(var(--ui-radius-14)-var(--ui-menu-inset)-1px)] [--ui-row-inset:var(--ui-space-10)] [--ui-menu-shadow:0_18px_40px_-12px_var(--ui-color-shadow-deep),0_4px_12px_-4px_var(--ui-color-shadow-soft)]";

const HIGHLIGHT =
  "pointer-events-none absolute inset-x-menu-inset top-menu-inset h-menu-row translate-y-[calc(var(--ui-time-picker-active)*var(--ui-menu-row-height))] rounded-menu-row bg-muted transition-transform duration-(--ui-duration-quick) ease-pane";

const TIME = "flex-1 font-text tabular-nums group-aria-current/option:font-label";

const TICK =
  "[&_svg]:size-menu-chevron [&_path]:animate-time-tick-draw [&_path]:[stroke-dasharray:24]";

function timeWords(time: string, hour12: boolean): string {
  const clock = clockOfWords(time);

  return clock === undefined || !hour12 ? time : clockText(clock.hour, clock.minute);
}

function localeHour12(): boolean {
  return new Intl.DateTimeFormat(undefined, { hour: "numeric" }).resolvedOptions().hour12 === true;
}

function rowAt(time: string): number {
  return TIMES.findLastIndex((each) => each <= time);
}

function TimeList({
  id,
  label,
  value,
  active,
  hour12,
  onActiveChange,
  onPick,
}: {
  id: string;
  label: string;
  value: string;
  active: number;
  hour12: boolean;
  onActiveChange: (active: number) => void;
  onPick: (index: number) => void;
}): React.JSX.Element {
  const list = useRef<HTMLDivElement>(null);
  const opened = useRef(false);

  useLayoutEffect(() => {
    const box = list.current;
    const row = document.getElementById(comboboxOptionId(id, active));

    if (box === null || row === null) return;
    const above = row.offsetTop - box.scrollTop;

    if (!opened.current) {
      opened.current = true;
      box.scrollTop = row.offsetTop - (box.clientHeight - row.offsetHeight) / 2;
    } else if (above < 0) {
      box.scrollTop = row.offsetTop;
    } else if (above + row.offsetHeight > box.clientHeight) {
      box.scrollTop = row.offsetTop + row.offsetHeight - box.clientHeight;
    }
  }, [id, active]);

  return (
    <ComboboxListBox
      ref={list}
      id={id}
      aria-label={label}
      onMouseDown={(event) => event.preventDefault()}
    >
      <span
        aria-hidden
        className={HIGHLIGHT}
        style={cssCustomProperties({ "--ui-time-picker-active": active })}
      />
      {TIMES.map((time, index) => (
        // biome-ignore lint/a11y/useKeyWithClickEvents: the field reads the keys and names this option active.
        <div
          key={time}
          id={comboboxOptionId(id, index)}
          role="option"
          tabIndex={-1}
          aria-selected={index === active}
          aria-current={time === value ? "true" : undefined}
          className={cn(COMBOBOX_ITEM, "relative aria-selected:not-aria-disabled:bg-transparent")}
          onMouseMove={index === active ? undefined : () => onActiveChange(index)}
          onClick={() => onPick(index)}
        >
          <span className={cn(COMBOBOX_ITEM_LABEL, TIME)}>{timeWords(time, hour12)}</span>
          <span className={cn(COMBOBOX_ITEM_END, TICK)}>
            {time === value ? <CheckIcon /> : null}
          </span>
        </div>
      ))}
    </ComboboxListBox>
  );
}

interface Typing {
  readonly words: string;
  readonly before: string;
}

export function TimePicker({
  label,
  value,
  describedBy,
  invalid,
  onChange,
}: {
  label: string;
  value: string;
  describedBy?: string | undefined;
  invalid?: boolean | undefined;
  onChange: (time: string) => void;
}): React.JSX.Element {
  const hour12 = useMemo(localeHour12, []);
  const [open, setOpen] = useState(false);
  const [typing, setTyping] = useState<Typing | undefined>(undefined);
  const [moved, setMoved] = useState<number | undefined>(undefined);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [width, setWidth] = useState(0);
  const drawn = useDisclosure(open);
  const listId = useId();
  const active = moved ?? rowAt(value);

  const change = (time: string) => {
    if (time !== value) onChange(time);
  };

  const show = () => {
    setMoved(undefined);
    setWidth(box.current?.offsetWidth ?? 0);
    setOpen(true);
  };

  const settle = () => {
    setTyping(undefined);
    setOpen(false);
  };

  const pick = (index: number) => {
    const time = TIMES[index];

    if (time !== undefined) change(time);
    settle();
  };

  const keys = useComboboxField({
    open,
    active,
    count: TIMES.length,
    controls: listId,
    activeId: comboboxOptionId(listId, active),
    onActiveChange: setMoved,
    onChoose: () => (moved === undefined ? settle() : pick(moved)),
    onEnter: settle,
    onEscape: () => setOpen(false),
    onKey: (event) => {
      if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
        event.preventDefault();
        show();
      } else if (open && (event.key === "PageDown" || event.key === "PageUp")) {
        event.preventDefault();
        const to = active + (event.key === "PageDown" ? HOUR_ROWS : -HOUR_ROWS);
        setMoved(Math.max(0, Math.min(to, LAST)));
      } else if (event.key === "Escape" && typing !== undefined) {
        event.preventDefault();
        event.stopPropagation();
        change(typing.before);
        settle();
      }
    },
  });

  return (
    <div ref={box} className="ui-time-picker relative w-full min-w-0">
      {/* biome-ignore lint/a11y/noStaticElementInteractions: focus is the field's; the box only hears presses on it. */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: the field reads the keys. */}
      <div
        className={FIELD}
        data-open={open}
        onClick={(event) => {
          if (event.target !== input.current) {
            input.current?.focus();
          } else if (!open) {
            if (typing === undefined) input.current.select();
            show();
          }
        }}
      >
        <span aria-hidden className={FIELD_CLOCK}>
          <GLYPH.TIME />
        </span>
        <TextField
          ref={input}
          label={label}
          describedBy={describedBy}
          invalid={invalid}
          size={TEXT_FIELD_SIZE.INLINE}
          value={typing?.words ?? timeWords(value, hour12)}
          autoCorrect={false}
          spellCheck={false}
          combobox={keys}
          onChange={(words) => {
            const before = typing?.before ?? value;
            const clock = clockOfWords(words);
            setTyping({ words, before });
            change(clock === undefined ? before : clockTime(clock));
            show();
          }}
          onBlur={settle}
        />
        <button
          type="button"
          tabIndex={-1}
          className={FIELD_TOGGLE}
          aria-label={open ? "Hide times" : "Show times"}
          aria-expanded={open}
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => {
            event.stopPropagation();
            input.current?.focus();

            if (open) settle();
            else show();
          }}
        >
          <ChevronDownIcon />
        </button>
      </div>
      {drawn.mounted ? (
        <AnchoredPopover
          open={!drawn.leaving}
          align={POPOVER_ALIGN.START}
          side={POPOVER_SIDE.BELOW}
          width={width}
          onPressAway={settle}
        >
          <MenuSurface
            ref={drawn.ref}
            inset={MENU_SURFACE_INSET.NONE}
            leaving={drawn.leaving}
            className={LIST_SURFACE}
          >
            <TimeList
              id={listId}
              label={label}
              value={value}
              active={active}
              hour12={hour12}
              onActiveChange={setMoved}
              onPick={pick}
            />
          </MenuSurface>
        </AnchoredPopover>
      ) : null}
    </div>
  );
}
