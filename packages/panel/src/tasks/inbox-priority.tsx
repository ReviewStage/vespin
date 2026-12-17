import { messageFailureWords } from "@repo/features/agent-refusal-words";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import type { ListedAgent } from "@repo/features/agent-wire";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import type { InboxRow } from "@repo/features/inbox-digest";
import {
  type FeedCardMark,
  type FeedEntry,
  feedEntryRead,
  feedItemsMark,
  inboxFeedEntries,
} from "@repo/features/inbox-feed-model";
import {
  INBOX_FEED_EMPTY,
  INBOX_NOT_READ,
  type InboxAnyHolder,
  type InboxGroup,
  isUnread,
  readersItem,
} from "@repo/features/inbox-list-model";
import {
  PRIORITY_GROUP_WORDS,
  PRIORITY_LIST,
  PRIORITY_LIST_WORDS,
  PRIORITY_WORDS,
  type PriorityLaid,
  type PriorityList,
  type PriorityRecentRow,
  type PriorityState,
  priorityAwaited,
  priorityBannerWords,
  priorityHandled,
  priorityLaid,
  priorityNoted,
  priorityOpened,
  priorityRecent,
  priorityReprioritized,
} from "@repo/features/inbox-priority-model";
import { INBOX_REPLY, type InboxItem } from "@repo/features/inbox-wire";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import type { CatalogModel } from "@repo/features/models-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import {
  BANNER_LOOK,
  Banner,
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  CHOICE_BAR_LOOK,
  CHOICE_BAR_SIZE,
  CHOICE_LOOK,
  ChoiceBar,
  ChoiceList,
  ERROR_STATE_PLACEMENT,
  ErrorState,
  FeedCard,
  GROUP_LOOK,
  GroupHeader,
  GroupSectionBody,
  MetaReason,
  NewAboveFrame,
  QuietWords,
  STATUS_TONE,
  StandingMark,
  TEXT_ELEMENT,
  TEXT_VARIANT,
  Text,
  TIME_LOOK,
  Time,
  useMinute,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayMask, ReplayUnmask } from "@repo/ui/session-replay-marks";
