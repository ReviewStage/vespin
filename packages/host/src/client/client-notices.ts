import { ACCOUNT_STATUS, type AccountSnapshot } from "@repo/credentials/snapshot";
import type { AgentAccountInboxAnswerView } from "@repo/features/agent-view";
import { AGENT_STATUS, type ListedAgent } from "@repo/features/agent-wire";
import { inboxRowsOf } from "@repo/features/inbox-digest";
import type { LinkDestination } from "@repo/features/link-grammar";
import { LIVE_READ } from "@repo/features/live-wire";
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
  type ThreadsHeld,
} from "../agent-notices.js";
import { type AppState, type AppTranscripts, OWN_TRANSCRIPT } from "../app-state.js";
import {
  inboxAttentionSelect,
  memoizedSelect,
  selectInboxHoldings,
  selectInboxReader,
} from "../app-state-reads.js";
import type { HostOperator } from "../host-operator.js";
import type { ListMove } from "../list-moves.js";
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

type NoticeHost = Pick<
  HostOperator,
  | "agentAccountInboxFollow"
  | "agentAccountInboxUnfollow"
  | "managerThreadsHold"
  | "managerThreadsUnhold"
  | "laterHold"
  | "laterUnhold"
  | "onAccountInboxChanged"
  | "onAccountChanged"
  | "workspacesRefresh"
>;

export interface ClientNoticesDependencies {
  state: AppStateStore;
  host: NoticeHost;
  taskList: Effect.Effect<Stream.Stream<TaskListMoved>, never, Scope.Scope>;
  presenter: NoticePresenter;
  onPanelFocusChanged: AgentNoticesDependencies["onPanelFocusChanged"];
  report: (message: string) => void;
  remindsLater: boolean;
}

function accountKey(account: AccountSnapshot): string | undefined {
  return account.status === ACCOUNT_STATUS.SIGNED_IN ? account.email : undefined;
}

function accountInboxOf(host: NoticeHost): Stream.Stream<AgentAccountInboxAnswerView> {
  return Stream.callback<AgentAccountInboxAnswerView>((queue) =>
    Effect.gen(function* () {
      yield* Effect.acquireRelease(
        Effect.sync(() => host.onAccountInboxChanged((answer) => Queue.offerUnsafe(queue, answer))),
        (unsubscribe) => Effect.sync(unsubscribe),
      );
      yield* Effect.acquireRelease(host.agentAccountInboxFollow(), () =>
        host.agentAccountInboxUnfollow(),
      );
    }),
  );
}

const NONE: readonly never[] = [];

function selectFeedBadged(state: AppState): boolean {
  return selectInboxReader(state) !== undefined;
}

