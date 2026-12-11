import type { ListedAgent } from "@repo/features/agent-wire";
import type { InboxRow } from "@repo/features/inbox-digest";
import {
  FEED_ENTRY,
  type FeedEntry,
  feedEntryTitle,
  feedOrder,
  INBOX_FEED_WORDS,
  inboxFeedEntries,
  limitGroupedEntries,
} from "@repo/features/inbox-feed-model";
import type { InboxAnyHolder } from "@repo/features/inbox-list-model";
import { INBOX_NOT_READ } from "@repo/features/inbox-list-model";
import type { ManagerThreadView } from "@repo/features/manager-threads-live";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  EmptyState,
  ERROR_STATE_PLACEMENT,
  ErrorState,
  LIST_INSET,
  LIST_ROW_CURRENT,
  LIST_ROW_CURRENT_LOOK,
  LIST_ROW_INK,
  LIST_ROW_LEAD,
  LIST_ROW_META,
  List,
  ListRow,
  Time,
  UnreadMark,
  useMinute,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayMask, ReplayUnmask } from "@repo/ui/session-replay-marks";
import { useMemo, useState } from "react";
import { PLACE_LIST, PLACE_PAGE, PLACE_SPLIT } from "../desktop/place-columns.js";
import { unreadShown } from "../failure-report.js";
import { useFailedAgents } from "../task-list-collections.js";
import { agentName } from "./agent-model.js";
import { useInboxResolver } from "./inbox-close.js";
import {
  type CardDoors,
  FeedEntryCard,
  type InboxFeedProps,
  readViewedEntry,
  useFeedActs,
} from "./inbox-feed.js";
import { InboxEmpty, InboxItemRow, InboxListSkeleton } from "./inbox-list.js";
import type { AgentsControl } from "./use-agents.js";
import { useFeedThreads } from "./use-feed-threads.js";

type SplitEntry = FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>;

const SPLIT_WORDS = {
  LIST: "Inbox threads",
  THREAD: "Thread",
  MANAGER: "Manager",
  NONE_CHOSEN: "Choose a thread to read it here.",
} as const;

const STEP_KEYS = {
  NEXT: ["j", "ArrowDown"],
  BACK: ["k", "ArrowUp"],
} as const;

const EDITABLE = 'input, textarea, [contenteditable="true"]';

function latestOf(thread: ManagerThreadView): string {
  return (thread.replies.at(-1) ?? thread.root).text;
}

function stepOf(key: string): number {
  if (STEP_KEYS.NEXT.some((each) => each === key)) return 1;

  if (STEP_KEYS.BACK.some((each) => each === key)) return -1;

  return 0;
}

function SplitEntryRow({
  entry,
  chosen,
  agents,
  readerId,
  now,
  onChoose,
}: {
  entry: SplitEntry;
  chosen: boolean;
  agents: AgentsControl;
  readerId: string | undefined;
  now: number;
  onChoose: (key: string) => void;
}): React.JSX.Element {
  if (entry.kind === FEED_ENTRY.TASK_THREAD) {
    return (
      <InboxItemRow
        listed={{ holder: entry.holder, item: entry.item }}
        chosen={chosen}
        models={agents.models}
        readerId={readerId}
        onChoose={() => onChoose(entry.key)}
      />
    );
  }

  const manager = entry.kind === FEED_ENTRY.MANAGER_THREAD;

  return (
    <ListRow
      ink={LIST_ROW_INK.SIDEBAR}
      currentLook={LIST_ROW_CURRENT_LOOK.TINT}
      leading={<UnreadMark unread={entry.unread} />}
      lead={{
        icon: manager ? <GLYPH.MANAGER /> : <GLYPH.FAILED />,
        label: manager
          ? (entry.thread.managerTitle ?? SPLIT_WORDS.MANAGER)
          : agentName(entry.agent, agents.models),
      }}
      leadAt={LIST_ROW_LEAD.ABOVE}
      title={feedEntryTitle(entry) ?? INBOX_FEED_WORDS.AGENT_FAILED}
      description={manager ? latestOf(entry.thread) : INBOX_FEED_WORDS.AGENT_FAILED}
      meta={<Time at={entry.activityAt} now={now} hint={false} />}
      metaAt={LIST_ROW_META.TITLE}
      current={chosen ? LIST_ROW_CURRENT.PAGE : undefined}
      unread={entry.unread}
      onPress={() => onChoose(entry.key)}
    />
  );
}