import { inboxThreadTab } from "@repo/ui/tab-strip-model";
import {
  useVirtualRuns,
  VirtualRows,
  type VirtualRowsHandle,
  type VirtualRuns,
} from "@repo/ui/virtual-rows";
import {
  type Dispatch,
  memo,
  type ReactNode,
  type RefObject,
  type SetStateAction,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { unreachedAs } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { ActorRef } from "../actor-ref.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { unreadShown } from "../failure-report.js";
import { useFindOpen } from "../find-in-tab.js";
import { useMutationCalls } from "../mutation-calls.js";
import { showToast } from "../toast.js";
import { type FindRow, useVirtualFind } from "../virtual-find.js";
import { agentActor, agentName } from "./agent-model.js";
import { FeedViewReadsProvider } from "./feed-view-reads.js";
import {
  type CardDoors,
  type CardFoldPlaces,
  CardFoldsIn,
  FEED_CARD_ESTIMATE_PX,
  FEED_CARD_GAP_PX,
  FeedEntryCard,
  feedFindRow,
  feedFindRows,
  HandledOlderReach,
  HeldCardStates,
  InboxFeedSkeleton,
  openAsksOf,
  useCardDoors,
  useCardFold,
  useCardFoldPlaces,
  useEntryViewReads,
  ViewedCard,
  type ViewedThread,
} from "./inbox-feed.js";
import { InboxEmpty } from "./inbox-list.js";
import type { AgentsControl } from "./use-agents.js";
import { useFeedThreads } from "./use-feed-threads.js";
import type { InboxReadMarks } from "./use-inbox-read-marks.js";
import { useOpenPlace } from "./use-open-link.js";
import type { TasksControl } from "./use-tasks-tab.js";
import { useChiefOfStaff } from "./workspace-managers.js";

const unreached = unreachedAs(AGENT_CALL_FAILURE.UNANSWERED);

const NO_FIND_ROWS: readonly FindRow[] = [];

const NO_SHOWN_CARDS: readonly ShownCard[] = [];

const NOTHING_SENDING: ReadonlySet<string> = new Set();

const BUNDLE_WORDS = {
  OPEN: "Open",
  ASKS: "asks",
  REFUSED: "Some of these asks weren't answered. Open each to answer it.",
} as const;

const NO_FAILED_AGENTS: readonly never[] = [];

type PriorityEntry = FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>;

interface Listed {
  readonly rows: readonly InboxRow[];
  readonly entryOf: ReadonlyMap<string, PriorityEntry>;
}

function settledStanding(mark: FeedCardMark<never>): FeedCardMark<never> {
  return { ...mark, settled: mark.reason };
}

function listedRows(entries: readonly PriorityEntry[], readerId: string | undefined): Listed {
  const rows: InboxRow[] = [];
  const entryOf = new Map<string, PriorityEntry>();

  for (const entry of entries) {
    for (const item of feedEntryRead(entry).items) {
      if (entryOf.has(item.id) || !readersItem(item, readerId)) continue;
      entryOf.set(item.id, entry);
      rows.push(item);
    }
  }

  return { rows, entryOf };
}

const SHOWN_CARD = {
  ENTRY: "entry",
  BUNDLE: "bundle",
} as const;

type ShownCard =
  | {
      readonly kind: typeof SHOWN_CARD.ENTRY;
      readonly key: string;
      readonly entry: PriorityEntry;
      readonly handled: boolean;
      readonly reason: string | undefined;
    }
  | {
      readonly kind: typeof SHOWN_CARD.BUNDLE;
      readonly key: string;
      readonly bundle: string;
      readonly rows: readonly InboxRow[];
      readonly openRows: readonly InboxRow[];
      readonly handled: boolean;
      readonly reason: string | undefined;
      readonly doAll: readonly string[] | undefined;
    };

type LaidSection = PriorityLaid<InboxRow>["sections"][number];

type LaidCard = LaidSection["cards"][number];

interface ShownSection {
  readonly group: LaidSection["group"];
  readonly cards: readonly ShownCard[];
}

interface Placing {
  readonly take: (rows: readonly InboxRow[], handled: boolean) => readonly PriorityEntry[];
}

function entriesPlacing(
  entryOf: ReadonlyMap<string, PriorityEntry>,
  openRows: readonly InboxRow[],
): Placing {
  const placed = new Set<string>();
  const open = new Set(openRows.flatMap((row) => entryOf.get(row.id)?.key ?? []));

  const take = (rows: readonly InboxRow[], handled: boolean) =>
    rows.flatMap((row) => {
      const entry = entryOf.get(row.id);

      if (entry === undefined || placed.has(entry.key) || (handled && open.has(entry.key))) {
        return [];
      }

      placed.add(entry.key);

      return [entry];
    });

  return { take };
}

function entryCard(
  entry: PriorityEntry,
  handled: boolean,
  reason: string | undefined = undefined,
): ShownCard {
  return { kind: SHOWN_CARD.ENTRY, key: entry.key, entry, handled, reason };
}

function shownSections(
  laid: PriorityLaid<InboxRow>,
  entryOf: ReadonlyMap<string, PriorityEntry>,
): readonly ShownSection[] {
  const cards = laid.sections.flatMap((section) => section.cards);

  const placing = entriesPlacing(
    entryOf,
    cards.flatMap((card) => card.openRows),
  );

  const shown = (card: LaidCard): readonly ShownCard[] => {
    const reason = card.priority?.reason;

    if (card.rows.length === 1) {
      return placing
        .take(card.rows, card.handled)
        .map((entry) => entryCard(entry, card.handled, reason));
    }

    return [
      {
        kind: SHOWN_CARD.BUNDLE,
        key: card.key,
        bundle: card.priority?.bundle ?? card.key,
        rows: card.rows,
        openRows: card.openRows,
        handled: card.handled,
        reason,
        doAll: card.doAll,
      },
    ];
  };

  return laid.sections.flatMap((section) => {
    const each = section.cards.flatMap(shown);

    return each.length === 0 ? [] : [{ group: section.group, cards: each }];
  });
}

function shownRecent(
  recent: readonly PriorityRecentRow<InboxRow>[],
  entryOf: ReadonlyMap<string, PriorityEntry>,
): readonly ShownCard[] {
  const placing = entriesPlacing(
    entryOf,
    recent.flatMap((each) => (each.handled ? [] : [each.row])),
  );

  return recent.flatMap((each) =>
    placing.take([each.row], each.handled).map((entry) => entryCard(entry, each.handled)),
  );
}

function shownHandled(
  handled: readonly InboxRow[],
  rows: readonly InboxRow[],
  entryOf: ReadonlyMap<string, PriorityEntry>,
): readonly ShownCard[] {
  const settled = new Set(handled);

  const placing = entriesPlacing(
    entryOf,
    rows.filter((row) => !settled.has(row)),
  );

  return placing.take(handled, true).map((entry) => entryCard(entry, true));
}

function usePriorityState(
  rows: readonly InboxRow[],
  now: number,
  landed: boolean,
  shown: boolean,
): readonly [PriorityState | undefined, Dispatch<SetStateAction<PriorityState | undefined>>] {
  const [state, setState] = useState<PriorityState | undefined>(undefined);
  const [wasShown, setWasShown] = useState(shown);

  if (wasShown !== shown) {
    setWasShown(shown);

    if (shown) setState(undefined);
  }

  if (state === undefined && landed && shown) setState(priorityOpened(rows, now));

  if (state !== undefined) {
    const noted = priorityNoted(state, rows, now);

    if (noted !== state) setState(noted);
  }

  if (state?.asking !== undefined) {
    const awaited = priorityAwaited(state, rows, now);

    if (awaited !== state) setState(awaited);
  }

  return [state, setState];
}

function useDoAll(): (rows: readonly InboxRow[], choice: string) => Promise<void> {
  const { mutateAsync: send } = useMutationCalls(actMutation(ACT_KIND.AGENTS_INBOX_MESSAGE));

  return async (rows, choice) => {
    const answers = await Promise.all(
      rows.flatMap((row) => {
        const ask = row.digest.openAsks.at(-1);

        if (ask === undefined) return [];
        const clientKey = crypto.randomUUID();

        return [
          send({
            itemId: row.id,
            text: "",
            clientKey,
            revision: row.revision,
            answers: { ask: ask.id, reply: INBOX_REPLY.CHOSE, choices: [choice] },
          }).catch(unreached),
        ];
      }),
    );

    const refused = answers.find((answer) => "failure" in answer);

    if (refused === undefined || !("failure" in refused)) return;

    showToast({
      replayUnmasked: true,
      words:
        refused.failure === AGENT_CALL_FAILURE.UNANSWERED
          ? BUNDLE_WORDS.REFUSED
          : messageFailureWords(refused.failure),
      tone: STATUS_TONE.DANGER,
      failure: { surface: FAILURE_SURFACE.INBOX_ANSWER, cause: refused },
    });
  };
}

function useRankNow(
  workspaceId: string | undefined,
  setState: Dispatch<SetStateAction<PriorityState | undefined>>,
): (asked: PriorityState) => void {
  const { mutateAsync: rankNow } = useMutationCalls(actMutation(ACT_KIND.AGENTS_INBOX_RANK_NOW));

  const stopAsking = () =>
    setState((state) => (state === undefined ? state : { ...state, asking: undefined }));

  return (asked) => {
    setState(asked);

    if (asked.asking === undefined || workspaceId === undefined) return;

    void rankNow({ workspaceId })
      .catch(unreached)
      .then((answer) => {
        if ("failure" in answer) {
          stopAsking();
          showToast({
            replayUnmasked: true,
            words: messageFailureWords(answer.failure),
            tone: STATUS_TONE.DANGER,
            failure: { surface: FAILURE_SURFACE.INBOX_RANK, cause: answer },
          });

          return;
        }

        if (answer.queued) return;
        stopAsking();
        showToast({
          replayUnmasked: true,
          words: PRIORITY_WORDS.NOT_QUEUED,
          tone: STATUS_TONE.ATTENTION,
        });
      });
  };
}

function BundleCard({
  card,
  drawing,
}: {
  card: ShownCard & { readonly kind: typeof SHOWN_CARD.BUNDLE };
  drawing: Drawing;
}): React.JSX.Element {
  const { bundle, rows, openRows, reason, doAll, handled } = card;
  const answerAll = useDoAll();
  const now = useMinute();
  const fold = useCardFold(card.key, openAsksOf(rows));
  const { doors } = drawing;
  const readerId = doors.tasks.me;
  const sending = drawing.sending.has(bundle);

  const { onViewThread } = doors;

  return (
    <FeedCard
      place={`${String(rows.length)} ${BUNDLE_WORDS.ASKS}`}
      title={bundle}
      glyph={<EntityGlyph kind={ENTITY_KIND.INBOX_ITEM} />}
      unread={rows.some(isUnread)}
      need={reason}
      standing={handled ? settledStanding(feedItemsMark(rows, readerId, now)) : undefined}
      fold={fold}
    >
      <div className="flex min-w-0 flex-col gap-tight-gap">
        {rows.map((row) => {
          const mark = feedItemsMark([row], readerId, now);

          return (
            <div key={row.id} className="flex min-w-0 items-center justify-between gap-icon-gap">
              <span className="flex min-w-0 items-center gap-icon-gap-compact">
                <StandingMark standing={mark} />
                <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} truncate>
                  {row.title}
                </Text>
                {mark.reason === undefined ? null : (
                  <MetaReason reason={{ words: mark.reason, tone: STATUS_TONE.NEUTRAL }} />
                )}
              </span>
              {onViewThread === undefined ? null : (
                <Button
                  variant={BUTTON_VARIANT.OUTLINE}
                  size={BUTTON_SIZE.COMPACT}
                  onClick={() =>
                    onViewThread({
                      tab: inboxThreadTab(row.id, row.agentId),
                      unread: isUnread(row),
                    })
                  }
                >
                  {BUNDLE_WORDS.OPEN}
                </Button>
              )}
            </div>
          );
        })}
        {doAll === undefined || sending ? null : (
          <ChoiceList
            legend={PRIORITY_WORDS.DO_ALL}
            options={doAll.map((label) => ({ value: label, label }))}
            value={[]}
            look={CHOICE_LOOK.PILL}
            onChange={(picked) => {
              const [choice] = picked;

              if (choice === undefined) return;
              drawing.onSend(bundle, answerAll(openRows, choice));
            }}
          />
        )}
      </div>
    </FeedCard>
  );
}

