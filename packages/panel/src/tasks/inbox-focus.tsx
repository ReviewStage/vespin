import {
  DECK_DONE,
  DECK_START,
  type DeckCard,
  type DeckPlace,
  deckCards,
  deckDone,
  deckHandled,
  deckPlaceOf,
  deckStep,
  deckUnhandled,
  deckView,
  EMPTY_INBOX_DECK,
  type InboxDeck,
} from "@repo/features/inbox-deck-model";
import type { InboxRow } from "@repo/features/inbox-digest";
import { FEED_ENTRY, inboxFeedEntries } from "@repo/features/inbox-feed-model";
import type { InboxAnyHolder, InboxGroup } from "@repo/features/inbox-list-model";
import { REMIND_TIMES } from "@repo/features/inbox-remind-times";
import type { InboxItem } from "@repo/features/inbox-wire";
import { READ_MARK } from "@repo/features/read-mark";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import {
  CARD_FLING,
  CardStack,
  type CardStackAct,
  EMPTY_STATE_ACTION_LOOK,
  EmptyState,
  useMinute,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayMask, ReplayUnmask } from "@repo/ui/session-replay-marks";
import { type ReactNode, useMemo, useRef, useState } from "react";
import { useAppCommand } from "../app-commands.js";
import { useInboxResolver } from "./inbox-close.js";
import { type CardDoors, InboxFocusCard, useFeedActs, type ViewedThread } from "./inbox-feed.js";
import {
  chatLaterSubject,
  type MessageLater,
  useItemLaters,
  useMessageLaters,
} from "./message-later.js";
import type { AgentsControl } from "./use-agents.js";
import { useFeedThreads } from "./use-feed-threads.js";
import type { InboxReadMarks } from "./use-inbox-read-marks.js";
import type { TasksControl } from "./use-tasks-tab.js";

const FOCUS_WORDS = {
  STACK: "Inbox cards",
  PREVIOUS: "Previous card",
  NEXT: "Skip to the next card",
  DONE: "Done",
  LATER: "Later",
  SKIP: "Skip",
  ZERO_TITLE: "Inbox zero",
  ZERO_BODY: "You went through every card. New asks land here as agents send them.",
  ZERO_BACK: "Back to the feed",
  FAILED_TITLE: "Couldn't load your Inbox",
  RETRY: "Try again",
} as const;

const LATER_TIME = REMIND_TIMES[1];

const NO_FAILED_AGENTS: readonly never[] = [];

type FocusCard = DeckCard<InboxAnyHolder, InboxRow>;

function recentFirst(cards: readonly FocusCard[]): readonly FocusCard[] {
  return cards.toSorted((one, other) => other.activityAt - one.activityAt);
}

function stackHolds(frame: HTMLElement | null): boolean {
  if (frame === null || frame.closest("[hidden]") !== null) return false;
  const focused = document.activeElement;

  return focused === null || focused === document.body || frame.contains(focused);
}

function useCardLater(): (card: FocusCard) => MessageLater | undefined {
  const items = useItemLaters();
  const messages = useMessageLaters();

  return (card) =>
    card.kind === FEED_ENTRY.TASK_THREAD
      ? items(card.item)
      : messages(chatLaterSubject(card.thread.agentId, card.thread.rootId));
}

