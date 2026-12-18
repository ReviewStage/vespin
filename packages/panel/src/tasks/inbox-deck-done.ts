import {
  DECK_DONE,
  type DeckCard,
  deckDone,
  deckHandled,
  deckUnhandled,
  type InboxDeck,
} from "@repo/features/inbox-deck-model";
import type { InboxRow } from "@repo/features/inbox-digest";
import type { InboxAnyHolder } from "@repo/features/inbox-list-model";
import { READ_MARK } from "@repo/features/read-mark";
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