interface Drawing {
  readonly whole: ReadonlyMap<string, InboxItem>;
  readonly doors: CardDoors;
  readonly scroller: RefObject<HTMLElement | null>;
  readonly shiftedBy: RefObject<HTMLElement | null>;
  readonly runs: VirtualRuns;
  readonly folds: CardFoldPlaces;
  readonly sending: ReadonlySet<string>;
  readonly onSend: (bundle: string, sent: Promise<void>) => void;
}

function Cards<Card>({
  cards,
  keyOf,
  drawing,
  card,
}: {
  cards: readonly Card[];
  keyOf: (each: Card) => string;
  drawing: Drawing;
  card: (each: Card) => ReactNode;
}): React.JSX.Element {
  const keys = useMemo(() => cards.map(keyOf), [cards, keyOf]);
  const run = useRef<VirtualRowsHandle>(null);
  const { runs } = drawing;
  useLayoutEffect(() => runs.hold(run), [runs]);

  return (
    <ReplayMask>
      <GroupSectionBody>
        <VirtualRows
          scroller={drawing.scroller}
          shiftedBy={drawing.shiftedBy}
          keys={keys}
          estimate={FEED_CARD_ESTIMATE_PX}
          gap={FEED_CARD_GAP_PX}
          holdsFocus
          className="min-w-0"
          handle={run}
        >
          {(index) => {
            const each = cards[index];

            return each === undefined ? null : card(each);
          }}
        </VirtualRows>
      </GroupSectionBody>
    </ReplayMask>
  );
}

