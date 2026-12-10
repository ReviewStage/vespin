import { LATER_FILTER, type LaterFilter } from "./later-model.js";
import { loadingWords, readFailedWords } from "./words.js";

export const LATER_LIST_WORDS = {
  TITLE: "Later",
  READING: loadingWords("Later"),
  NOT_READ: readFailedWords("Later"),
  EMPTY: "Nothing set aside for later",
} as const;

export const LATER_SECTIONS = [
  LATER_FILTER.OVERDUE,
  LATER_FILTER.UPCOMING,
  LATER_FILTER.NO_REMINDER,
] as const satisfies readonly LaterFilter[];

export type LaterSection = (typeof LATER_SECTIONS)[number];

export const LATER_SECTION_LABEL = {
  [LATER_FILTER.OVERDUE]: "Overdue",
  [LATER_FILTER.UPCOMING]: "Upcoming",
  [LATER_FILTER.NO_REMINDER]: "Set aside",
} as const satisfies Record<LaterSection, string>;

export type LaterSectionsOpen = Readonly<Record<LaterSection, boolean>>;

export const LATER_SECTIONS_OPEN_AT_FIRST: LaterSectionsOpen = {
  [LATER_FILTER.OVERDUE]: true,
  [LATER_FILTER.UPCOMING]: true,
  [LATER_FILTER.NO_REMINDER]: true,
};
