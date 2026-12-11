import { ENTITY_KIND, type EntityKind } from "@repo/features/entity-kind";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import {
  BANNER_LOOK,
  Badge,
  Banner,
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  CARD_FLING,
  CardStack,
  type CardStackAct,
  CHOICE_BAR_LOOK,
  CHOICE_BAR_SIZE,
  CHOICE_LOOK,
  ChannelMessage,
  ChoiceBar,
  ChoiceList,
  EMPTY_STATE_ACTION_LOOK,
  EmptyState,
  FeedCard,
  GROUP_LOOK,
  GroupHeader,
  GroupSectionBody,
  QuietWords,
  STATUS_TONE,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TIME_LOOK,
  Time,
} from "@repo/ui";
import { ACTOR_KIND, ACTOR_STATE } from "@repo/ui/actor-model";
import { GLYPH } from "@repo/ui/icons";
import { ReplayMask, ReplayUnmask } from "@repo/ui/session-replay-marks";
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { ACTOR_SIZE, ActorMark } from "../actor-ref.js";
import { useAppCommand } from "../app-commands.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import {
  ARRIVING_ASK,
  PRIORITY_ASKS,
  PRIORITY_PLACE,
  PRIORITY_TIER,
  type PriorityAsk,
  type PriorityPlace,
  type PriorityTier,
} from "./inbox-priority-fixture.js";

const PRIORITY_WORDS = {
  SORT: "Sort Needs you",
  BY_PRIORITY: "Priority",
  BY_RECENT: "Recent",
  RANKED: "Ranked by Chief of Staff",
  FROZEN: "Order holds while you're here",
  REPRIORITIZE: "Re-prioritize",
  ARRIVED_ONE: "1 new ask since Chief of Staff ranked this.",
  ARRIVED_MANY: "new asks since Chief of Staff ranked this.",
  NEEDS_YOU: "Needs you",
  HANDLED: "Handled",
  LET_COS: "Let CoS handle",
  COS_TOOK: "Chief of Staff took it",
  SNOOZED: "Snoozed until tomorrow",
  YOU_CHOSE: "You chose",
  SAMPLE: "Sample asks · prototype",
  ANSWER: "Answer",
  ALL_DONE: "Done",
  WHY: "Why now",
} as const;

const TIER_WORDS = {
  [PRIORITY_TIER.NOW]: "Now",
  [PRIORITY_TIER.NEXT]: "Next",
  [PRIORITY_TIER.LATER]: "Later · Batched",
} as const satisfies Record<PriorityTier, string>;

const TRIAGE_WORDS = {
  STACK: "Decisions in Chief of Staff's order",
  PREVIOUS: "Previous decision",
  NEXT: "Skip to the next decision",
  SKIP: "Skip",
  SNOOZE: "Snooze",
  CAUGHT_UP: "All caught up",
  START_OVER: "Start over",
} as const;

const SORT = {
  PRIORITY: "priority",
  RECENT: "recent",
} as const;

type Sort = (typeof SORT)[keyof typeof SORT];

const SETTLED_BY = {
  ANSWER: "answer",
  COS: "cos",
  SNOOZE: "snooze",
} as const;

type SettledBy = (typeof SETTLED_BY)[keyof typeof SETTLED_BY];

interface Settled {
  readonly by: SettledBy;
  readonly choice: string | undefined;
}

interface Answering extends Settled {
  readonly id: string;
}

const ARRIVES_AFTER_MS = 12_000;

const ADVANCE_AFTER_MS = 420;

const MINUTE_MS = 60_000;

const TIERS = [PRIORITY_TIER.NOW, PRIORITY_TIER.NEXT, PRIORITY_TIER.LATER] as const;

const PLACE_ENTITY = {
  [PRIORITY_PLACE.TASK]: ENTITY_KIND.PLAN,
  [PRIORITY_PLACE.PULL_REQUEST]: ENTITY_KIND.PULL_REQUEST,
  [PRIORITY_PLACE.MANAGER]: ENTITY_KIND.AGENT,
} as const satisfies Record<PriorityPlace, EntityKind>;