function cardKey(card: { readonly key: string }): string {
  return card.key;
}

const EntryCard = memo(function EntryCard({
  entry,
  drawing,
  reason,
}: {
  entry: PriorityEntry;
  drawing: Drawing;
  reason?: string | undefined;
}): ReactNode {
  return (
    <ViewedCard viewKey={entry.key}>
      <FeedEntryCard
        entry={entry}
        whole={drawing.whole}
        doors={drawing.doors}
        near
        ranked={{ mark: null, need: reason }}
      />
    </ViewedCard>
  );
});

function ShownCardOf({ card, drawing }: { card: ShownCard; drawing: Drawing }): ReactNode {
  return (
    <CardFoldsIn place={card.handled ? drawing.folds.handled : drawing.folds.open}>
      {card.kind === SHOWN_CARD.BUNDLE ? (
        <BundleCard card={card} drawing={drawing} />
      ) : (
        <EntryCard
          entry={card.entry}
          drawing={drawing}
          reason={card.handled ? undefined : card.reason}
        />
      )}
    </CardFoldsIn>
  );
}

function openCount(cards: readonly { readonly handled: boolean }[]) {
  const open = cards.filter((card) => !card.handled).length;

  return open === 0 ? undefined : { value: open };
}

function PrioritySections({
  sections,
  drawing,
}: {
  sections: readonly ShownSection[];
  drawing: Drawing;
}): React.JSX.Element {
  return (
    <>
      {sections.map((section) => (
        <ReplayUnmask key={section.group}>
          <GroupHeader
            look={GROUP_LOOK.SECTION}
            label={PRIORITY_GROUP_WORDS[section.group]}
            count={openCount(section.cards)}
          >
            <Cards
              cards={section.cards}
              keyOf={cardKey}
              drawing={drawing}
              card={(card) => <ShownCardOf card={card} drawing={drawing} />}
            />
          </GroupHeader>
        </ReplayUnmask>
      ))}
      {sections.length === 0 ? <QuietWords>{INBOX_FEED_EMPTY.CAUGHT_UP_LINE}</QuietWords> : null}
    </>
  );
}

