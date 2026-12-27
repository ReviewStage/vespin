export const CLIPBOARD_FLAVOR = {
  PLAIN: "text/plain",
  HTML: "text/html",
  MARKDOWN: "application/x-vespin-markdown",
} as const;

export const COPIED_CHIP = {
  ATTRIBUTE: "data-chip",
  TARGET: "data-target",
  MENTION: "mention",
  FILE: "fileChip",
} as const;

export const COPIED_MESSAGE = "data-vespin-markdown";

export const SAFE_LINK = /^(?:https?:\/\/|mailto:)/iu;
