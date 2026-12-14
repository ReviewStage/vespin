import { messageFailureWords } from "@repo/features/agent-refusal-words";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import type { InboxRow } from "@repo/features/inbox-digest";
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
  QuietWords,
  STATUS_TONE,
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
import {
  type CardDoors,
  FEED_CARD_ESTIMATE_PX,
  FEED_CARD_GAP_PX,
  FeedItemCard,
  feedFindRows,
  type HandledFoldPlace,
  HandledFolds,
  HandledOlderReach,
  HeldCardStates,
  InboxFeedSkeleton,
  itemFindWords,
  useCardDoors,
  useHandledFolds,
  type ViewedThread,
} from "./inbox-feed.js";
import { InboxEmpty } from "./inbox-list.js";
import type { AgentsControl } from "./use-agents.js";
import type { InboxReadMarks } from "./use-inbox-read-marks.js";
import { useOpenPlace } from "./use-open-link.js";
import type { TasksControl } from "./use-tasks-tab.js";
import { useChiefOfStaff } from "./workspace-managers.js";

const unreached = unreachedAs(AGENT_CALL_FAILURE.UNANSWERED);

const NO_FIND_ROWS: readonly FindRow[] = [];

const NOTHING_SENDING: ReadonlySet<string> = new Set();

const BUNDLE_WORDS = {
  OPEN: "Open",
  ASKS: "asks",
  REFUSED: "Some of these asks weren't answered. Open each to answer it.",
} as const;

interface Listed {
  readonly rows: readonly InboxRow[];
  readonly holders: ReadonlyMap<string, InboxAnyHolder>;
}

function listedRows(
  groups: readonly InboxGroup<InboxAnyHolder>[],
  readerId: string | undefined,
): Listed {
  const rows: InboxRow[] = [];
  const holders = new Map<string, InboxAnyHolder>();

  for (const { holder, items } of groups) {
    for (const item of items) {
      if (holders.has(item.id) || !readersItem(item, readerId)) continue;
      holders.set(item.id, holder);
      rows.push(item);
    }
  }

  return { rows, holders };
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
  bundle,
  rows,
  reason,
  doAll,
  drawing,
}: {
  bundle: string;
  rows: readonly InboxRow[];
  reason: string | undefined;
  doAll: readonly string[] | undefined;
  drawing: Drawing;
}): React.JSX.Element {
  const answerAll = useDoAll();
  const { doors } = drawing;
  const sending = drawing.sending.has(bundle);

  const open = (row: InboxRow) =>
    doors.onViewThread?.({ tab: inboxThreadTab(row.id, row.agentId), unread: isUnread(row) });

  return (
    <FeedCard
      place={`${String(rows.length)} ${BUNDLE_WORDS.ASKS}`}
      title={bundle}
      glyph={<EntityGlyph kind={ENTITY_KIND.INBOX_ITEM} />}
      unread={rows.some(isUnread)}
      need={reason}
    >
      <div className="flex min-w-0 flex-col gap-tight-gap">
        {rows.map((row) => (
          <div key={row.id} className="flex min-w-0 items-center justify-between gap-icon-gap">
            <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} truncate>
              {row.title}
            </Text>
            <Button
              variant={BUTTON_VARIANT.OUTLINE}
              size={BUTTON_SIZE.COMPACT}
              onClick={() => open(row)}
            >
              {BUNDLE_WORDS.OPEN}
            </Button>
          </div>
        ))}
        {doAll === undefined || sending ? null : (
          <ChoiceList
            legend={PRIORITY_WORDS.DO_ALL}
            options={doAll.map((label) => ({ value: label, label }))}
            value={[]}
            look={CHOICE_LOOK.PILL}
            onChange={(picked) => {
              const [choice] = picked;

              if (choice === undefined) return;
              drawing.onSend(bundle, answerAll(rows, choice));
            }}
          />
        )}
      </div>
    </FeedCard>
  );
}

