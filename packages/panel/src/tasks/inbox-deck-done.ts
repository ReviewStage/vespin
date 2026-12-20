import {
  DECK_DONE,
  type DeckCard,
  deckDone,
  deckHandled,
  deckUnhandled,
  type InboxDeck,
} from "@repo/features/inbox-deck-model";
import type { InboxRow } from "@repo/features/inbox-digest";
import { FEED_ENTRY } from "@repo/features/inbox-feed-model";
import type { InboxAnyHolder } from "@repo/features/inbox-list-model";
import { INBOX_STATUS } from "@repo/features/inbox-wire";
import { READ_MARK } from "@repo/features/read-mark";
import type { InboxResolver } from "./inbox-close.js";
import type { FeedActs } from "./inbox-feed.js";
import {
  chatLaterSubject,
  type ItemLaters,
  type MessageLater,
  type MessageLaters,
} from "./message-later.js";
import type { InboxReadMarks } from "./use-inbox-read-marks.js";

export interface DeckDoneDoors {
  readonly resolve: InboxResolver;
  readonly marks: InboxReadMarks;
  readonly acts: FeedActs;
  readonly onDeck: (change: (held: InboxDeck) => InboxDeck) => void;
}

export function finishDeckCard(
  card: DeckCard<InboxAnyHolder, InboxRow>,
  { resolve, marks, acts, onDeck }: DeckDoneDoors,
): void {
  const act = deckDone(card);
  const unhandled = () => onDeck((held) => deckUnhandled(held, card));

  onDeck((held) => deckHandled(held, card));

  if (act.kind === DECK_DONE.RESOLVE) {
    resolve(act.items, undefined, unhandled);

    return;
  }

  if (act.items.length > 0) marks.onMarkEach(act.items, unhandled);

  if (act.thread !== undefined) {
    acts.markAgent(
      {
        agentId: act.thread.agentId,
        readMark: READ_MARK.READ,
        thread: act.thread.rootId,
      },
      unhandled,
    );
  }
}

export interface DeckLaterDoors {
  readonly itemLaters: ItemLaters;
  readonly messageLaters: MessageLaters;
}

export function deckCardLater(
  card: DeckCard<InboxAnyHolder, InboxRow>,
  { itemLaters, messageLaters }: DeckLaterDoors,
): MessageLater | undefined {
  if (card.kind === FEED_ENTRY.TASK_THREAD) return itemLaters(card.item);

  const ask =
    card.asks.findLast(({ item }) => item.status === INBOX_STATUS.OPEN) ?? card.asks.at(-1);

  return ask === undefined
    ? messageLaters(chatLaterSubject(card.thread.agentId, card.thread.root.id))
    : itemLaters(ask.item);
}

export function laterDeckCard(
  card: DeckCard<InboxAnyHolder, InboxRow>,
  later: MessageLater,
  onDeck: DeckDoneDoors["onDeck"],
): void {
  onDeck((held) => deckHandled(held, card));
  later.onLater(null);
}
