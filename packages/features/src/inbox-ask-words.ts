import { INBOX_ASK, type InboxAsk, type InboxAskRead } from "./inbox-wire.js";
import { PRODUCT_NAME } from "./product-name.js";

/**
 * inbox-ask-words.ts -- what an Inbox ask asks, in the words its box leads with: the one name the box, the list's row, and the agent's transcript say it by; and what an unfinished answer lacks, in the words its refused send says it by.
 */

/** What parts the words, as a row's preview parts them. */
const PART = " · ";

/**
 * What an ask says it asks: a pick of one or several, steps with how many
 * the steps given tick, fields, or the reply's own words. Steps name no
 * count where none are given, as on a settled ask or an agent's post, or
 * where the ask shows one alone, the item's title standing for a to-do
 * that named none.
 */
export function askHeadWords(
  ask: InboxAsk | InboxAskRead,
  ticked: readonly number[] | undefined,
): string {
  switch (ask.type) {
    case INBOX_ASK.DECIDE:
      return ask.multiple === true ? "Pick any" : "Pick one";
    case INBOX_ASK.DO: {
      const shown = Math.max(ask.steps.length, 1);

      if (ticked === undefined || shown === 1) return "Steps";
      const count = new Set(ticked.filter((at) => at < shown)).size;

      return `Steps${PART}${count} of ${shown}`;
    }

    case INBOX_ASK.ANSWER:
      return ask.fields === undefined ? "Your answer" : "Fill in";
  }
}

/** What an ask of words alone asks for, as its row and its refused send say it. */
export const WRITE_AN_ANSWER = "Write an answer";

/** What an ask of fields asks for, the fields it names in its order: "Fill in Host, Port". */
export function fillInWords(labels: readonly string[]): string {
  return `Fill in ${labels.join(", ")}`;
}

/** What an open ask's answer still lacks: an option picked, a field filled, or the developer's own words. */
export const INBOX_MISSING = {
  OPTION: "option",
  FIELD: "field",
  WORDS: "words",
} as const;

/** What the answer lacks; a field's by its label. */
export type InboxMissing =
  | { readonly kind: typeof INBOX_MISSING.OPTION }
  | { readonly kind: typeof INBOX_MISSING.FIELD; readonly label: string }
  | { readonly kind: typeof INBOX_MISSING.WORDS };

/** Why a send of an unfinished answer was refused, as one sentence naming what it lacks: "Pick an option.", "Fill in Host.", "Write an answer." */
export function missingWords(missing: InboxMissing): string {
  switch (missing.kind) {
    case INBOX_MISSING.OPTION:
      return "Pick an option.";
    case INBOX_MISSING.FIELD:
      return `${fillInWords([missing.label])}.`;
    case INBOX_MISSING.WORDS:
      return `${WRITE_AN_ANSWER}.`;
  }
}

/** What a `do` ask's step of a fence alone is named by, by its place from the first at 0, since it says nothing of its own. */
export function unnamedStep(at: number): string {
  return `Step ${at + 1}`;
}

/** What the presses closing an open `do` ask say, the one going ahead first. */
export const ASK_PRESS = {
  DONE: "Mark done",
  NOT_DONE: "Couldn't do it",
} as const;

/**
 * What a thread's box says: its line under an open question's controls,
 * which are the answer, its note going beside it; its line where no
 * controls stand over it, a reply's own words; and its round Send.
 */
export const INBOX_BOX_WORDS = {
  NOTE_PLACEHOLDER: "Add a note",
  REPLY_PLACEHOLDER: "Reply",
  SEND: "Send",
  /** What settles a notice that waits on the reader's nod without messaging its agent. */
  GOT_IT: "Got it",
  /** What Send reads while the box starts a new thread with the thread's agent rather than replying. */
  START_THREAD: "Start thread",
  /** What the box's line asks for while it starts a new thread. */
  NEW_THREAD_PLACEHOLDER: "Start a new thread",
  /** What the choice that turns the next send into a new thread says before the agent's name. */
  SEND_AS_NEW: "Send as a new thread to",
} as const;

/**
 * What a member's close of a thread without an answer is called wherever it
 * is offered. Note that it is not called Close, because the bar of a side
 * panel or a window standing it full screen already holds a Close that only
 * puts the panel away, and its mark is never Close's ×.
 */
export const RESOLVE = "Resolve";

/** What an ask's card says where its type is one this build does not know, the box still replying. */
export const NEWER_APP_ASK = `Answer this in a newer ${PRODUCT_NAME}.`;
