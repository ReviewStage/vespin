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
import {
  PRIORITY_GROUP_WORDS,
  PRIORITY_ORDER,
  PRIORITY_ORDER_WORDS,
  PRIORITY_WORDS,
  type PriorityLaid,
  type PriorityOrder,
  type PriorityState,
  priorityLaid,
  priorityOpened,
} from "@repo/features/inbox-priority-model";
import {
  INBOX_STATUS,
  type InboxItem,
  type InboxPriority,
  inboxWaitsOn,
} from "@repo/features/inbox-wire";
import { HAND_OFF_WORDS } from "@repo/features/inbox-write-words";
import { READ_MARK } from "@repo/features/read-mark";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import {
  Badge,
  CARD_FLING,
  CardStack,
  type CardStackAct,
  CHOICE_BAR_LOOK,
  CHOICE_BAR_SIZE,
  ChoiceBar,
  EMPTY_STATE_ACTION_LOOK,
  EmptyState,
  QuietWords,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TIME_LOOK,
  Time,
  useMinute,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayMask, ReplayUnmask } from "@repo/ui/session-replay-marks";
import { type ReactNode, useMemo, useRef, useState } from "react";
import { useAppCommand } from "../app-commands.js";
import { useInboxResolver } from "./inbox-close.js";
import {
  type CardDoors,
  type FeedCardRanked,
  InboxFocusCard,
  useFeedActs,
  type ViewedThread,
} from "./inbox-feed.js";
import { useInboxHandOff } from "./inbox-hand-off.js";
import { useChiefOfStaffChip } from "./inbox-priority.js";
import type { AgentsControl } from "./use-agents.js";
import { useFeedThreads } from "./use-feed-threads.js";
import type { InboxReadMarks } from "./use-inbox-read-marks.js";
import type { TasksControl } from "./use-tasks-tab.js";

const FOCUS_WORDS = {
  STACK: "Inbox cards",
  PREVIOUS: "Previous card",
  NEXT: "Skip to the next card",
  DONE: "Done",
  SKIP: "Skip",
  ZERO_TITLE: "Inbox zero",
  ZERO_BODY: "You went through every card. New asks land here as agents send them.",
  ZERO_BACK: "Back to the feed",
  FAILED_TITLE: "Couldn't load your Inbox",
  RETRY: "Try again",
  WHY_NOW: "Why now",
} as const;

const NO_FAILED_AGENTS: readonly never[] = [];

type FocusCard = DeckCard<InboxAnyHolder, InboxRow>;

type FocusRow = InboxRow;

interface FocusRank {
  readonly at: number;
  readonly group: keyof typeof PRIORITY_GROUP_WORDS;
  readonly priority: InboxPriority | undefined;
}

function recentFirst(cards: readonly FocusCard[]): readonly FocusCard[] {
  return cards.toSorted((one, other) => other.activityAt - one.activityAt);
}

function cardItems(card: FocusCard): readonly FocusRow[] {
  return card.kind === FEED_ENTRY.TASK_THREAD ? [card.item] : card.asks.map(({ item }) => item);
}

function cardRows(cards: readonly FocusCard[]): readonly FocusRow[] {
  return [...new Map(cards.flatMap(cardItems).map((item) => [item.id, item])).values()];
}

function priorityRanks(laid: PriorityLaid<FocusRow>): ReadonlyMap<string, FocusRank> {
  const ranks = new Map<string, FocusRank>();

  for (const { group, cards } of laid.sections) {
    for (const { rows, priority } of cards) {
      for (const row of rows) ranks.set(row.id, { at: ranks.size, group, priority });
    }
  }

  return ranks;
}

function rankOf(card: FocusCard, ranks: ReadonlyMap<string, FocusRank>): FocusRank | undefined {
  return cardItems(card)
    .flatMap((item) => {
      const rank = ranks.get(item.id);

      return rank === undefined ? [] : [rank];
    })
    .toSorted((one, other) => one.at - other.at)[0];
}

function priorityFirst(
  cards: readonly FocusCard[],
  ranks: ReadonlyMap<string, FocusRank>,
): readonly FocusCard[] {
  const ranked = cards.flatMap((card) => {
    const rank = rankOf(card, ranks);

    return rank === undefined ? [] : [{ card, at: rank.at }];
  });

  return [
    ...ranked.toSorted((one, other) => one.at - other.at).map(({ card }) => card),
    ...cards.filter((card) => rankOf(card, ranks) === undefined),
  ];
}

function rankedCard(card: FocusCard, rank: FocusRank | undefined): FeedCardRanked | undefined {
  if (rank === undefined || card.kind !== FEED_ENTRY.TASK_THREAD) return undefined;
  const why = rank.priority?.why;

  return {
    mark: <Badge>{PRIORITY_GROUP_WORDS[rank.group]}</Badge>,
    need: rank.priority?.reason,
    why:
      why === undefined ? undefined : (
        <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          {`${FOCUS_WORDS.WHY_NOW}: ${why}`}
        </Text>
      ),
  };
}

function handsOff(card: FocusCard, readerId: string | undefined): FocusRow | undefined {
  if (card.kind !== FEED_ENTRY.TASK_THREAD || readerId === undefined) return undefined;
  const { item } = card;

  return item.status === INBOX_STATUS.OPEN && inboxWaitsOn(item)?.userId === readerId
    ? item
    : undefined;
}

