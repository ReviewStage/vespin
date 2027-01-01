export const WORDS_END = "\u2063";

export const SELECTABLE_ID = {
  WORDS: "selectable-words",
  CELL: "selectable-cell",
  CARD: "selectable-card",
  CARD_KEY: "selectable-card-key",
} as const;

export type SelectableId = (typeof SELECTABLE_ID)[keyof typeof SELECTABLE_ID];