function settledWords(settled: Settled): string {
  if (settled.by === SETTLED_BY.COS) return PRIORITY_WORDS.COS_TOOK;

  if (settled.by === SETTLED_BY.SNOOZE) return PRIORITY_WORDS.SNOOZED;

  return `${PRIORITY_WORDS.YOU_CHOSE} ${settled.choice ?? PRIORITY_WORDS.ALL_DONE}`;
}

function ranked(asks: readonly PriorityAsk[]): readonly PriorityAsk[] {
  return TIERS.flatMap((tier) => asks.filter((ask) => ask.tier === tier));
}

function byRecent(asks: readonly PriorityAsk[]): readonly PriorityAsk[] {
  return [...asks].sort((one, other) => one.minutesAgo - other.minutesAgo);
}

interface BundleParts {
  readonly done: ReadonlySet<string>;
  readonly onDone: (id: string) => void;
}

const BundlePartsContext = createContext<BundleParts>({
  done: new Set(),
  onDone: () => undefined,
});

function useSettledAsks() {
  const [settled, setSettled] = useState<ReadonlyMap<string, Settled>>(() => new Map());
  const [done, setDone] = useState<ReadonlySet<string>>(() => new Set());

  const settle = (ask: PriorityAsk, by: SettledBy, choice?: string) =>
    setSettled((was) => (was.has(ask.id) ? was : new Map(was).set(ask.id, { by, choice })));

  const reset = () => {
    setSettled(new Map());
    setDone(new Set());
  };

  const parts: BundleParts = { done, onDone: (id) => setDone((was) => new Set(was).add(id)) };

  return { settled, settle, reset, parts };
}

function useArrival(shown: boolean): boolean {
  const [arrived, setArrived] = useState(false);

  useEffect(() => {
    if (!shown || arrived) return undefined;
    const timer = setTimeout(() => setArrived(true), ARRIVES_AFTER_MS);

    return () => clearTimeout(timer);
  }, [shown, arrived]);

  return arrived;
}

function AskFrom({ ask, at }: { ask: PriorityAsk; at: number }): React.JSX.Element {
  return (
    <ChannelMessage
      avatar={
        <ActorMark
          actor={{
            kind: ACTOR_KIND.AGENT,
            name: ask.from,
            provider: undefined,
            state: ACTOR_STATE.REST,
          }}
          size={ACTOR_SIZE.CARD}
        />
      }
      name={ask.from}
      at={<Time at={at} look={TIME_LOOK.DAY} />}
      sentAt={at}
    >
      <Text>{ask.question}</Text>
    </ChannelMessage>
  );
}

function AskAnswer({
  ask,
  settled,
  onAnswer,
}: {
  ask: PriorityAsk;
  settled: Settled | undefined;
  onAnswer: (choice: string) => void;
}): ReactNode {
  const { done: parts, onDone } = useContext(BundlePartsContext);

  if (settled !== undefined) {
    return <QuietWords>{settledWords(settled)}</QuietWords>;
  }

  if (ask.parts.length > 0) {
    const doPart = (id: string) => {
      const next = new Set(parts).add(id);
      onDone(id);

      if (ask.parts.every((part) => next.has(part.id))) onAnswer(PRIORITY_WORDS.ALL_DONE);
    };

    return (
      <div className="flex min-w-0 flex-col gap-tight-gap">
        {ask.parts.map((part) => (
          <div key={part.id} className="flex min-w-0 items-center justify-between gap-icon-gap">
            <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} truncate>
              {part.words}
            </Text>
            {parts.has(part.id) ? (
              <QuietWords>{PRIORITY_WORDS.ALL_DONE}</QuietWords>
            ) : (
              <Button
                variant={BUTTON_VARIANT.OUTLINE}
                size={BUTTON_SIZE.COMPACT}
                onClick={() => doPart(part.id)}
              >
                {part.act}
              </Button>
            )}
          </div>
        ))}
        {ask.bundleAct === undefined ? null : (
          <div className="flex justify-end">
            <Button variant={BUTTON_VARIANT.PRIMARY} onClick={() => onAnswer(ask.bundleAct ?? "")}>
              {ask.bundleAct}
            </Button>
          </div>
        )}
      </div>
    );
  }

  return (
    <ChoiceList
      legend={PRIORITY_WORDS.ANSWER}
      options={ask.options.map((option) => ({ value: option, label: option }))}
      value={[]}
      look={CHOICE_LOOK.PILL}
      onChange={(picked) => {
        const [choice] = picked;

        if (choice !== undefined) onAnswer(choice);
      }}
    />
  );
}