interface Drawing {
  readonly holders: ReadonlyMap<string, InboxAnyHolder>;
  readonly whole: ReadonlyMap<string, InboxItem>;
  readonly doors: CardDoors;
  readonly scroller: RefObject<HTMLElement | null>;
  readonly shiftedBy: RefObject<HTMLElement | null>;
  readonly runs: VirtualRuns;
  readonly handledFolds: HandledFoldPlace;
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

function rowKey(row: InboxRow): string {
  return row.id;
}

function cardKey(card: { readonly key: string }): string {
  return card.key;
}

const ItemCard = memo(function ItemCard({
  row,
  drawing,
  reason,
}: {
  row: InboxRow;
  drawing: Drawing;
  reason?: string | undefined;
}): ReactNode {
  const holder = drawing.holders.get(row.id);

  return holder === undefined ? null : (
    <FeedItemCard
      holder={holder}
      item={row}
      whole={drawing.whole.get(row.id)}
      doors={drawing.doors}
      ranked={{ mark: null, need: reason }}
    />
  );
});

const HandledCard = memo(function HandledCard({
  row,
  drawing,
}: {
  row: InboxRow;
  drawing: Drawing;
}): ReactNode {
  return (
    <HandledFolds place={drawing.handledFolds}>
      <ItemCard row={row} drawing={drawing} />
    </HandledFolds>
  );
});

function recentKey(each: PriorityRecentRow<InboxRow>): string {
  return each.row.id;
}

function openCount(cards: readonly { readonly handled: boolean }[]) {
  const open = cards.filter((card) => !card.handled).length;

  return open === 0 ? undefined : { value: open };
}

function PrioritySections({
  laid,
  drawing,
}: {
  laid: PriorityLaid<InboxRow>;
  drawing: Drawing;
}): React.JSX.Element {
  return (
    <>
      {laid.sections.map((section) => (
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
              card={(card) => {
                const [only] = card.rows;

                if (card.rows.length === 1 && only !== undefined) {
                  return card.handled ? (
                    <HandledCard row={only} drawing={drawing} />
                  ) : (
                    <ItemCard row={only} drawing={drawing} reason={card.priority?.reason} />
                  );
                }

                return (
                  <BundleCard
                    bundle={card.priority?.bundle ?? card.key}
                    rows={card.rows}
                    reason={card.priority?.reason}
                    doAll={card.doAll}
                    drawing={drawing}
                  />
                );
              }}
            />
          </GroupHeader>
        </ReplayUnmask>
      ))}
      {laid.sections.length === 0 ? (
        <QuietWords>{INBOX_FEED_EMPTY.CAUGHT_UP_LINE}</QuietWords>
      ) : null}
    </>
  );
}

function RecentSections({
  rows,
  drawing,
}: {
  rows: readonly PriorityRecentRow<InboxRow>[];
  drawing: Drawing;
}): React.JSX.Element {
  return (
    <ReplayUnmask>
      <GroupHeader
        look={GROUP_LOOK.SECTION}
        label={PRIORITY_WORDS.NEEDS_YOU}
        count={openCount(rows)}
      >
        {rows.length === 0 ? (
          <GroupSectionBody>
            <QuietWords>{INBOX_FEED_EMPTY.CAUGHT_UP_LINE}</QuietWords>
          </GroupSectionBody>
        ) : (
          <Cards
            cards={rows}
            keyOf={recentKey}
            drawing={drawing}
            card={(each) =>
              each.handled ? (
                <HandledCard row={each.row} drawing={drawing} />
              ) : (
                <ItemCard row={each.row} drawing={drawing} />
              )
            }
          />
        )}
      </GroupHeader>
    </ReplayUnmask>
  );
}

function HandledList({
  rows,
  drawing,
}: {
  rows: readonly InboxRow[];
  drawing: Drawing;
}): React.JSX.Element {
  return rows.length === 0 ? (
    <QuietWords>{PRIORITY_WORDS.NONE_HANDLED}</QuietWords>
  ) : (
    <Cards
      cards={rows}
      keyOf={rowKey}
      drawing={drawing}
      card={(row) => <HandledCard row={row} drawing={drawing} />}
    />
  );
}

export function useChiefOfStaffChip(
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

function rowFindRow(
  row: InboxRow,
  drawing: Drawing,
  shown: { readonly key: string; readonly reason: string | undefined } = {
    key: row.id,
    reason: undefined,
  },
): readonly FindRow[] {
  const holder = drawing.holders.get(row.id);

  if (holder === undefined) return [];
  const words = itemFindWords(holder, row, drawing.whole.get(row.id));

  return [
    { key: shown.key, words: shown.reason === undefined ? words : `${shown.reason}\n${words}` },
  ];
}

function shownFindRows(
  shown: {
    readonly cards: readonly PriorityLaid<InboxRow>["sections"][number]["cards"][number][];
    readonly rows: readonly InboxRow[];
  },
  drawing: Drawing,
): readonly FindRow[] {
  const cards = shown.cards.flatMap((card) => {
    const [only] = card.rows;

    const reason = card.priority?.reason;

    if (card.rows.length === 1 && only !== undefined) {
      return rowFindRow(only, drawing, { key: card.key, reason });
    }

    const words = [card.priority?.bundle ?? card.key, ...card.rows.map((row) => row.title)];

    return [
      { key: card.key, words: [...(reason === undefined ? [] : [reason]), ...words].join("\n") },
    ];
  });

  return [...cards, ...shown.rows.flatMap((row) => rowFindRow(row, drawing))];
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
  onViewThread: (viewed: ViewedThread) => void;
}): React.JSX.Element {
  const now = useMinute();
  const { rows, holders } = useMemo(() => listedRows(groups, tasks.me), [groups, tasks.me]);
  const [state, setState] = usePriorityState(rows, now, !reading, shown);
  const [order, setOrder] = useState<PriorityList>(PRIORITY_LIST.PRIORITY);
  const doors = useCardDoors({ tasks, agents, marks, onViewThread });
  const scroller = useRef<HTMLDivElement>(null);
  const shiftedBy = useRef<HTMLDivElement>(null);
  const runs = useVirtualRuns();
  const handledFolds = useHandledFolds();
  const { sending, onSend } = useBundleSends();

  const drawing: Drawing = useMemo(
    () => ({ holders, whole, doors, scroller, shiftedBy, runs, handledFolds, sending, onSend }),
    [holders, whole, doors, runs, handledFolds, sending, onSend],
  );

  const laid = useMemo(
    () => (state === undefined ? undefined : priorityLaid(state, rows, now)),
    [state, rows, now],
  );

  const recent = useMemo(
    () => (state === undefined ? undefined : priorityRecent(state, rows, now)),
    [state, rows, now],
  );

  const handled = useMemo(() => priorityHandled(rows), [rows]);

  const finding = useFindOpen();

  const findRows = useMemo(() => {
    if (!finding || laid === undefined || recent === undefined) return NO_FIND_ROWS;

    return shownFindRows(
      {
        cards:
          order === PRIORITY_LIST.PRIORITY ? laid.sections.flatMap((section) => section.cards) : [],
        rows: {
          [PRIORITY_LIST.PRIORITY]: [],
          [PRIORITY_LIST.RECENT]: recent.map((each) => each.row),
          [PRIORITY_LIST.HANDLED]: handled,
        }[order],
      },
      drawing,
    );
  }, [finding, laid, recent, handled, order, drawing]);

  const rankNow = useRankNow(tasks.workspace?.id, setState);
  const reprioritize = () => rankNow(priorityReprioritized(rows, Date.now()));
  const chief = useChiefOfStaffChip(tasks, agents.models);
  const empty = rows.length === 0;

  const body = (() => {
    if (laid === undefined || recent === undefined) return failed ? null : <InboxFeedSkeleton />;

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
          <PrioritySections laid={laid} drawing={drawing} />
        ) : null}
        {order === PRIORITY_LIST.RECENT ? <RecentSections rows={recent} drawing={drawing} /> : null}
        {order === PRIORITY_LIST.HANDLED ? (
          <>
            <HandledList rows={handled} drawing={drawing} />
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
          <HeldCardStates>{body}</HeldCardStates>
        </div>
      </div>
    </div>
  );
}
