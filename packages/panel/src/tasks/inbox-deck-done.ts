import {
  DECK_DONE,
  type DeckCard,
  deckCardSent,
  deckDone,
  deckHandled,
  deckSendFinishes,
  deckUnhandled,
  type InboxDeck,
} from "@repo/features/inbox-deck-model";
import { type InboxRow, inboxRowOf } from "@repo/features/inbox-digest";
import type { InboxAnyHolder } from "@repo/features/inbox-list-model";
import { READ_MARK } from "@repo/features/read-mark";
import type { DeckSettled } from "./deck-sent.js";
import type { InboxResolver } from "./inbox-close.js";
import type { FeedActs } from "./inbox-feed.js";
import type { InboxReadMarks } from "./use-inbox-read-marks.js";

export interface DeckDoneDoors {
  readonly resolve: InboxResolver;
  readonly marks: InboxReadMarks;
  readonly acts: FeedActs;
  readonly onDeck: (change: (held: InboxDeck) => InboxDeck) => void;
}

export function finishDeckCard(
  card: DeckCard<InboxAnyHolder, InboxRow>,
  doors: DeckDoneDoors,
): void {
  doors.onDeck((held) => deckHandled(held, card));
  settleDeckCard(card, doors);
}

function settleDeckCard(
  card: DeckCard<InboxAnyHolder, InboxRow>,
  { resolve, marks, acts, onDeck }: DeckDoneDoors,
): void {
  const act = deckDone(card);
  const unhandled = () => onDeck((held) => deckUnhandled(held, card));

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

export function sendDeckCard(
  card: DeckCard<InboxAnyHolder, InboxRow>,
  doors: DeckDoneDoors,
  answered: string | undefined,
): DeckSettled | undefined {
  if (!deckSendFinishes(card, answered)) return undefined;

  doors.onDeck((held) => deckHandled(held, card));

  return (taken, sent) => {
    if (!taken) {
      doors.onDeck((held) => deckUnhandled(held, card));

      return;
    }

    if (sent === undefined) {
      settleDeckCard(card, doors);

      return;
    }

    doors.onDeck((held) => deckHandled(held, card, sent.updatedAt));
    settleDeckCard(deckCardSent(card, inboxRowOf(sent)), doors);
  };
}