function OrderBar({
  order,
  onOrder,
  rankedAt,
  chief,
}: {
  order: PriorityOrder;
  onOrder: (order: PriorityOrder) => void;
  rankedAt: number | undefined;
  chief: ReactNode;
}): React.JSX.Element {
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-icon-gap">
      <ChoiceBar
        label={PRIORITY_WORDS.ORDER}
        items={[
          {
            value: PRIORITY_ORDER.PRIORITY,
            label: PRIORITY_ORDER_WORDS[PRIORITY_ORDER.PRIORITY],
            icon: <GLYPH.GOAL />,
          },
          {
            value: PRIORITY_ORDER.RECENT,
            label: PRIORITY_ORDER_WORDS[PRIORITY_ORDER.RECENT],
            icon: <GLYPH.TIME />,
          },
        ]}
        value={order}
        look={CHOICE_BAR_LOOK.SEGMENTED}
        size={CHOICE_BAR_SIZE.COMPACT}
        onChange={onOrder}
      />
      {order === PRIORITY_ORDER.PRIORITY ? (
        <QuietWords>
          {rankedAt === undefined ? (
            PRIORITY_WORDS.NOT_RANKED
          ) : (
            <>
              {PRIORITY_WORDS.RANKED_BY} {chief} <Time at={rankedAt} look={TIME_LOOK.AGO} />
            </>
          )}
        </QuietWords>
      ) : null}
    </div>
  );
}

function stackHolds(frame: HTMLElement | null): boolean {
  if (frame === null || frame.closest("[hidden]") !== null) return false;
  const focused = document.activeElement;

  return focused === null || focused === document.body || frame.contains(focused);
}

interface FocusProps {
  readonly groups: readonly InboxGroup<InboxAnyHolder>[];
  readonly whole: ReadonlyMap<string, InboxItem>;
  readonly tasks: TasksControl;
  readonly agents: AgentsControl;
  readonly marks: InboxReadMarks;
  readonly reading: boolean;
  readonly failed: boolean;
  readonly onRetry: () => void;
  readonly shown: boolean;
  readonly head: ReactNode;
  readonly order: PriorityOrder;
  readonly onOrder: (order: PriorityOrder) => void;
  readonly onViewThread: (viewed: ViewedThread) => void;
  readonly onLeave: () => void;
}

export function InboxFocus(props: FocusProps): React.JSX.Element {
  return <FocusDeck key={props.order} {...props} />;
}

function FocusDeck({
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
  order,
  onOrder,
  onViewThread,
  onLeave,
}: FocusProps): React.JSX.Element {
  const frame = useRef<HTMLDivElement | null>(null);
  const readerId = tasks.me;
  const now = useMinute();
  const { threads, pending } = useFeedThreads(readerId, tasks.workspace?.id);
  const acts = useFeedActs(marks);
  const resolve = useInboxResolver();
  const handOff = useInboxHandOff();
  const chief = useChiefOfStaffChip(tasks, agents.models);
  const ranking = order === PRIORITY_ORDER.PRIORITY;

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

  const rows = useMemo(() => cardRows(cards), [cards]);
  const [opened, setOpened] = useState<PriorityState | undefined>(undefined);

  if (ranking && opened === undefined && !reading && !pending) setOpened(priorityOpened(rows, now));

  const ranks = useMemo(
    () => (opened === undefined ? undefined : priorityRanks(priorityLaid(opened, rows, now))),
    [opened, rows, now],
  );

  const ordered = useMemo(() => {
    if (!ranking) return cards;

    return ranks === undefined ? [] : priorityFirst(cards, ranks);
  }, [ranking, cards, ranks]);

  const [deck, setDeck] = useState<InboxDeck>(EMPTY_INBOX_DECK);
  const [place, setPlace] = useState<DeckPlace>(DECK_START);
  const view = deckView(deck, ordered, place, now);

  if (view.deck !== deck) setDeck(view.deck);

  if (view.place !== place) setPlace(view.place);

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

  const letChief = (card: FocusCard, item: FocusRow) => {
    setDeck((held) => deckHandled(held, card));
    handOff(item, () => setDeck((held) => deckUnhandled(held, card)));
  };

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
  const handed = ranking ? handsOff(acting, readerId) : undefined;
  const rank = ranks === undefined ? undefined : rankOf(acting, ranks);

  const stackActs: readonly CardStackAct[] = [
    {
      label: FOCUS_WORDS.SKIP,
      icon: <GLYPH.CARRY_ON />,
      command: APP_COMMAND.NEXT_INBOX_ITEM,
      fling: CARD_FLING.BACK,
      onAct: () => skipPast(acting),
    },
    ...(handed === undefined
      ? []
      : [
          {
            label: HAND_OFF_WORDS.ACT,
            icon: <GLYPH.MANAGER />,
            onAct: () => letChief(acting, handed),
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
          lead={
            <OrderBar
              order={order}
              onOrder={onOrder}
              rankedAt={opened?.snapshot.rankedAt}
              chief={chief}
            />
          }
        >
          <ReplayMask>
            <InboxFocusCard
              card={acting}
              whole={whole}
              doors={doors}
              ranked={ranking ? rankedCard(acting, rank) : undefined}
            />
          </ReplayMask>
        </CardStack>
      </ReplayUnmask>
    </div>
  );
}
