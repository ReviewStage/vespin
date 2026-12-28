import { ACCOUNT_STATUS, type AccountSnapshot } from "@repo/credentials/snapshot";
import type { AgentAccountInboxAnswerView } from "@repo/features/agent-view";
import { AGENT_STATUS, type ListedAgent } from "@repo/features/agent-wire";
import { inboxRowsOf } from "@repo/features/inbox-digest";
import type { LinkDestination } from "@repo/features/link-grammar";
import { LIVE_READ } from "@repo/features/live-wire";
import type { ManagerThreadView } from "@repo/features/manager-threads-live";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import type { TaskSummary } from "@repo/features/task-wire";
import { GATEWAY_EVENT } from "@repo/gateway";
import { APP_SETTING_DEFAULTS } from "@repo/settings";
import { Duration, Effect, FiberSet, Queue, type Scope, Stream, SubscriptionRef } from "effect";
import {
  AgentNoticeDoors,
  type AgentNotices,
  type AgentNoticesDependencies,
  createAgentNotices,
  type InboxFeedCounted,
  type LaterHeld,
  NOTICE_KIND,
} from "../agent-notices.js";
import { type AppState, type AppTranscripts, OWN_TRANSCRIPT } from "../app-state.js";
import {
  inboxAttentionSelect,
  memoizedSelect,
  selectInboxHoldings,
  selectInboxReader,
  selectReaderThreads,
  selectSyncApplied,
} from "../app-state-reads.js";
import { defectReported } from "../defect-reported.js";
import type { HostActTable } from "../host-acts.js";
import type { HostOperator } from "../host-operator.js";
import type { ListMove } from "../list-moves.js";
import { POOL_INDEX, POOL_KIND } from "../pool-rows.js";
import type { TaskListMoved } from "../task-list-moved.js";
import type { AppStateStore } from "./app-state-store.js";

interface NoticePresenter {
  openMachineCommandAsk: () => void;
  openPlace: (place: LinkDestination) => void;
}

const ASK_NOTICE_AFTER = Duration.seconds(10);

const MACHINE_COMMAND_ASK_NOTICE = {
  title: "Run a command on your Mac?",
  body: "An agent is waiting for you to allow or deny a command.",
} as const;

type NoticeHost = Pick<HostOperator, "on" | "workspacesRefresh">;

export interface ClientNoticesDependencies {
  state: AppStateStore;
  host: NoticeHost;
  acts: Pick<HostActTable, "AGENTS_MANAGER_THREADS_FOLLOW" | "LATER_FOLLOW" | "POOL_ROWS_FOLLOW">;
  accountInboxFollow: Effect.Effect<void, never, Scope.Scope>;
  taskList: Effect.Effect<Stream.Stream<TaskListMoved>, never, Scope.Scope>;
  presenter: NoticePresenter;
  onPanelFocusChanged: AgentNoticesDependencies["onPanelFocusChanged"];
  report: (message: string) => void;
  remindsLater: boolean;
}

function accountKey(account: AccountSnapshot): string | undefined {
  return account.status === ACCOUNT_STATUS.SIGNED_IN ? account.email : undefined;
}

function accountInboxOf({
  host,
  accountInboxFollow,
}: Pick<
  ClientNoticesDependencies,
  "host" | "accountInboxFollow"
>): Stream.Stream<AgentAccountInboxAnswerView> {
  return Stream.callback<AgentAccountInboxAnswerView>((queue) =>
    Effect.gen(function* () {
      yield* Effect.acquireRelease(
        Effect.sync(() =>
          host.on(GATEWAY_EVENT.ACCOUNT_INBOX_CHANGED, (answer) =>
            Queue.offerUnsafe(queue, answer),
          ),
        ),
        (unsubscribe) => Effect.sync(unsubscribe),
      );
      yield* accountInboxFollow;
    }),
  );
}

function heldFor<Wanted>(
  wanted: Stream.Stream<Wanted | undefined>,
  hold: (wanted: Wanted) => Effect.Effect<void, never, Scope.Scope>,
): Effect.Effect<void> {
  return Stream.runDrain(
    Stream.switchMap(Stream.changes(wanted), (each) =>
      each === undefined ? Stream.empty : Stream.unwrap(Effect.as(hold(each), Stream.never)),
    ),
  );
}

function heldWhile(
  wanted: Stream.Stream<boolean>,
  hold: Effect.Effect<void, never, Scope.Scope>,
): Effect.Effect<void> {
  return heldFor(
    Stream.map(wanted, (on) => (on ? true : undefined)),
    () => hold,
  );
}

const NONE: readonly never[] = [];

const selectMessagesApplied = selectSyncApplied(SYNC_FAMILY.MESSAGES.switch);

function selectDeviceThreadsReader(state: AppState): string | undefined {
  return selectMessagesApplied(state) ? selectInboxReader(state) : undefined;
}

function selectServiceThreadsRead(state: AppState): boolean {
  return selectInboxReader(state) !== undefined && !selectMessagesApplied(state);
}

