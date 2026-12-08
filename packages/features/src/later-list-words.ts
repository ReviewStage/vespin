import { LATER_FILTER, type LaterFilter } from "./later-model.js";

export const LATER_LIST_WORDS = {
  TITLE: "Later",
  COMPLETE: "Mark complete",
  UNCOMPLETE: "Mark incomplete",
  READING: "Reading Later…",
  NOT_READ: "Couldn't read Later",
  FILTERS: "Show",
} as const;

export const LATER_FILTER_LABEL = {
  [LATER_FILTER.OVERDUE]: "Overdue",
  [LATER_FILTER.UPCOMING]: "Upcoming",
  [LATER_FILTER.NO_REMINDER]: "No reminder",
  [LATER_FILTER.COMPLETED]: "Completed",
} as const satisfies Record<LaterFilter, string>;

export const LATER_FILTER_EMPTY = {
  [LATER_FILTER.OVERDUE]: "Nothing overdue",
  [LATER_FILTER.UPCOMING]: "No upcoming reminders",
  [LATER_FILTER.NO_REMINDER]: "Nothing saved without a reminder",
  [LATER_FILTER.COMPLETED]: "Nothing completed",
} as const satisfies Record<LaterFilter, string>;
