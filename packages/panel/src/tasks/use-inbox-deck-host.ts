import {
  type DeckCard,
  deckCards,
  EMPTY_INBOX_DECK,
  type InboxDeck,
} from "@repo/features/inbox-deck-model";
import type { InboxRow } from "@repo/features/inbox-digest";
import { inboxFeedEntries } from "@repo/features/inbox-feed-model";
import type { InboxAnyHolder, InboxGroup } from "@repo/features/inbox-list-model";
import { useMinute } from "@repo/ui";
import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useCallback,
  useMemo,
  useRef,
  useState,
} from "react";
import type { DeckSettled } from "./deck-sent.js";
import { useInboxResolver } from "./inbox-close.js";
import {
  type DeckDoneDoors,
  type DeckDoneWords,
  finishDeckCard,
  readDeckCard,
  sendDeckCard,
} from "./inbox-deck-done.js";
import { type CardDoors, type FeedTasks, useFeedActs, type ViewedThread } from "./inbox-feed.js";
import { cardsHeld } from "./inbox-zero.js";
import type { AgentsControl } from "./use-agents.js";
import { useFeedThreads } from "./use-feed-threads.js";
import type { InboxReadMarks } from "./use-inbox-read-marks.js";

export type InboxDeckCard = DeckCard<InboxAnyHolder, InboxRow>;

export interface InboxDeckHostProps {
  readonly groups: readonly InboxGroup<InboxAnyHolder>[];
  readonly tasks: FeedTasks;
  readonly agents: AgentsControl;
  readonly marks: InboxReadMarks;
  readonly shown: boolean;
  readonly onViewThread?: ((viewed: ViewedThread) => void) | undefined;
  readonly managerId?: string | undefined;
}

export interface InboxDeckHost {
  readonly frame: RefObject<HTMLDivElement | null>;
  readonly now: number;
  readonly pending: boolean;
  readonly cards: readonly InboxDeckCard[];
  readonly hadCards: boolean;
  readonly doors: CardDoors;
  readonly deck: InboxDeck;
  readonly setDeck: Dispatch<SetStateAction<InboxDeck>>;
  readonly finishCard: (card: InboxDeckCard, words?: DeckDoneWords) => void;
  readonly readCard: (card: InboxDeckCard) => void;
  readonly sendCard: (card: InboxDeckCard, answered: string | undefined) => DeckSettled | undefined;
  readonly holds: () => boolean;
  readonly keyed: (run: (() => void) | undefined) => (() => void) | undefined;
}

const NO_FAILED_AGENTS: readonly never[] = [];

function recentFirst(cards: readonly InboxDeckCard[]): readonly InboxDeckCard[] {
  return cards.toSorted((one, other) => other.activityAt - one.activityAt);
}

function frameHolds(frame: HTMLElement | null): boolean {
  if (frame === null || frame.closest("[hidden]") !== null) return false;
  const focused = document.activeElement;

  return focused === null || focused === document.body || frame.contains(focused);
}

export function useInboxDeckHost({
  groups,
  tasks,
  agents,
  marks,
  shown,
  onViewThread,
  managerId,
}: InboxDeckHostProps): InboxDeckHost {
  const frame = useRef<HTMLDivElement | null>(null);
  const readerId = tasks.me;
  const now = useMinute();
  const { threads, pending } = useFeedThreads(readerId, tasks.workspace?.id);
  const acts = useFeedActs(marks);
  const resolve = useInboxResolver();
  const [deck, setDeck] = useState<InboxDeck>(EMPTY_INBOX_DECK);

  const doors: CardDoors = useMemo(
    () => ({ tasks, agents, acts, resolve, onViewThread }),
    [tasks, agents, acts, resolve, onViewThread],
  );

  const cards = useMemo(
    () =>
      recentFirst(
        deckCards(
          inboxFeedEntries({
            groups,
            threads,
            agents: NO_FAILED_AGENTS,
            readerId,
            now,
            managerId,
          }),
        ),
      ),
    [groups, threads, readerId, now, managerId],
  );

  const hadCards = cardsHeld(cards.length, tasks.workspace?.id, readerId);
  const deckDoors: DeckDoneDoors = { resolve, marks, acts, onDeck: setDeck };
  const holds = useCallback(() => frameHolds(frame.current), []);

  return {
    frame,
    now,
    pending,
    cards,
    hadCards,
    doors,
    deck,
    setDeck,
    finishCard: (card, words) => finishDeckCard(card, deckDoors, words),
    readCard: (card) => readDeckCard(card, deckDoors),
    sendCard: (card, answered) => sendDeckCard(card, deckDoors, answered),
    holds,
    keyed: (run) => (shown && run !== undefined ? () => (holds() ? run() : undefined) : undefined),
  };
}