function PriorityCard({
  ask,
  rank,
  at,
  settled,
  fresh,
  showWhy,
  offersCos,
  onSettle,
}: {
  ask: PriorityAsk;
  rank: number | undefined;
  at: number;
  settled: Settled | undefined;
  fresh: boolean;
  showWhy: boolean;
  offersCos: boolean;
  onSettle: (by: SettledBy, choice?: string) => void;
}): React.JSX.Element {
  return (
    <FeedCard
      place={ask.place}
      title={ask.title}
      glyph={<EntityGlyph kind={PLACE_ENTITY[ask.placeKind]} />}
      unread={settled === undefined}
      need={settled === undefined && rank !== undefined ? ask.reason : undefined}
      mark={
        rank === undefined ? null : (
          <Badge
            tone={fresh ? STATUS_TONE.ATTENTION : STATUS_TONE.NEUTRAL}
          >{`#${String(rank)}`}</Badge>
        )
      }
      actions={
        settled === undefined && offersCos ? (
          <Button
            variant={BUTTON_VARIANT.QUIET}
            size={BUTTON_SIZE.COMPACT}
            icon={<GLYPH.MANAGER />}
            onClick={() => onSettle(SETTLED_BY.COS)}
          >
            {PRIORITY_WORDS.LET_COS}
          </Button>
        ) : null
      }
    >
      <AskFrom ask={ask} at={at} />
      {showWhy && settled === undefined ? (
        <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          {`${PRIORITY_WORDS.WHY}: ${ask.why}`}
        </Text>
      ) : null}
      <AskAnswer
        ask={ask}
        settled={settled}
        onAnswer={(choice) => onSettle(SETTLED_BY.ANSWER, choice)}
      />
    </FeedCard>
  );
}

function useAsksAt(): ReadonlyMap<string, number> {
  const [asksAt] = useState(() => {
    const now = Date.now();

    return new Map(
      [...PRIORITY_ASKS, ARRIVING_ASK].map((ask) => [ask.id, now - ask.minutesAgo * MINUTE_MS]),
    );
  });

  return asksAt;
}

function SortBar({
  sort,
  onSort,
  rankedAt,
  onReprioritize,
}: {
  sort: Sort;
  onSort: (sort: Sort) => void;
  rankedAt: number;
  onReprioritize: () => void;
}): React.JSX.Element {
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-icon-gap">
      <ChoiceBar
        label={PRIORITY_WORDS.SORT}
        items={[
          { value: SORT.PRIORITY, label: PRIORITY_WORDS.BY_PRIORITY, icon: <GLYPH.GOAL /> },
          { value: SORT.RECENT, label: PRIORITY_WORDS.BY_RECENT, icon: <GLYPH.TIME /> },
        ]}
        value={sort}
        look={CHOICE_BAR_LOOK.SEGMENTED}
        size={CHOICE_BAR_SIZE.COMPACT}
        onChange={onSort}
      />
      {sort === SORT.PRIORITY ? (
        <span className="flex min-w-0 items-center gap-icon-gap">
          <QuietWords>
            {PRIORITY_WORDS.RANKED} <Time at={rankedAt} look={TIME_LOOK.AGO} /> ·{" "}
            {PRIORITY_WORDS.FROZEN}
          </QuietWords>
          <Button
            variant={BUTTON_VARIANT.QUIET}
            size={BUTTON_SIZE.COMPACT}
            icon={<GLYPH.RETRY />}
            onClick={onReprioritize}
          >
            {PRIORITY_WORDS.REPRIORITIZE}
          </Button>
        </span>
      ) : (
        <QuietWords>{PRIORITY_WORDS.SAMPLE}</QuietWords>
      )}
    </div>
  );
}

