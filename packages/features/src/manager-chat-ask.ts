// manager-chat-ask.ts -- the ask a Manager's chat message carries: the Manager's own Inbox item whose key is the message's id, and where its ask stands for the reader.

import { AGENT_KIND, type AgentKind } from "./agent-wire.js";
import { answerOf } from "./inbox-draft.js";
import { type InboxKnownAsk, knownAsk, readersItem } from "./inbox-list-model.js";
import {
  INBOX_ASK_STATUS,
  INBOX_STATUS,
  type InboxAnswers,
  type InboxItem,
  type InboxMessage,
  type InboxPerson,
  inboxWaitsOn,
  openAskOf,
} from "./inbox-wire.js";

/**
 * A Manager's chat message id: eight lowercase hex digits, which is also a
 * valid Inbox key. Note that a key the agent named by hand, a slug, never
 * reads as one, so today's items never match a message.
 */
const CHAT_MESSAGE_ID = /^[0-9a-f]{8}$/u;

/** Where a chat message's ask stands for the reader. */
export const CHAT_ASK = {
  /** Open, waiting on the reader, who answers it in the thread's box. */
  READER: "reader",
  /** Open, waiting on another member, held still under the message. */
  OTHER: "other",
  /** Answered, the answer left on the message. */
  ANSWERED: "answered",
} as const;

/** A chat message's ask as its message and thread draw it. */
export type ChatAsk =
  | { readonly kind: typeof CHAT_ASK.READER; readonly item: InboxItem; readonly ask: InboxKnownAsk }
  | {
      readonly kind: typeof CHAT_ASK.OTHER;
      readonly item: InboxItem;
      readonly ask: InboxKnownAsk;
      readonly waitsOn: InboxPerson;
    }
  | {
      readonly kind: typeof CHAT_ASK.ANSWERED;
      readonly item: InboxItem;
      readonly ask: InboxKnownAsk;
      readonly answers: InboxAnswers;
      /** The member's message that answered it, its note and files with it. */
      readonly reply: InboxMessage;
    };

/** The chat message an item's ask stands on, a thread's root or a reply in it: its key, where the key is a chat message's id; none for a key of any other shape. */
export function chatAskMessage(item: Pick<InboxItem, "key">): string | undefined {
  return CHAT_MESSAGE_ID.test(item.key) ? item.key : undefined;
}

/** The chat message a row of `item` opens the thread of, root or reply: its key, where its agent is a Manager (`kind`) and the key a chat message's id; none for any other item. */
export function managerAskMessage(
  item: Pick<InboxItem, "key">,
  kind: AgentKind | undefined,
): string | undefined {
  return kind === AGENT_KIND.MANAGER ? chatAskMessage(item) : undefined;
}

/** A Manager's items that stand on a chat message, by the message's id; `items` are the Manager's own, on no task. */
export function chatAsksByMessage(
  items: readonly InboxItem[],
  managerId: string,
): ReadonlyMap<string, InboxItem> {
  const byMessage = new Map<string, InboxItem>();

  for (const item of items) {
    const message = item.agentId === managerId ? chatAskMessage(item) : undefined;

    if (message !== undefined) byMessage.set(message, item);
  }

  return byMessage;
}

/** The answered ask of an answered item, as its last answer left it; none where the read carries no answer to a known ask. */
function answeredAsk(item: InboxItem): ChatAsk | undefined {
  const thread = item.thread ?? [];
  const asked = thread.findLast((message) => message.ask?.status === INBOX_ASK_STATUS.ANSWERED);
  const reply = asked === undefined ? undefined : answerOf(thread, asked.id);
  const answers = reply?.answers;

  if (asked?.ask === undefined || reply === undefined || answers === undefined) return undefined;

  return knownAsk(asked.ask)
    ? { kind: CHAT_ASK.ANSWERED, item, ask: asked.ask, answers, reply }
    : undefined;
}

/**
 * Where `item`'s ask stands for `readerId`: open and theirs, open and
 * another member's, or answered; none where it asks nothing (a notice), asks
 * what this build does not know, or was taken back.
 */
export function chatAskOf(item: InboxItem, readerId: string | undefined): ChatAsk | undefined {
  if (item.status === INBOX_STATUS.ANSWERED) return answeredAsk(item);

  const asking = item.status === INBOX_STATUS.OPEN ? openAskOf(item.thread ?? []) : undefined;
  const ask = asking !== undefined && knownAsk(asking.ask) ? asking.ask : undefined;

  if (ask === undefined) return undefined;

  const waitsOn = inboxWaitsOn(item);

  return readersItem(item, readerId) || waitsOn === undefined
    ? { kind: CHAT_ASK.READER, item, ask }
    : { kind: CHAT_ASK.OTHER, item, ask, waitsOn };
}
