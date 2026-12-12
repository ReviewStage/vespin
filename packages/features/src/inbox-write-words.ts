import { INBOX_STATUS, INBOX_TAKE_BACK, type InboxItem, type InboxStatus } from "./inbox-wire.js";
import { storedTitle } from "./plain-words.js";
import { countWords, TERM } from "./words.js";

export function markedNote(unread: boolean, landed: number, refused: number): string {
  const state = unread ? "unread" : "read";

  if (landed === 0) return `Could not mark ${countWords(refused, TERM.INBOX_ITEM)} ${state}`;
  const kept = `${countWords(landed, TERM.INBOX_ITEM)} marked ${state}`;

  return refused === 0 ? kept : `${kept}, ${refused} could not be`;
}

export function closedNote(landed: number, refused: number): string {
  return landed === 0
    ? `Could not resolve ${countWords(refused, TERM.INBOX_ITEM)}`
    : `${countWords(landed, TERM.INBOX_ITEM)} resolved, ${refused} could not be`;
}

export function acknowledgedNote(landed: number, refused: number): string {
  if (landed === 0) return `Could not confirm Got it for ${countWords(refused, TERM.INBOX_ITEM)}`;

  return `Got it: ${countWords(landed, TERM.INBOX_ITEM)}, ${refused} not confirmed`;
}

export const REMIND_REFUSED = {
  SET: "Could not set the reminder",
  CLEAR: "Could not remove the reminder",
} as const;

export const ACKNOWLEDGED_ONE = "Got it";

export const RESOLVED_ONE = "Resolved";

export function acknowledgedWords(items: readonly InboxItem[]): string {
  const [only] = items;

  return items.length === 1 && only !== undefined
    ? `${ACKNOWLEDGED_ONE}: “${storedTitle(only.title)}”`
    : `Got it: ${countWords(items.length, TERM.INBOX_ITEM)}`;
}

export function resolvedWords(items: readonly InboxItem[]): string {
  const [only] = items;

  return items.length === 1 && only !== undefined
    ? `${RESOLVED_ONE} “${storedTitle(only.title)}”`
    : `${countWords(items.length, TERM.INBOX_ITEM)} resolved`;
}

export const NOT_RESOLVED = {
  [INBOX_STATUS.OPEN]: "The agent changed this item before you resolved it.",
  [INBOX_STATUS.ANSWERED]: "This item was already answered.",
  [INBOX_STATUS.CLOSED]: "This item was already resolved.",
} as const satisfies Record<InboxStatus, string>;

export const HAND_OFF_WORDS = {
  ACT: "Let CoS handle",
  HANDED: "Handed to Chief of Staff",
  NO_CHIEF: "Chief of Staff isn't ready yet. Try again in a moment.",
  NOT_YOURS: "Only the member this waits on can hand it to Chief of Staff.",
} as const;

export const NOT_HANDED_OFF = {
  [INBOX_STATUS.OPEN]: "The agent changed this item before you handed it off.",
  [INBOX_STATUS.ANSWERED]: "This item was already answered.",
  [INBOX_STATUS.CLOSED]: "This item was already resolved.",
} as const satisfies Record<InboxStatus, string>;

export const NOT_ACKNOWLEDGED = "The agent changed this item first, so it is still open.";

export const TOOK_BACK = {
  ...INBOX_TAKE_BACK,
  UNREACHED: "unreached",
} as const;

export type TookBack = (typeof TOOK_BACK)[keyof typeof TOOK_BACK];

export interface UntakenWords {
  readonly unreached: string;
  readonly told: string;
  readonly movedOn: string;
}

export const RESOLVE_UNTAKEN = {
  unreached: "Could not undo resolving.",
  told: "Can't undo: the agent was already told.",
  movedOn: "Can't undo: it changed since you resolved it.",
} as const satisfies UntakenWords;

export const ACKNOWLEDGE_UNTAKEN = {
  unreached: "Could not undo Got it.",
  told: "Can't undo: the agent was already told.",
  movedOn: "Can't undo: it has changed since.",
} as const satisfies UntakenWords;

export function untakenSaid(answers: readonly TookBack[], words: UntakenWords): string | undefined {
  if (answers.includes(TOOK_BACK.UNREACHED)) return words.unreached;

  if (answers.includes(TOOK_BACK.TOLD)) return words.told;

  return answers.includes(TOOK_BACK.MOVED_ON) ? words.movedOn : undefined;
}