export function InboxPriority({
  head,
  shown,
}: {
  head: ReactNode;
  shown: boolean;
}): React.JSX.Element {
  const asksAt = useAsksAt();
  const { settled, settle, parts } = useSettledAsks();
  const arrived = useArrival(shown);
  const [sort, setSort] = useState<Sort>(SORT.PRIORITY);
  const [frozen, setFrozen] = useState<readonly PriorityAsk[]>(() => ranked(PRIORITY_ASKS));
  const [rankedAt, setRankedAt] = useState(() => Date.now());
  const [handledOpen, setHandledOpen] = useState(false);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(() => new Set());

  const arriving = arrived && !frozen.some((ask) => ask.id === ARRIVING_ASK.id);
  const pending = arriving && !settled.has(ARRIVING_ASK.id) ? [ARRIVING_ASK] : [];
  const settledArrival = arriving && settled.has(ARRIVING_ASK.id) ? [ARRIVING_ASK] : [];

  const reprioritize = () => {
    const open = frozen.filter((ask) => !settled.has(ask.id));
    const done = frozen.filter((ask) => settled.has(ask.id));
    setFrozen([...ranked([...pending, ...open]), ...done]);
    setFresh(new Set(pending.map((ask) => ask.id)));
    setRankedAt(Date.now());
  };

  const listed =
    sort === SORT.PRIORITY
      ? [...frozen, ...settledArrival]
      : byRecent([...frozen, ...pending, ...settledArrival]);

  const open = listed.filter((ask) => !settled.has(ask.id));
  const handled = listed.filter((ask) => settled.has(ask.id));
  const rankOf = new Map(ranked(open).map((ask, at) => [ask.id, at + 1]));

  const card = (ask: PriorityAsk, ranking: boolean) => (
    <PriorityCard
      key={ask.id}
      ask={ask}
      rank={ranking ? rankOf.get(ask.id) : undefined}
      at={asksAt.get(ask.id) ?? rankedAt}
      settled={settled.get(ask.id)}
      fresh={fresh.has(ask.id)}
      showWhy={false}
      offersCos
      onSettle={(by, choice) => settle(ask, by, choice)}
    />
  );

  const cards = (asks: readonly PriorityAsk[], ranking: boolean) => (
    <ReplayMask>
      <GroupSectionBody>
        <div className="flex min-w-0 flex-col gap-block-gap">
          {asks.map((ask) => card(ask, ranking))}
        </div>
      </GroupSectionBody>
    </ReplayMask>
  );

  return (
    <BundlePartsContext.Provider value={parts}>
      <div className="flex min-h-0 flex-1 flex-col">
        {head}
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex min-h-full w-full max-w-page-measure flex-col gap-section-gap px-list-inset pt-section-gap pb-list-inset">
            <ReplayUnmask>
              <SortBar
                sort={sort}
                onSort={setSort}
                rankedAt={rankedAt}
                onReprioritize={reprioritize}
              />
            </ReplayUnmask>
            {sort === SORT.PRIORITY && pending.length > 0 ? (
              <Banner
                look={BANNER_LOOK.CARD}
                tone={STATUS_TONE.ATTENTION}
                glyph={<GLYPH.INBOX />}
                actions={
                  <Button
                    variant={BUTTON_VARIANT.OUTLINE}
                    size={BUTTON_SIZE.COMPACT}
                    onClick={reprioritize}
                  >
                    {PRIORITY_WORDS.REPRIORITIZE}
                  </Button>
                }
              >
                {pending.length === 1
                  ? PRIORITY_WORDS.ARRIVED_ONE
                  : `${String(pending.length)} ${PRIORITY_WORDS.ARRIVED_MANY}`}
              </Banner>
            ) : null}
            {sort === SORT.PRIORITY ? (
              TIERS.map((tier) => {
                const inTier = open.filter((ask) => ask.tier === tier);

                return inTier.length === 0 ? null : (
                  <ReplayUnmask key={tier}>
                    <GroupHeader
                      look={GROUP_LOOK.SECTION}
                      label={TIER_WORDS[tier]}
                      count={{ value: inTier.length }}
                    >
                      {cards(inTier, true)}
                    </GroupHeader>
                  </ReplayUnmask>
                );
              })
            ) : (
              <ReplayUnmask>
                <GroupHeader
                  look={GROUP_LOOK.SECTION}
                  label={PRIORITY_WORDS.NEEDS_YOU}
                  count={{ value: open.length }}
                >
                  {cards(open, false)}
                </GroupHeader>
              </ReplayUnmask>
            )}
            {handled.length === 0 ? null : (
              <ReplayUnmask>
                <GroupHeader
                  look={GROUP_LOOK.SECTION}
                  label={PRIORITY_WORDS.HANDLED}
                  count={{ value: handled.length }}
                  fold={{ open: handledOpen, onOpenChange: setHandledOpen }}
                >
                  {handledOpen ? cards(handled, false) : null}
                </GroupHeader>
              </ReplayUnmask>
            )}
          </div>
        </div>
      </div>
    </BundlePartsContext.Provider>
  );
}

