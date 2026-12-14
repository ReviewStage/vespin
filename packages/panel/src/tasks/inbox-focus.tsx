import {
  DECK_DONE,
  DECK_START,
  type DeckCard,
  type DeckPlace,
  type DeckTrail,
  deckCards,
  deckDone,
  deckHandled,
  deckPassAgain,
  deckSkipped,
  deckTrailBack,
  deckTrailCard,
  deckTrailed,
  deckTrailForward,
  deckTrailStart,
  deckUnhandled,
  deckView,
  EMPTY_INBOX_DECK,
  type InboxDeck,
} from "@repo/features/inbox-deck-model";
import type { InboxRow } from "@repo/features/inbox-digest";
import { FEED_ENTRY, inboxFeedEntries } from "@repo/features/inbox-feed-model";
import type { InboxAnyHolder, InboxGroup } from "@repo/features/inbox-list-model";
import {
  PRIORITY_GROUP,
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
import { agoText } from "@repo/features/time-format";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import {
  Badge,
  CARD_FLING,
  Card,
  CardStack,
  type CardStackAct,
  CHOICE_BAR_LOOK,
  CHOICE_BAR_SIZE,
  ChoiceBar,
  EMPTY_STATE_ACTION_LOOK,
  EmptyState,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  useMinute,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayMask, ReplayUnmask } from "@repo/ui/session-replay-marks";
import { Fragment, type ReactNode, useMemo, useRef, useState } from "react";
import { useAppCommand } from "../app-commands.js";
import { useInboxResolver } from "./inbox-close.js";
import {
  type CardDoors,
  type FeedCardRanked,
  InboxFocusCard,
  useFeedActs,
  type ViewedThread,
} from "./inbox-feed.js";
import { FocusCaughtUp } from "./inbox-focus-caught-up.js";
import { useFocusSteps } from "./inbox-focus-steps.js";
import {
  FOCUS_CHECKPOINT_START,
  FOCUS_CHECKPOINT_WORDS,
  type FocusTier,
  focusCheckpointed,
  focusCheckpointPassed,
  focusContinueWords,
  focusTierPlace,
  focusUpNextWords,
} from "./inbox-focus-tier.js";
import { useInboxHandOff } from "./inbox-hand-off.js";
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

const CHECKPOINT_KEY = "now-clear";

const NO_FAILED_AGENTS: readonly never[] = [];

type FocusCard = DeckCard<InboxAnyHolder, InboxRow>;

type FocusRow = InboxRow;

interface FocusRank {
  readonly at: number;
  readonly group: FocusTier;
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

function rankedHint(rankedAt: number | undefined, now: number): string {
  return rankedAt === undefined
    ? PRIORITY_WORDS.NOT_RANKED
    : `${PRIORITY_WORDS.RANKED_BY} ${PRIORITY_WORDS.CHIEF_OF_STAFF} · ${agoText(rankedAt, now)}`;
}

function OrderBar({
  order,
  onOrder,
  rankedAt,
  now,
}: {
  order: PriorityOrder;
  onOrder: (order: PriorityOrder) => void;
  rankedAt: number | undefined;
  now: number;
}): React.JSX.Element {
  return (
    <ChoiceBar
      label={PRIORITY_WORDS.ORDER}
      items={[
        {
          value: PRIORITY_ORDER.PRIORITY,
          label: PRIORITY_ORDER_WORDS[PRIORITY_ORDER.PRIORITY],
          icon: <GLYPH.GOAL />,
          hint: order === PRIORITY_ORDER.PRIORITY ? rankedHint(rankedAt, now) : undefined,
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
  return (
    <Fragment key={props.tasks.workspace?.id}>
      <FocusDeck key={props.order} {...props} />
    </Fragment>
  );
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

  const { remaining, at, current, pass } = view;
  const [trail, setTrail] = useState<DeckTrail<InboxAnyHolder, InboxRow>>(deckTrailStart);

  const queue = remaining.map((card) => ({
    key: card.key,
    tier:
      ranking && ranks !== undefined
        ? (rankOf(card, ranks)?.group ?? PRIORITY_GROUP.UNRANKED)
        : undefined,
  }));

  const tiers = queue.map(({ tier }) => tier);
  const [checkpoint, setCheckpoint] = useState(FOCUS_CHECKPOINT_START);
  const checked = focusCheckpointed(checkpoint, queue, current === undefined ? undefined : at);

  if (checked !== checkpoint) setCheckpoint(checked);

  const trailed = checked.holding ? trail : deckTrailed(trail, current);

  if (trailed !== trail) setTrail(trailed);

  const liveKey = current?.key;
  const earlier = deckTrailCard(trailed, ordered, liveKey);
  const backTo = deckTrailBack(trailed, liveKey);
  const forwardTo = deckTrailForward(trailed, liveKey);

  const clearing = checked.holding && earlier === undefined && current !== undefined;
  const proceed = () => setCheckpoint(focusCheckpointPassed);

  const skipPast = (card: FocusCard) => setDeck((held) => deckSkipped(held, card));

  const reviewSkipped = () => {
    setDeck(deckPassAgain(view));
    setCheckpoint(FOCUS_CHECKPOINT_START);
    setPlace(DECK_START);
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
  const acting = earlier ?? current;
  const unhandled = acting !== undefined && remaining.some((card) => card.key === acting.key);
  const [openEarlier, setOpenEarlier] = useState<string | undefined>(undefined);
  const earlierKey = earlier?.key;

  if (earlierKey !== undefined && unhandled && openEarlier !== earlierKey)
    setOpenEarlier(earlierKey);

  if (openEarlier !== undefined && openEarlier === earlierKey && !unhandled) {
    setOpenEarlier(undefined);

    if (forwardTo !== undefined) setTrail(forwardTo);
  }

  const keyed = (run: (() => void) | undefined) =>
    shown && run !== undefined ? () => (holds() ? run() : undefined) : undefined;

  const back = backTo === undefined ? undefined : () => setTrail(backTo);

  const forward = clearing
    ? proceed
    : forwardTo !== undefined
      ? () => setTrail(forwardTo)
      : current !== undefined
        ? () => skipPast(current)
        : undefined;

  const finish = clearing || acting === undefined || !unhandled ? undefined : () => done(acting);

  useFocusSteps({ back: shown ? back : undefined, forward: shown ? forward : undefined }, holds);
  useAppCommand(APP_COMMAND.RESOLVE, keyed(finish), holds);

  const lead = (
    <OrderBar order={order} onOrder={onOrder} rankedAt={opened?.snapshot.rankedAt} now={now} />
  );

  const caughtUp = pass.ended || (remaining.length === 0 && pass.done > 0);

  if (acting === undefined && caughtUp && !failed) {
    return (
      <div ref={frame} className="flex min-h-0 flex-1 flex-col">
        {head}
        <ReplayUnmask>
          <FocusCaughtUp
            pass={pass}
            back={back}
            onReview={reviewSkipped}
            onDone={onLeave}
            holdsKeys={() => shown && holds()}
            lead={lead}
          />
        </ReplayUnmask>
      </div>
    );
  }

  if (acting === undefined) {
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

  if (clearing) {
    const onward = focusContinueWords(tiers[at]);

    return (
      <div ref={frame} className="flex min-h-0 flex-1 flex-col">
        {head}
        <ReplayUnmask>
          <CardStack
            label={FOCUS_WORDS.STACK}
            cardKey={CHECKPOINT_KEY}
            place={undefined}
            previous={{ label: FOCUS_WORDS.PREVIOUS, onStep: back }}
            next={{ label: onward, onStep: proceed }}
            acts={[
              {
                label: onward,
                icon: <GLYPH.CARRY_ON />,
                primary: true,
                fling: CARD_FLING.ON,
                onAct: proceed,
              },
            ]}
            flings={{
              [CARD_FLING.BACK]: { label: onward, onFling: proceed },
              [CARD_FLING.ON]: { label: onward, onFling: proceed },
            }}
            holdsKeys={() => shown && holds()}
            lead={lead}
          >
            <Card>
              <EmptyState icon={<GLYPH.DONE />} title={FOCUS_CHECKPOINT_WORDS.TITLE} replayUnmasked>
                {focusUpNextWords(tiers)}
              </EmptyState>
            </Card>
          </CardStack>
        </ReplayUnmask>
      </div>
    );
  }

  const shownAt = remaining.findIndex((card) => card.key === acting.key);

  const handed = ranking && unhandled ? handsOff(acting, readerId) : undefined;
  const rank = ranks === undefined ? undefined : rankOf(acting, ranks);

  const stackActs: readonly CardStackAct[] = [
    {
      label: FOCUS_WORDS.SKIP,
      icon: <GLYPH.CARRY_ON />,
      command: APP_COMMAND.NEXT_INBOX_ITEM,
      fling: CARD_FLING.BACK,
      onAct: () => forward?.(),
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
    ...(finish === undefined
      ? []
      : [
          {
            label: FOCUS_WORDS.DONE,
            icon: <GLYPH.DONE />,
            command: APP_COMMAND.RESOLVE,
            primary: true,
            fling: CARD_FLING.ON,
            onAct: finish,
          },
        ]),
  ];

  return (
    <div ref={frame} className="flex min-h-0 flex-1 flex-col">
      {head}
      <ReplayUnmask>
        <CardStack
          label={FOCUS_WORDS.STACK}
          cardKey={acting.key}
          place={focusTierPlace(tiers, shownAt)}
          previous={{ label: FOCUS_WORDS.PREVIOUS, onStep: back }}
          next={{ label: FOCUS_WORDS.NEXT, onStep: forward }}
          acts={stackActs}
          flings={{
            [CARD_FLING.BACK]: { label: FOCUS_WORDS.SKIP, onFling: () => forward?.() },
            [CARD_FLING.ON]: { label: FOCUS_WORDS.DONE, onFling: finish ?? (() => forward?.()) },
          }}
          holdsKeys={() => shown && holds()}
          lead={lead}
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