function RecentSections({
  cards,
  drawing,
}: {
  cards: readonly ShownCard[];
  drawing: Drawing;
}): React.JSX.Element {
  return (
    <ReplayUnmask>
      <GroupHeader
        look={GROUP_LOOK.SECTION}
        label={PRIORITY_WORDS.NEEDS_YOU}
        count={openCount(cards)}
      >
        {cards.length === 0 ? (
          <GroupSectionBody>
            <QuietWords>{INBOX_FEED_EMPTY.CAUGHT_UP_LINE}</QuietWords>
          </GroupSectionBody>
        ) : (
          <Cards
            cards={cards}
            keyOf={cardKey}
            drawing={drawing}
            card={(card) => <ShownCardOf card={card} drawing={drawing} />}
          />
        )}
      </GroupHeader>
    </ReplayUnmask>
  );
}

function HandledList({
  cards,
  drawing,
}: {
  cards: readonly ShownCard[];
  drawing: Drawing;
}): React.JSX.Element {
  return cards.length === 0 ? (
    <QuietWords>{PRIORITY_WORDS.NONE_HANDLED}</QuietWords>
  ) : (
    <Cards
      cards={cards}
      keyOf={cardKey}
      drawing={drawing}
      card={(card) => <ShownCardOf card={card} drawing={drawing} />}
    />
  );
}