function stackHolds(frame: HTMLElement | null): boolean {
  if (frame === null || frame.closest("[hidden]") !== null) return false;
  const focused = document.activeElement;

  return focused === null || focused === document.body || frame.contains(focused);
}

function counted(count: number, one: string, many: string): string {
  return `${String(count)} ${count === 1 ? one : many}`;
}

function tally(settled: ReadonlyMap<string, Settled>): string {
  const count = (by: SettledBy) => [...settled.values()].filter((one) => one.by === by).length;
  const calls = counted(count(SETTLED_BY.ANSWER), "call", "calls");
  const snoozed = count(SETTLED_BY.SNOOZE);

  return `You made ${calls}, Chief of Staff took ${String(count(SETTLED_BY.COS))}, and ${String(snoozed)} ${snoozed === 1 ? "waits" : "wait"} until tomorrow.`;
}

export function InboxTriage({
  head,
  shown,
}: {
  head: ReactNode;
  shown: boolean;
}): React.JSX.Element {
  const frame = useRef<HTMLDivElement | null>(null);
  const asksAt = useAsksAt();
  const arrived = useArrival(shown);
  const { settled, settle, reset, parts } = useSettledAsks();
  const [skipped, setSkipped] = useState<readonly string[]>([]);
  const [answering, setAnswering] = useState<Answering | undefined>(undefined);

  const queue = ranked(arrived ? [ARRIVING_ASK, ...PRIORITY_ASKS] : PRIORITY_ASKS);
  const open = queue.filter((ask) => !settled.has(ask.id));

  const order = [
    ...open.filter((ask) => !skipped.includes(ask.id)),
    ...skipped.flatMap((id) => open.filter((ask) => ask.id === id)),
  ];

  const current = order[0];
  const holds = () => stackHolds(frame.current);

  const skip = () => {
    if (current === undefined || answering !== undefined) return;
    setSkipped((was) => [...was.filter((id) => id !== current.id), current.id]);
  };

  const back = () => {
    const last = skipped.at(-1);

    if (last !== undefined) setSkipped((was) => was.slice(0, -1));
  };

  const settleCurrent = (by: SettledBy, choice?: string) => {
    if (current === undefined || answering !== undefined) return;

    if (by !== SETTLED_BY.ANSWER) {
      settle(current, by, choice);

      return;
    }

    setAnswering({ id: current.id, by, choice });
    setTimeout(() => {
      settle(current, by, choice);
      setAnswering(undefined);
    }, ADVANCE_AFTER_MS);
  };

  const live = shown && current !== undefined;
  useAppCommand(APP_COMMAND.NEXT_INBOX_ITEM, live ? () => holds() && skip() : undefined, holds);
  useAppCommand(APP_COMMAND.PREVIOUS_INBOX_ITEM, live ? () => holds() && back() : undefined, holds);
  useAppCommand(
    APP_COMMAND.REMIND_ME,
    live ? () => holds() && settleCurrent(SETTLED_BY.SNOOZE) : undefined,
    holds,
  );

  if (current === undefined) {
    return (
      <div ref={frame} className="flex min-h-0 flex-1 flex-col">
        {head}
        <EmptyState
          icon={<GLYPH.DONE />}
          title={TRIAGE_WORDS.CAUGHT_UP}
          replayUnmasked
          action={{
            label: TRIAGE_WORDS.START_OVER,
            look: EMPTY_STATE_ACTION_LOOK.QUIET,
            icon: <GLYPH.RETRY />,
            onClick: () => {
              reset();
              setSkipped([]);
            },
          }}
        >
          {tally(settled)}
        </EmptyState>
      </div>
    );
  }

  const acts: readonly CardStackAct[] = [
    {
      label: TRIAGE_WORDS.SKIP,
      icon: <GLYPH.CARRY_ON />,
      command: APP_COMMAND.NEXT_INBOX_ITEM,
      fling: CARD_FLING.BACK,
      onAct: skip,
    },
    {
      label: TRIAGE_WORDS.SNOOZE,
      icon: <GLYPH.TIME />,
      command: APP_COMMAND.REMIND_ME,
      onAct: () => settleCurrent(SETTLED_BY.SNOOZE),
    },
    {
      label: PRIORITY_WORDS.LET_COS,
      icon: <GLYPH.MANAGER />,
      primary: true,
      fling: CARD_FLING.ON,
      onAct: () => settleCurrent(SETTLED_BY.COS),
    },
  ];

  const rank = queue.filter((ask) => !settled.has(ask.id)).indexOf(current) + 1;

  return (
    <div ref={frame} className="flex min-h-0 flex-1 flex-col">
      {head}
      <BundlePartsContext.Provider value={parts}>
        <CardStack
          label={TRIAGE_WORDS.STACK}
          cardKey={current.id}
          place={{
            at: 1,
            total: order.length,
            settled: settled.size,
            whole: queue.length,
          }}
          previous={{
            label: TRIAGE_WORDS.PREVIOUS,
            onStep: skipped.length > 0 ? back : undefined,
          }}
          next={{
            label: TRIAGE_WORDS.NEXT,
            onStep: order.length > 1 ? skip : undefined,
          }}
          acts={acts}
          flings={{
            [CARD_FLING.BACK]: { label: TRIAGE_WORDS.SKIP, onFling: skip },
            [CARD_FLING.ON]: {
              label: PRIORITY_WORDS.LET_COS,
              onFling: () => settleCurrent(SETTLED_BY.COS),
            },
          }}
          holdsKeys={() => shown && holds()}
        >
          <ReplayMask>
            <PriorityCard
              ask={current}
              rank={rank}
              at={asksAt.get(current.id) ?? Date.now()}
              settled={answering?.id === current.id ? answering : undefined}
              fresh={current.id === ARRIVING_ASK.id}
              showWhy
              offersCos={false}
              onSettle={settleCurrent}
            />
          </ReplayMask>
        </CardStack>
      </BundlePartsContext.Provider>
    </div>
  );
}