export function InboxSplit({
  tasks,
  agents,
  groups,
  whole,
  marks,
  reading,
  failed: readFailed = false,
  onRetry,
  workspaceId,
  head,
  onViewThread,
}: InboxFeedProps): React.JSX.Element {
  const now = useMinute();
  const readerId = tasks.me;
  const { threads, pending } = useFeedThreads(readerId, workspaceId);
  const allFailed = useFailedAgents();
  const acts = useFeedActs(marks);
  const resolve = useInboxResolver();

  const failedAgents = useMemo(
    () =>
      workspaceId === undefined
        ? allFailed
        : allFailed.filter((agent) => agent.workspaceId === workspaceId),
    [allFailed, workspaceId],
  );

  const entries = useMemo(
    () =>
      feedOrder(
        undefined,
        limitGroupedEntries(
          inboxFeedEntries({ groups, threads, agents: failedAgents, readerId, now }),
        ),
      ).entries,
    [groups, threads, failedAgents, readerId, now],
  );

  const [chosenKey, setChosenKey] = useState<string | undefined>(undefined);
  const chosen = entries.find((entry) => entry.key === chosenKey) ?? entries[0];

  const doors: CardDoors = useMemo(
    () => ({ tasks, agents, acts, resolve, onViewThread }),
    [tasks, agents, acts, resolve, onViewThread],
  );

  const choose = (key: string) => {
    setChosenKey(key);
    const entry = entries.find((each) => each.key === key);

    if (entry !== undefined) readViewedEntry(entry, acts);
  };

  const step = (event: React.KeyboardEvent<HTMLElement>) => {
    const by = stepOf(event.key);

    if (by === 0 || event.metaKey || event.ctrlKey || event.altKey) return;

    if (event.target instanceof Element && event.target.closest(EDITABLE) !== null) return;
    const at = entries.findIndex((entry) => entry.key === chosen?.key);
    const next = entries[Math.min(entries.length - 1, Math.max(0, at + by))];

    if (next === undefined) return;
    event.preventDefault();
    choose(next.key);
  };

  const landed = !reading && !pending;

  return (
    <div className="inbox-split flex min-h-0 min-w-0 flex-1 flex-col" data-inbox-split="">
      {head}
      <div className={`inbox-split-columns ${PLACE_SPLIT} flex-1`}>
        <nav
          className={`inbox-split-list ${PLACE_LIST} overflow-y-auto pt-row-inset`}
          aria-label={SPLIT_WORDS.LIST}
          onKeyDown={step}
        >
          {readFailed ? (
            <ReplayUnmask>
              <ErrorState
                failure={unreadShown(FAILURE_SURFACE.INBOX_READ)}
                onRetry={onRetry}
                placement={ERROR_STATE_PLACEMENT.ROWS}
              >
                {INBOX_NOT_READ}
              </ErrorState>
            </ReplayUnmask>
          ) : !landed && entries.length === 0 ? (
            <InboxListSkeleton />
          ) : entries.length === 0 ? (
            <InboxEmpty />
          ) : (
            <ReplayMask>
              <List label={SPLIT_WORDS.LIST} inset={LIST_INSET.ROW}>
                {entries.map((entry) => (
                  <SplitEntryRow
                    key={entry.key}
                    entry={entry}
                    chosen={entry.key === chosen?.key}
                    agents={agents}
                    readerId={readerId}
                    now={now}
                    onChoose={choose}
                  />
                ))}
              </List>
            </ReplayMask>
          )}
        </nav>
        <section
          className={`inbox-split-thread ${PLACE_PAGE} overflow-y-auto`}
          aria-label={SPLIT_WORDS.THREAD}
        >
          <div className="mx-auto flex w-full max-w-page-measure flex-col px-list-inset pt-section-gap pb-list-inset">
            {chosen === undefined ? (
              landed ? (
                <ReplayUnmask>
                  <EmptyState replayUnmasked icon={<GLYPH.INBOX />}>
                    {SPLIT_WORDS.NONE_CHOSEN}
                  </EmptyState>
                </ReplayUnmask>
              ) : null
            ) : (
              <ReplayMask>
                <FeedEntryCard key={chosen.key} entry={chosen} whole={whole} doors={doors} near />
              </ReplayMask>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