function useChiefOfStaffChip(
  tasks: Pick<TasksControl, "workspace" | "me" | "signedIn" | "agentsCarried" | "agentView">,
  models: readonly CatalogModel[] | undefined,
): ReactNode {
  const openPlace = useOpenPlace();

  const chief = useChiefOfStaff(
    tasks.workspace?.id,
    tasks.me,
    tasks.signedIn,
    tasks.agentsCarried,
  ).agent;

  if (chief === undefined) return PRIORITY_WORDS.CHIEF_OF_STAFF;

  const open =
    openPlace === undefined
      ? () => tasks.agentView.onOpen(chief.id)
      : () => openPlace({ kind: LINK_DESTINATION.AGENT, agentId: chief.id });

  return (
    <ActorRef
      actor={{ ...agentActor(chief, agentName(chief, models)), agentId: chief.id }}
      onOpen={open}
      chip
    />
  );
}

function OrderBar({
  order,
  onOrder,
  rankedAt,
  chief,
  ranking,
  onReprioritize,
}: {
  order: PriorityList;
  onOrder: (order: PriorityList) => void;
  rankedAt: number | undefined;
  chief: ReactNode;
  ranking: boolean;
  onReprioritize: () => void;
}): React.JSX.Element {
  return (
    <ReplayUnmask>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-icon-gap">
        <ChoiceBar
          label={PRIORITY_WORDS.ORDER}
          items={[
            {
              value: PRIORITY_LIST.PRIORITY,
              label: PRIORITY_LIST_WORDS[PRIORITY_LIST.PRIORITY],
              icon: <GLYPH.GOAL />,
            },
            {
              value: PRIORITY_LIST.RECENT,
              label: PRIORITY_LIST_WORDS[PRIORITY_LIST.RECENT],
              icon: <GLYPH.TIME />,
            },
            {
              value: PRIORITY_LIST.HANDLED,
              label: PRIORITY_LIST_WORDS[PRIORITY_LIST.HANDLED],
              icon: <GLYPH.DONE />,
            },
          ]}
          value={order}
          look={CHOICE_BAR_LOOK.SEGMENTED}
          size={CHOICE_BAR_SIZE.COMPACT}
          onChange={onOrder}
        />
        {order === PRIORITY_LIST.PRIORITY ? (
          <span className="flex min-w-0 items-center gap-icon-gap">
            <QuietWords>
              {rankedAt === undefined ? (
                PRIORITY_WORDS.NOT_RANKED
              ) : (
                <>
                  {PRIORITY_WORDS.RANKED_BY} {chief} <Time at={rankedAt} look={TIME_LOOK.AGO} />
                </>
              )}
            </QuietWords>
            {ranking ? (
              <QuietWords>{PRIORITY_WORDS.RANKING}</QuietWords>
            ) : (
              <Button
                variant={BUTTON_VARIANT.QUIET}
                size={BUTTON_SIZE.COMPACT}
                icon={<GLYPH.RETRY />}
                onClick={onReprioritize}
              >
                {PRIORITY_WORDS.REPRIORITIZE}
              </Button>
            )}
          </span>
        ) : null}
      </div>
    </ReplayUnmask>
  );
}

function shownFindRows(
  cards: readonly ShownCard[],
  whole: ReadonlyMap<string, InboxItem>,
  models: AgentsControl["models"],
): readonly FindRow[] {
  return cards.map((card) => {
    const words =
      card.kind === SHOWN_CARD.ENTRY
        ? feedFindRow(card.entry, whole, models).words
        : [card.bundle, ...card.rows.map((row) => row.title)].join("\n");

    return {
      key: card.key,
      words: card.reason === undefined ? words : `${card.reason}\n${words}`,
    };
  });
}