export function InboxFocus({
  groups,
  whole,
  tasks,
  agents,
  marks,
  reading,
  failed,
  onRetry,
  shown,
  head,
  onViewThread,
  onLeave,
}: {
  groups: readonly InboxGroup<InboxAnyHolder>[];
  whole: ReadonlyMap<string, InboxItem>;
  tasks: TasksControl;
  agents: AgentsControl;
  marks: InboxReadMarks;
  reading: boolean;
  failed: boolean;
  onRetry: () => void;
  shown: boolean;
  head: ReactNode;
  onViewThread: (viewed: ViewedThread) => void;
  onLeave: () => void;
}): React.JSX.Element {
  const frame = useRef<HTMLDivElement | null>(null);
  const readerId = tasks.me;
  const now = useMinute();
  const { threads, pending } = useFeedThreads(readerId, tasks.workspace?.id);
  const acts = useFeedActs(marks);
  const resolve = useInboxResolver();
  const laterOf = useCardLater();

  const doors: CardDoors = useMemo(
    () => ({ tasks, agents, acts, resolve, onViewThread }),
    [tasks, agents, acts, resolve, onViewThread],
  );

  const cards = useMemo(
    () =>
      recentFirst(
        deckCards(inboxFeedEntries({ groups, threads, agents: NO_FAILED_AGENTS, readerId, now })),
      ),
    [groups, threads, readerId, now],
  );

  const [deck, setDeck] = useState<InboxDeck>(EMPTY_INBOX_DECK);
  const [place, setPlace] = useState<DeckPlace>(DECK_START);
  const view = deckView(deck, cards, place, now);

  if (view.deck !== deck) setDeck(view.deck);

  const { remaining, at, current } = view;
  const latest = useRef(remaining);
  latest.current = remaining;

  const goTo = (next: DeckPlace | undefined) => {
    if (next !== undefined) setPlace(next);
  };

  const skipPast = (card: FocusCard) => {
    const held = latest.current;
    const from = held.findIndex((each) => each.key === card.key);

    if (from !== -1) goTo(deckStep(held, from, 1));
  };

  const done = (card: FocusCard) => {
    const act = deckDone(card);

    if (act.kind === DECK_DONE.RESOLVE) {
      resolve(act.items);

      return;
    }

    setDeck((held) => deckHandled(held, card));

    if (act.items.length > 0) {
      marks.onMarkEach(act.items, () => setDeck((held) => deckUnhandled(held, card)));
    }

    if (act.thread !== undefined) {
      acts.markAgent({
        agentId: act.thread.agentId,
        readMark: READ_MARK.READ,
        thread: act.thread.rootId,
      });
    }
  };

  const later = current === undefined ? undefined : laterOf(current);

  const putOff =
    later === undefined ? undefined : () => later.onLater(LATER_TIME?.at(Date.now()) ?? null);

  const holds = () => stackHolds(frame.current);
  const live = shown && current !== undefined;

  const keyed = (run: (() => void) | undefined) =>
    live && run !== undefined ? () => (holds() ? run() : undefined) : undefined;

  const skipCurrent = current === undefined ? undefined : () => skipPast(current);
  const doneCurrent = current === undefined ? undefined : () => done(current);

  useAppCommand(APP_COMMAND.NEXT_INBOX_ITEM, keyed(skipCurrent), holds);
  useAppCommand(
    APP_COMMAND.PREVIOUS_INBOX_ITEM,
    keyed(() => goTo(deckStep(remaining, at, -1))),
    holds,
  );
  useAppCommand(APP_COMMAND.RESOLVE, keyed(doneCurrent), holds);
  useAppCommand(APP_COMMAND.REMIND_ME, keyed(putOff), holds);

  if (current === undefined) {
    return (
      <div ref={frame} className="flex min-h-0 flex-1 flex-col">
        {head}
        {failed ? (
          <EmptyState
            icon={<GLYPH.FAILED />}
            title={FOCUS_WORDS.FAILED_TITLE}
            replayUnmasked
            alert
            action={{ label: FOCUS_WORDS.RETRY, icon: <GLYPH.RETRY />, onClick: onRetry }}
          />
        ) : null}
        {reading || pending || failed ? null : (
          <EmptyState
            icon={<GLYPH.DONE />}
            title={FOCUS_WORDS.ZERO_TITLE}
            replayUnmasked
            action={{
              label: FOCUS_WORDS.ZERO_BACK,
              look: EMPTY_STATE_ACTION_LOOK.QUIET,
              icon: <GLYPH.INBOX />,
              onClick: onLeave,
            }}
          >
            {FOCUS_WORDS.ZERO_BODY}
          </EmptyState>
        )}
      </div>
    );
  }

  const acting = current;

  const stackActs: readonly CardStackAct[] = [
    {
      label: FOCUS_WORDS.SKIP,
      icon: <GLYPH.CARRY_ON />,
      command: APP_COMMAND.NEXT_INBOX_ITEM,
      fling: CARD_FLING.BACK,
      onAct: () => skipPast(acting),
    },
    ...(putOff === undefined
      ? []
      : [
          {
            label: FOCUS_WORDS.LATER,
            icon: <GLYPH.TIME />,
            command: APP_COMMAND.REMIND_ME,
            onAct: putOff,
          },
        ]),
    {
      label: FOCUS_WORDS.DONE,
      icon: <GLYPH.DONE />,
      command: APP_COMMAND.RESOLVE,
      primary: true,
      fling: CARD_FLING.ON,
      onAct: () => done(acting),
    },
  ];

  return (
    <div ref={frame} className="flex min-h-0 flex-1 flex-col">
      {head}
      <ReplayUnmask>
        <CardStack
          label={FOCUS_WORDS.STACK}
          cardKey={acting.key}
          place={{ at: at + 1, total: remaining.length, settled: view.settled, whole: view.whole }}
          previous={{
            label: FOCUS_WORDS.PREVIOUS,
            onStep: at > 0 ? () => goTo(deckPlaceOf(remaining, at - 1)) : undefined,
          }}
          next={{
            label: FOCUS_WORDS.NEXT,
            onStep: remaining.length > 1 ? () => skipPast(acting) : undefined,
          }}
          acts={stackActs}
          flings={{
            [CARD_FLING.BACK]: { label: FOCUS_WORDS.SKIP, onFling: () => skipPast(acting) },
            [CARD_FLING.ON]: { label: FOCUS_WORDS.DONE, onFling: () => done(acting) },
          }}
          holdsKeys={() => shown && holds()}
        >
          <ReplayMask>
            <InboxFocusCard card={acting} whole={whole} doors={doors} />
          </ReplayMask>
        </CardStack>
      </ReplayUnmask>
    </div>
  );
}
