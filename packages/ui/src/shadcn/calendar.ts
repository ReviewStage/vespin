export const CALENDAR_PLACE = {
  SINGLE: "single",
  START: "start",
  END: "end",
  BETWEEN: "between",
} as const;

export type CalendarPlace = (typeof CALENDAR_PLACE)[keyof typeof CALENDAR_PLACE];

export const CALENDAR_TURN = {
  NEXT: "next",
  PREVIOUS: "previous",
} as const;

export type CalendarTurn = (typeof CALENDAR_TURN)[keyof typeof CALENDAR_TURN];

export const CALENDAR = "inline-flex flex-col gap-ui-4";

export const CALENDAR_CAPTION = "flex h-calendar-step items-center gap-ui-4";

export const CALENDAR_CAPTION_LABEL =
  "min-w-0 flex-1 text-center font-sans text-caption font-section whitespace-nowrap text-foreground";

export const CALENDAR_CAPTION_WORDS = "block animate-calendar-title";

export const CALENDAR_STEP =
  "m-0 grid size-calendar-step flex-none cursor-press grid-cols-1 place-items-center rounded-calendar-day border-0 bg-transparent p-0 text-soft-foreground transition-colors duration-(--ui-duration-hover) ease-motion-exit hover:not-aria-disabled:bg-muted hover:not-aria-disabled:text-foreground aria-disabled:cursor-default aria-disabled:opacity-disabled [&>svg]:size-control-icon";

export const CALENDAR_MONTH_GRID = "table-fixed border-separate border-spacing-0";

export const CALENDAR_WEEKDAY =
  "h-calendar-weekday w-calendar-cell p-0 text-center font-sans text-tag font-tag text-soft-foreground";

export const CALENDAR_WEEKS: Readonly<Record<CalendarTurn, string>> = {
  [CALENDAR_TURN.NEXT]: "animate-calendar-next",
  [CALENDAR_TURN.PREVIOUS]: "animate-calendar-previous",
};

export const CALENDAR_DAY = "w-calendar-cell bg-clip-content px-0 py-ui-2";

export const CALENDAR_RANGE: Readonly<Record<CalendarPlace, string>> = {
  [CALENDAR_PLACE.SINGLE]: "",
  [CALENDAR_PLACE.START]:
    "bg-linear-to-r from-transparent from-50% to-fill-selected to-50% last:rounded-e-control",
  [CALENDAR_PLACE.END]:
    "bg-linear-to-l from-transparent from-50% to-fill-selected to-50% first:rounded-s-control",
  [CALENDAR_PLACE.BETWEEN]: "bg-fill-selected first:rounded-s-control last:rounded-e-control",
};

export const CALENDAR_DAY_BUTTON =
  "relative m-0 mx-auto flex size-calendar-day cursor-press items-center justify-center rounded-calendar-day border-0 bg-transparent p-0 font-sans text-caption tabular-nums transition-[background-color,color,transform] duration-(--ui-duration-quick) ease-motion-exit active:not-disabled:scale-[0.94]";

export const CALENDAR_DAY_FACE = {
  OPEN: "hover:bg-muted",
  OFF: "cursor-default opacity-disabled",
  PICKED: "animate-calendar-pick bg-accent-fill font-emphasis",
} as const;

export const CALENDAR_DAY_INK = {
  PICKED: "text-on-accent",
  QUIET: "text-soft-foreground",
  OWN: "text-foreground",
} as const;

export const CALENDAR_TODAY =
  "font-emphasis after:absolute after:bottom-ui-4 after:left-1/2 after:size-calendar-dot after:-translate-x-1/2 after:rounded-full after:bg-current after:opacity-60 after:content-['']";