type BundleSends = Pick<Drawing, "sending" | "onSend">;

function useBundleSends(): BundleSends {
  const [sending, setSending] = useState(NOTHING_SENDING);

  const onSend = useCallback((bundle: string, sent: Promise<void>) => {
    setSending((held) => new Set(held).add(bundle));
    void sent.finally(() =>
      setSending((held) => {
        const left = new Set(held);
        left.delete(bundle);

        return left;
      }),
    );
  }, []);

  return { sending, onSend };
}

function PriorityFind({
  rows,
  scroller,
  runs,
  findable,
}: {
  rows: readonly FindRow[];
  scroller: RefObject<HTMLElement | null>;
  runs: VirtualRuns;
  findable: boolean;
}): null {
  const [handle] = useState(() => ({
    current: feedFindRows(scroller, (key) => runs.bringIn(key)),
  }));

  useVirtualFind({ root: scroller, rows, handle, findable });

  return null;
}

export function InboxPriority({
  tasks,
  agents,
  groups,
  whole,
  marks,
  reading,
  failed,
  onRetry,
  shown,
  head,
  onViewThread,
  managerId,
}: {
  tasks: TasksControl;
  agents: AgentsControl;
  groups: readonly InboxGroup<InboxAnyHolder>[];
  whole: ReadonlyMap<string, InboxItem>;
  marks: InboxReadMarks;
  reading: boolean;
  failed: boolean;
  onRetry: (() => void) | undefined;
  shown: boolean;
  head: ReactNode;
  onViewThread?: ((viewed: ViewedThread) => void) | undefined;
  managerId?: string | undefined;
}): React.JSX.Element {
  const now = useMinute();
  const readerId = tasks.me;
  const { threads, pending } = useFeedThreads(readerId, tasks.workspace?.id);

  const entries = useMemo(
    () => inboxFeedEntries({ groups, threads, agents: NO_FAILED_AGENTS, readerId, now, managerId }),
    [groups, threads, readerId, now, managerId],
  );

  const { rows, entryOf } = useMemo(() => listedRows(entries, readerId), [entries, readerId]);
  const [state, setState] = usePriorityState(rows, now, !reading && !pending, shown);
  const [order, setOrder] = useState<PriorityList>(PRIORITY_LIST.PRIORITY);
  const doors = useCardDoors({ tasks, agents, marks, onViewThread });
  const scroller = useRef<HTMLDivElement>(null);
  const shiftedBy = useRef<HTMLDivElement>(null);
  const runs = useVirtualRuns();
  const folds = useCardFoldPlaces();
  const { sending, onSend } = useBundleSends();

  const byKey = useMemo(
    () => new Map(entries.map((entry) => [entry.key, entry] as const)),
    [entries],
  );

  const viewReads = useEntryViewReads(scroller, shown, byKey, doors.acts);

  const drawing: Drawing = useMemo(
    () => ({ whole, doors, scroller, shiftedBy, runs, folds, sending, onSend }),
    [whole, doors, runs, folds, sending, onSend],
  );

  const laid = useMemo(
    () => (state === undefined ? undefined : priorityLaid(state, rows, now)),
    [state, rows, now],
  );

  const sections = useMemo(
    () => (laid === undefined ? undefined : shownSections(laid, entryOf)),
    [laid, entryOf],
  );

  const recent = useMemo(
    () =>
      state === undefined ? undefined : shownRecent(priorityRecent(state, rows, now), entryOf),
    [state, rows, now, entryOf],
  );

  const handled = useMemo(
    () => shownHandled(priorityHandled(rows), rows, entryOf),
    [rows, entryOf],
  );

  const finding = useFindOpen();

  const shownCards = useMemo(() => {
    if (sections === undefined || recent === undefined) return NO_SHOWN_CARDS;

    return {
      [PRIORITY_LIST.PRIORITY]: sections.flatMap((section) => section.cards),
      [PRIORITY_LIST.RECENT]: recent,
      [PRIORITY_LIST.HANDLED]: handled,
    }[order];
  }, [sections, recent, handled, order]);

  const newAbove = useMemo(
    () => ({ keys: shownCards.map(cardKey), narrowing: order }),
    [shownCards, order],
  );

  const findRows = useMemo(
    () => (finding ? shownFindRows(shownCards, whole, agents.models) : NO_FIND_ROWS),
    [finding, shownCards, whole, agents.models],
  );

  const rankNow = useRankNow(tasks.workspace?.id, setState);
  const reprioritize = () => rankNow(priorityReprioritized(rows, Date.now()));
  const chief = useChiefOfStaffChip(tasks, agents.models);
  const empty = rows.length === 0;

  const body = (() => {
    if (laid === undefined || sections === undefined || recent === undefined)
      return failed ? null : <InboxFeedSkeleton />;

    if (empty) return <InboxEmpty />;

    return (
      <>
        <OrderBar
          order={order}
          onOrder={setOrder}
          rankedAt={state?.snapshot.rankedAt}
          chief={chief}
          ranking={laid.ranking}
          onReprioritize={reprioritize}
        />
        {order === PRIORITY_LIST.PRIORITY && laid.banner !== undefined ? (
          <ReplayUnmask>
            <Banner
              look={BANNER_LOOK.CARD}
              tone={STATUS_TONE.ATTENTION}
              glyph={<GLYPH.INBOX />}
              actions={
                laid.ranking ? null : (
                  <Button
                    variant={BUTTON_VARIANT.OUTLINE}
                    size={BUTTON_SIZE.COMPACT}
                    onClick={reprioritize}
                  >
                    {PRIORITY_WORDS.REPRIORITIZE}
                  </Button>
                )
              }
            >
              {laid.banner.newAsks === 0 ? (
                <span>
                  {chief} {PRIORITY_WORDS.RERANKED}
                </span>
              ) : (
                priorityBannerWords(laid.banner)
              )}
            </Banner>
          </ReplayUnmask>
        ) : null}
        {order === PRIORITY_LIST.PRIORITY ? (
          <PrioritySections sections={sections} drawing={drawing} />
        ) : null}
        {order === PRIORITY_LIST.RECENT ? (
          <RecentSections cards={recent} drawing={drawing} />
        ) : null}
        {order === PRIORITY_LIST.HANDLED ? (
          <>
            <HandledList cards={handled} drawing={drawing} />
            <HandledOlderReach
              readerId={tasks.me}
              workspaceId={tasks.workspace?.id}
              shown={shown}
            />
          </>
        ) : null}
      </>
    );
  })();

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col" data-inbox-priority="">
      <PriorityFind key={order} rows={findRows} scroller={scroller} runs={runs} findable={shown} />
      {head}
      <NewAboveFrame scroller={scroller} newAbove={newAbove}>
        <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
          <div
            ref={shiftedBy}
            className="mx-auto flex min-h-full w-full max-w-page-measure flex-col gap-section-gap px-list-inset pt-section-gap pb-list-inset"
          >
            {failed ? (
              <ReplayUnmask>
                <ErrorState
                  failure={unreadShown(FAILURE_SURFACE.INBOX_READ)}
                  onRetry={onRetry}
                  placement={ERROR_STATE_PLACEMENT.ROWS}
                >
                  {INBOX_NOT_READ}
                </ErrorState>
              </ReplayUnmask>
            ) : null}
            <FeedViewReadsProvider value={viewReads}>
              <HeldCardStates>{body}</HeldCardStates>
            </FeedViewReadsProvider>
          </div>
        </div>
      </NewAboveFrame>
    </div>
  );
}