function selectFeedThreads(state: AppState): readonly ManagerThreadView[] {
  const readerId = selectInboxReader(state);

  return readerId === undefined
    ? NONE
    : (selectReaderThreads(readerId)(state)?.rows?.threads ?? NONE);
}

function feedCountedSelect() {
  const selectAttention = inboxAttentionSelect();

  return memoizedSelect(
    (state: AppState) => [
      selectInboxReader(state),
      selectInboxHoldings(state),
      selectAttention(state),
      selectFeedThreads(state),
    ],
    (readerId, holdings, attention, threads): Omit<InboxFeedCounted, "agents"> | undefined => {
      if (readerId === undefined) return undefined;

      if (attention !== undefined) {
        return {
          groups: [...attention].map(([holder, items]) => ({ holder, items })),
          threads,
          readerId,
        };
      }

      const onTasks = holdings.tasks.map(({ taskId }) => ({
        holder: taskId,
        items: inboxRowsOf(holdings.read.get(taskId) ?? NONE),
      }));

      const onAgents = Object.entries(holdings.agents).map(([agentId, items]) => ({
        holder: agentId,
        items: inboxRowsOf(items),
      }));

      return {
        groups: [...onTasks, ...onAgents],
        threads,
        readerId,
      };
    },
  );
}

function selectNotifies(state: AppState): boolean {
  return state.settings?.stored.turnNotifications ?? APP_SETTING_DEFAULTS.turnNotifications;
}

function selectLaterHeld(state: AppState): LaterHeld | undefined {
  const { account } = state;

  if (account.status !== ACCOUNT_STATUS.SIGNED_IN || account.id === undefined) return undefined;
  const read = state[LIVE_READ.LATER][account.id];

  if (read?.rows === undefined) return undefined;

  return { rows: read.rows, fresh: read.kept !== true && read.failed !== true };
}

function sameLater(one: LaterHeld | undefined, other: LaterHeld | undefined): boolean {
  return one === other || (one?.rows === other?.rows && one?.fresh === other?.fresh);
}

function sameAgents(one: readonly ListedAgent[], other: readonly ListedAgent[]): boolean {
  return one.length === other.length && one.every((agent, at) => agent === other[at]);
}

function failedAgentsOf(
  moved: TaskListMoved,
  failed: Map<string, ListedAgent>,
): readonly ListedAgent[] {
  if (moved.whole) failed.clear();

  const moves = moved.whole
    ? moved.drawn.taskAgents.map((now) => ({ was: undefined, now }))
    : moved.agents;

  for (const { was, now } of moves) {
    if (now?.status === AGENT_STATUS.FAILED) failed.set(now.id, now);
    else if (was !== undefined) failed.delete(was.id);
  }

  return [...failed.values()];
}

function namedOf(agent: ListedAgent | undefined): ListedAgent | undefined {
  return agent?.archivedAt === undefined ? agent : undefined;
}

function namedMove({ was, now }: ListMove<ListedAgent>): ListMove<ListedAgent>[] {
  const named = { was: namedOf(was), now: namedOf(now) };

  return named.was === undefined && named.now === undefined ? [] : [named];
}

function observeList(
  moved: TaskListMoved,
  held: Map<string, TaskSummary>,
  notices: Pick<AgentNotices, "observeFollowed" | "observeFollowedMoved">,
): void {
  if (moved.whole) {
    const { tasks, taskAgents } = moved.drawn;
    held.clear();

    for (const task of tasks) held.set(task.id, task);
    notices.observeFollowed(
      taskAgents.filter((agent) => agent.archivedAt === undefined),
      tasks.map((task) => task.id),
    );

    return;
  }

  for (const { was, now } of moved.tasks) {
    if (now !== undefined) held.set(now.id, now);
    else if (was !== undefined) held.delete(was.id);
  }

  notices.observeFollowedMoved(moved.agents.flatMap(namedMove), moved.tasks);
}

function observeTranscripts(
  held: AppTranscripts,
  noted: Map<string, number>,
  notices: Pick<AgentNotices, "observeStatus">,
): void {
  for (const agentId of noted.keys()) {
    if (!Object.hasOwn(held, agentId)) noted.delete(agentId);
  }

  for (const [agentId, transcripts] of Object.entries(held)) {
    const read = transcripts[OWN_TRANSCRIPT];
    const rows = read?.rows;

    if (rows === undefined) noted.delete(agentId);

    if (read?.kept === true) continue;

    if (rows?.word === undefined || noted.get(agentId) === rows.pages) continue;
    noted.set(agentId, rows.pages);
    notices.observeStatus(agentId, rows.word.status);
  }
}