function feedCountedSelect() {
  const selectAttention = inboxAttentionSelect();

  return memoizedSelect(
    (state: AppState) => [
      selectInboxReader(state),
      selectFeedBadged(state),
      selectInboxHoldings(state),
      selectAttention(state),
      state[LIVE_READ.MANAGER_THREADS],
    ],
    (readerId, on, holdings, attention, threads): Omit<InboxFeedCounted, "agents"> | undefined => {
      if (readerId === undefined || !on) return undefined;

      if (attention !== undefined) {
        return {
          groups: [...attention].map(([holder, items]) => ({ holder, items })),
          threads: threads[readerId]?.rows?.threads ?? NONE,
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
        threads: threads[readerId]?.rows?.threads ?? NONE,
        readerId,
      };
    },
  );
}

function selectNotifies(state: AppState): boolean {
  return state.settings?.stored.turnNotifications ?? APP_SETTING_DEFAULTS.turnNotifications;
}

function threadsHeldSelect() {
  return memoizedSelect(
    (state: AppState) => [selectInboxReader(state), state[LIVE_READ.MANAGER_THREADS]],
    (readerId, held): ThreadsHeld | undefined => {
      const read = readerId === undefined ? undefined : held[readerId];

      return readerId === undefined || read?.rows === undefined || read.kept === true
        ? undefined
        : { readerId, threads: read.rows.threads };
    },
  );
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
  names: Map<string, string>,
  notices: Pick<AgentNotices, "observeFollowed" | "observeFollowedMoved">,
): void {
  if (moved.whole) {
    const { tasks, taskAgents } = moved.drawn;
    names.clear();

    for (const task of tasks) names.set(task.id, task.name);
    notices.observeFollowed(
      taskAgents.filter((agent) => agent.archivedAt === undefined),
      tasks.map((task) => task.id),
    );

    return;
  }

  for (const { was, now } of moved.tasks) {
    if (now !== undefined) names.set(now.id, now.name);
    else if (was !== undefined) names.delete(was.id);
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
  const { state, host, taskList, presenter, onPanelFocusChanged, report, remindsLater } =
    dependencies;

  const doors = yield* AgentNoticeDoors;
  const fork = yield* FiberSet.makeRuntime();
  let focused = false;
  const names = new Map<string, string>();

  const forkReported = (refresh: Effect.Effect<void>, what: string): void => {
    fork(
      Effect.catchDefect(Effect.withErrorReporting(refresh, { defectsOnly: true }), (defect) =>
        Effect.sync(() =>
          report(`${what} failed: ${defect instanceof Error ? defect.message : String(defect)}`),
        ),
      ),
    );
  };

  const failed = new Map<string, ListedAgent>();
  const failedListed = yield* SubscriptionRef.make<readonly ListedAgent[]>(NONE);
  const failedAgents = Stream.changesWith(SubscriptionRef.changes(failedListed), sameAgents);

  yield* Effect.acquireRelease(Effect.void, () => host.managerThreadsUnhold());
  yield* Effect.forkScoped(
    Stream.runForEach(Stream.changes(Stream.map(state.changes, selectFeedBadged)), (badged) =>
      badged ? host.managerThreadsHold() : host.managerThreadsUnhold(),
    ),
  );

  if (remindsLater) {
    yield* Effect.acquireRelease(Effect.void, () => host.laterUnhold());
    yield* Effect.forkScoped(
      Stream.runForEach(Stream.changes(Stream.map(state.changes, selectNotifies)), (notifies) =>
        notifies ? host.laterHold() : host.laterUnhold(),
      ),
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
      host.onAccountChanged((account) => listener(accountKey(account))),
    followAccountInbox: () => accountInboxOf(host),
    accounts: Stream.map(state.changes, (document) => accountKey(document.account)),
    onInboxChanged: (inbox) => state.update({ inbox }),
    inboxFeed: Stream.map(Stream.zipLatest(feedCounted, failedAgents), ([counted, agents]) =>
      counted === undefined ? undefined : { ...counted, agents },
    ),
    threads: Stream.changesWith(
      Stream.map(state.changes, threadsHeldSelect()),
      (one, other) => one === other,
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
    taskName: (taskId) => names.get(taskId),
    open: presenter.openPlace,
    report,
  });

  yield* Effect.forkScoped(
    Stream.runForEach(yield* taskList, (moved) =>
      Effect.catchDefect(
        Effect.andThen(
          Effect.sync(() => observeList(moved, names, notices)),
          Effect.suspend(() => SubscriptionRef.set(failedListed, failedAgentsOf(moved, failed))),
        ),
        (defect) =>
          Effect.sync(() =>
            report(
              `the agents on tasks could not be noted: ${defect instanceof Error ? defect.message : String(defect)}`,
            ),
          ),
      ),
    ),
  );
  const noted = new Map<string, number>();
  yield* Effect.forkScoped(
    Stream.runForEach(
      Stream.changes(Stream.map(state.changes, (document) => document[LIVE_READ.TRANSCRIPT])),
      (held) =>
        Effect.catchDefect(
          Effect.sync(() => observeTranscripts(held, noted, notices)),
          (defect) =>
            Effect.sync(() =>
              report(
                `the agents' transcripts could not be noted: ${defect instanceof Error ? defect.message : String(defect)}`,
              ),
            ),
        ),
    ),
  );
  const told = new Set<string>();

  const announced = (askId: string) =>
    Effect.sync(() => {
      if (!state.snapshot().machineCommands.asks.some((ask) => ask.id === askId)) return;
      const subject = { kind: NOTICE_KIND.MACHINE_COMMAND_ASK, askId } as const;
      notices.heard(subject);

      if (focused) return;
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