export const linkClientNotices = /* @__PURE__ */ Effect.fn("client/linkClientNotices")(function* (
  dependencies: ClientNoticesDependencies,
): Effect.fn.Return<AgentNotices, never, Scope.Scope | AgentNoticeDoors> {
  const { state, host, acts, taskList, presenter, onPanelFocusChanged, report, remindsLater } =
    dependencies;

  const doors = yield* AgentNoticeDoors;
  const fork = yield* FiberSet.makeRuntime();
  let focused = false;
  const tasks = new Map<string, TaskSummary>();

  const forkReported = (refresh: Effect.Effect<void>, what: string): void => {
    fork(defectReported(refresh, `${what} failed`, report));
  };

  const failed = new Map<string, ListedAgent>();
  const failedListed = yield* SubscriptionRef.make<readonly ListedAgent[]>(NONE);
  const failedAgents = Stream.changesWith(SubscriptionRef.changes(failedListed), sameAgents);

  yield* Effect.forkScoped(
    heldWhile(
      Stream.map(state.changes, selectServiceThreadsRead),
      acts.AGENTS_MANAGER_THREADS_FOLLOW.hold(undefined),
    ),
  );
  yield* Effect.forkScoped(
    heldFor(Stream.map(state.changes, selectDeviceThreadsReader), (value) =>
      acts.POOL_ROWS_FOLLOW.hold({
        kind: POOL_KIND.MANAGER_THREAD,
        index: POOL_INDEX.WHOLE,
        value,
      }),
    ),
  );

  if (remindsLater) {
    yield* Effect.forkScoped(
      heldWhile(Stream.map(state.changes, selectNotifies), acts.LATER_FOLLOW.hold(undefined)),
    );
  }

  const feedCounted = Stream.changesWith(
    Stream.map(state.changes, feedCountedSelect()),
    (one, other) => one === other,
  );

  const notices = yield* createAgentNotices({
    onUnseenChanged: (unseen) => state.update({ agents: { unseen } }),
    onPanelFocusChanged,
    signedInAs: () => accountKey(state.snapshot().account),
    accountId: () => {
      const { account } = state.snapshot();

      return account.status === ACCOUNT_STATUS.SIGNED_IN ? account.id : undefined;
    },
    onAccountChanged: (listener) =>
      host.on(GATEWAY_EVENT.ACCOUNT_CHANGED, (account) => listener(accountKey(account))),
    followAccountInbox: () => accountInboxOf(dependencies),
    accounts: Stream.map(state.changes, (document) => accountKey(document.account)),
    onInboxChanged: (inbox) => state.update({ inbox }),
    inboxFeed: Stream.map(Stream.zipLatest(feedCounted, failedAgents), ([counted, agents]) =>
      counted === undefined ? undefined : { ...counted, agents },
    ),
    later: Stream.changesWith(Stream.map(state.changes, selectLaterHeld), sameLater),
    remindsLater,
    sound: () => {
      const stored = state.snapshot().settings?.stored;

      return {
        when: stored?.soundWhen ?? APP_SETTING_DEFAULTS.soundWhen,
        sound: stored?.completionSound ?? APP_SETTING_DEFAULTS.completionSound,
        askSound: stored?.askSound ?? APP_SETTING_DEFAULTS.askSound,
      };
    },
    notify: () => selectNotifies(state.snapshot()),
    tasks,
    open: presenter.openPlace,
    report,
  });

  yield* Effect.forkScoped(
    Stream.runForEach(yield* taskList, (moved) =>
      defectReported(
        Effect.andThen(
          Effect.sync(() => observeList(moved, tasks, notices)),
          Effect.suspend(() => SubscriptionRef.set(failedListed, failedAgentsOf(moved, failed))),
        ),
        "the agents on tasks could not be noted",
        report,
      ),
    ),
  );
  const noted = new Map<string, number>();
  yield* Effect.forkScoped(
    Stream.runForEach(
      Stream.changes(Stream.map(state.changes, (document) => document[LIVE_READ.TRANSCRIPT])),
      (held) =>
        defectReported(
          Effect.sync(() => observeTranscripts(held, noted, notices)),
          "the agents' transcripts could not be noted",
          report,
        ),
    ),
  );
  const told = new Set<string>();

  const announced = (askId: string) =>
    Effect.sync(() => {
      if (!state.snapshot().machineCommands.asks.some((ask) => ask.id === askId)) return;
      const subject = { kind: NOTICE_KIND.MACHINE_COMMAND_ASK, askId } as const;
      notices.heard(subject);

      if (focused || !selectNotifies(state.snapshot())) return;
      doors.post({
        ...MACHINE_COMMAND_ASK_NOTICE,
        subject,
        onClick: presenter.openMachineCommandAsk,
      });
    });

  yield* Effect.forkScoped(
    Stream.runForEach(
      Stream.changes(Stream.map(state.changes, (document) => document.machineCommands.asks)),
      (asks) =>
        Effect.sync(() => {
          const waiting = new Set(asks.map((ask) => ask.id));

          for (const askId of told) if (!waiting.has(askId)) told.delete(askId);

          for (const ask of asks) {
            if (told.has(ask.id)) continue;
            told.add(ask.id);
            fork(Effect.andThen(Effect.sleep(ASK_NOTICE_AFTER), announced(ask.id)));
          }
        }),
    ),
  );
  yield* Effect.acquireRelease(
    Effect.sync(() =>
      onPanelFocusChanged((next) => {
        focused = next;

        if (focused) forkReported(host.workspacesRefresh(), "the workspaces refresh");
      }),
    ),
    (unsubscribe) => Effect.sync(unsubscribe),
  );

  return notices;
});
