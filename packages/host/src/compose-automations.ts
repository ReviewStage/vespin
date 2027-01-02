import type { HostedAutomationClient } from "@repo/features";
import { AGENT_STATUS } from "@repo/features/agent-wire";
import {
  AUTOMATION_RUNS_READ,
  AUTOMATION_WORKSPACE_RUNS_READ,
  AUTOMATIONS_READ,
  type AutomationsLiveRows,
  automationRunsGraceEdge,
  automationRunsOfLiveRows,
  automationWorkspaceRunsGraceEdge,
  automationWorkspaceRunsOfLiveRows,
} from "@repo/features/automation-live";
import {
  AUTOMATION_CALL_FAILURE,
  AUTOMATION_FOLLOW,
  type AutomationChangeParams,
  type AutomationCreateParams,
  type AutomationDeletedView,
  type AutomationFollow,
  type AutomationIdParams,
  type AutomationRunParams,
  type AutomationRunsOlderParams,
  type AutomationRunsOlderView,
  type AutomationRunView,
  type AutomationView,
  type AutomationWorkspaceRunsOlderParams,
  type AutomationWorkspaceRunsOlderView,
} from "@repo/features/automation-view";
import {
  AUTOMATION_BOUNDS,
  type AutomationRunSummary,
  type AutomationWorkspaceRun,
  automationRunSummarySchema,
  automationWorkspaceRunSchema,
} from "@repo/features/automation-wire";
import { refusedFacts } from "@repo/features/failure-facts";
import { LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import {
  declaredWrite,
  type EntityPool,
  ephemeral,
  type FieldChange,
  NOT_KEPT,
  ROW_GONE,
  type WriteDeclaration,
} from "@repo/sync";
import { Data, Effect, Result, Schema, type Scope } from "effect";
import { Base64Url, Hex } from "effect/encoding";
import * as HttpClient from "effect/http/HttpClient";
import { type Asked, askedOf, gateOf } from "./account-gate.js";
import { type AppAutomationRun, type AppHostReads, NO_KEYS_HELD } from "./app-state.js";
import {
  AUTOMATION,
  type AutomationListCollections,
  type AutomationRow,
  answeredRow,
  askedRow,
  automationListCollections,
  changedFields,
  ranFields,
  startingRun,
  writtenFields,
} from "./automation-collections.js";
import { followAutomationRead, historyAtEdges } from "./automation-follow.js";
import type { AccountComposer } from "./compose-account.js";
import type { Composer } from "./composer.js";
import { type AUTOMATION_ACTS, AUTOMATION_FOLLOWS } from "./contract/index.js";
import { type HeldKeeping, type HeldKeptStore, keptAsIs } from "./held-kept.js";
import { type HostActTable, liveTold } from "./host-acts.js";
import type { HostKernel } from "./host-kernel.js";
import {
  type LogPage,
  type LogWindow,
  type NewestLay,
  withNewestPage,
  withOlderPage,
} from "./kept-log.js";
import { type HeldAnswers, type HeldRows, type HeldSlice, heldSlice } from "./live-collection.js";
import { confirmWrite, type TxWait } from "./live-follow.js";
import type { RunMode } from "./run-mode.js";

export type AutomationsClient = Pick<
  HostedAutomationClient,
  | "create"
  | "change"
  | "remove"
  | "runNow"
  | "replaceWebhookSecret"
  | "runs"
  | "runsDaily"
  | "workspaceRuns"
  | "liveRead"
>;

export interface AutomationsDependencies {
  kernel: Pick<HostKernel, "emit" | "now" | "createId" | "hostedServiceBaseUrl"> & {
    runMode: Pick<RunMode, "sendsNetwork">;
  };
  account: Pick<AccountComposer, "capabilitiesActive">;
  accountId: () => string | undefined;
  client: AutomationsClient;
  pool: EntityPool;
  held?: HeldKeptStore | undefined;
}

export interface AutomationsComposer extends Composer {
  readonly acts: HostActTable<typeof AUTOMATION_ACTS> & HostActTable<typeof AUTOMATION_FOLLOWS>;
  readonly open: Effect.Effect<void>;
  readonly reset: Effect.Effect<void>;
}

type ByKind<Value> = Readonly<Record<AutomationFollow["kind"], Value>>;

type Waits = ByKind<Map<string, TxWait>>;

type RunsWindow = LogWindow<AutomationRunSummary, string>;

type WorkspaceRunsWindow = LogWindow<AutomationWorkspaceRun, string>;

interface RunState {
  readonly windows: Map<string, RunsWindow>;
  readonly paged: Set<string>;
  readonly workspaceWindows: Map<string, WorkspaceRunsWindow>;
  readonly workspaceResets: Map<string, number>;
  readonly refusedHere: Set<string>;
  readonly waits: Waits;
  readonly lists: Map<string, AutomationListCollections>;
  readonly runsOut: Map<string, Map<string, AppAutomationRun>>;
  readonly runsLive: Map<string, ReadonlySet<string>>;
  readonly workspaceLive: Map<string, ReadonlySet<string>>;
  readonly workspaceSeenLive: Map<string, ReadonlySet<string>>;
}

interface Held extends RunState {
  readonly slices: ByKind<HeldSlice<string>>;
  readonly runRows: HeldRows<string, readonly AutomationRunSummary[]>;
  readonly workspaceRunRows: HeldRows<string, readonly AutomationWorkspaceRun[]>;
}

interface AutomationFollows {
  readonly [AUTOMATION_FOLLOW.WORKSPACE]: (
    workspaceId: string,
    answers: HeldAnswers<AppHostReads[typeof LIVE_READ.AUTOMATIONS]>,
  ) => Effect.Effect<void>;
  readonly [AUTOMATION_FOLLOW.RUNS]: (
    automationId: string,
    answers: HeldAnswers<AppHostReads[typeof LIVE_READ.AUTOMATION_RUNS]>,
  ) => Effect.Effect<void>;
  readonly [AUTOMATION_FOLLOW.WORKSPACE_RUNS]: (
    workspaceId: string,
    answers: HeldAnswers<AppHostReads[typeof LIVE_READ.AUTOMATION_WORKSPACE_RUNS]>,
  ) => Effect.Effect<void>;
}

const UNANSWERED = { failure: AUTOMATION_CALL_FAILURE.UNANSWERED } as const;

const AUTOMATION_GONE = refusedFacts(AUTOMATION_CALL_FAILURE.NOT_FOUND, undefined);

const KEPT_RUN_HISTORIES = 20;

function keptRuns(
  store: HeldKeptStore | undefined,
): HeldKeeping<string, readonly AutomationRunSummary[]> {
  return keptAsIs(store, {
    read: "automationRuns",
    version: 1,
    entries: KEPT_RUN_HISTORIES,
    keyOf: (automationId: string) => automationId,
    schema: Schema.Array(automationRunSummarySchema),
  });
}

const KEPT_OLDER_WORKSPACE_RUNS = 96 * 1024;

function keptWorkspaceRunsOf(
  newestFirst: readonly AutomationWorkspaceRun[],
): readonly AutomationWorkspaceRun[] {
  const page = AUTOMATION_BOUNDS.WORKSPACE_RUNS_PAGE;
  let end = Math.min(page, newestFirst.length);
  let older = 0;

  while (end < newestFirst.length) {
    const next = newestFirst.slice(end, end + page);
    older += JSON.stringify(next).length;

    if (older > KEPT_OLDER_WORKSPACE_RUNS) break;
    end += next.length;
  }

  return newestFirst.slice(0, end);
}

function keptWorkspaceRuns(
  store: HeldKeptStore | undefined,
  refusedHere: ReadonlySet<string>,
): HeldKeeping<string, readonly AutomationWorkspaceRun[]> {
  const kept = keptAsIs(store, {
    read: "automationWorkspaceRuns",
    version: 1,
    entries: KEPT_RUN_HISTORIES,
    keyOf: (workspaceId: string) => workspaceId,
    schema: Schema.Array(automationWorkspaceRunSchema),
  });

  if ("ephemeral" in kept) return kept;

  return {
    ...kept,
    loaded: (workspaceId) =>
      Effect.flatMap(kept.loaded(workspaceId), (runs) =>
        runs?.some((run) => refusedHere.has(run.automation.id)) === true
          ? Effect.as(kept.forget(workspaceId), undefined)
          : Effect.succeed(runs),
      ),
    keep: (workspaceId, runs) =>
      Effect.suspend(() => kept.keep(workspaceId, keptWorkspaceRunsOf(runs))),
  };
}

function runsPage<Run extends AutomationRunSummary>(
  newestFirst: readonly Run[],
  size: number = AUTOMATION_BOUNDS.RUNS_PAGE,
): LogPage<Run, string> {
  const rows = newestFirst.toReversed();
  const oldest = rows[0];

  return newestFirst.length >= size && oldest !== undefined
    ? { rows, before: oldest.id }
    : { rows };
}

function withRunsOut(
  runs: readonly AppAutomationRun[],
  out: ReadonlyMap<string, AppAutomationRun> | undefined,
): readonly AppAutomationRun[] {
  if (out === undefined || out.size === 0) return runs;
  const carried = new Set(runs.map((run) => run.id));
  const standing = [...out.values()].filter((run) => !carried.has(run.id)).toReversed();

  return standing.length === 0 ? runs : [...standing, ...runs];
}

const workspaceRunsPage = (
  newestFirst: readonly AutomationWorkspaceRun[],
): LogPage<AutomationWorkspaceRun, string> =>
  runsPage(newestFirst, AUTOMATION_BOUNDS.WORKSPACE_RUNS_PAGE);

function applyRuns<Run extends AutomationRunSummary>(
  held: readonly Run[],
  page: readonly Run[],
): readonly Run[] {
  const carried = new Map(page.map((run) => [run.id, run]));
  const ids = new Set(held.map((run) => run.id));

  const laid = held.map((run) => {
    const now = carried.get(run.id);

    return now === undefined || JSON.stringify(now) === JSON.stringify(run) ? run : now;
  });

  return [...laid, ...page.filter((run) => !ids.has(run.id))];
}

const NEWEST_RUNS: NewestLay<AutomationRunSummary> = {
  apply: applyRuns,
  dropsNewer: true,
  drawsGaps: false,
};

const NEWEST_WORKSPACE_RUNS: NewestLay<AutomationWorkspaceRun> = {
  apply: applyRuns,
  dropsNewer: true,
  drawsGaps: false,
};

const workspaceRunsWindow = (newestFirst: readonly AutomationWorkspaceRun[]): WorkspaceRunsWindow =>
  withNewestPage(undefined, workspaceRunsPage(newestFirst), NEWEST_WORKSPACE_RUNS);

function holdsUnread(
  window: WorkspaceRunsWindow,
  list: AutomationListCollections | undefined,
  live: ReadonlySet<string>,
): boolean {
  if (list === undefined || !list.served()) return false;

  return window.rows.some((run) => !live.has(run.id) && !list.holds(run.automation.id));
}

function livePageWindow(
  window: WorkspaceRunsWindow,
  live: ReadonlySet<string>,
): WorkspaceRunsWindow {
  return workspaceRunsWindow(window.rows.filter((run) => live.has(run.id)).toReversed());
}

function laidUnder<Run extends AutomationRunSummary>(
  newestFirst: readonly Run[],
  older: readonly Run[],
): readonly Run[] {
  const ids = new Set(newestFirst.map((run) => run.id));

  return [...newestFirst, ...older.filter((run) => !ids.has(run.id))];
}

const NO_OLDER_RUNS = { more: false } as const;

const NONE_DROPPED: ReadonlySet<string> = new Set();

function liveThrough(
  held: ReadonlySet<string> | undefined,
  runs: readonly AutomationRunSummary[],
): ReadonlySet<string> {
  return new Set([...(held ?? []), ...runs.map((run) => run.id)]);
}

function handedOnAcross<Run extends AutomationRunSummary>(
  newestFirst: readonly Run[],
  live: ReadonlySet<string> | undefined,
): readonly Run[] {
  const taken = new Set<string>();

  return newestFirst.map((run) => {
    const { agent } = run;

    if (agent === null) return run;
    const handedOn = taken.has(agent.id) && live?.has(run.id) !== true;
    taken.add(agent.id);

    if (
      !handedOn ||
      (agent.status === AGENT_STATUS.COMPLETED && agent.failureReason === undefined)
    ) {
      return run;
    }

    const { failureReason: _settled, ...earlier } = agent;

    return { ...run, agent: { ...earlier, status: AGENT_STATUS.COMPLETED } };
  });
}

const WEBHOOK_SECRET_BYTES = 32;

function mintedWebhookSecret(): string {
  return Base64Url.encode(crypto.getRandomValues(new Uint8Array(WEBHOOK_SECRET_BYTES)));
}

function webhookSecretHash(secret: string): Effect.Effect<string, WebhookSecretHashFailed> {
  return Effect.map(
    Effect.tryPromise({
      try: () => crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret)),
      catch: (cause) => new WebhookSecretHashFailed({ cause }),
    }),
    (digest) => Hex.encode(new Uint8Array(digest)),
  );
}

class WebhookSecretHashFailed extends Data.TaggedError("WebhookSecretHashFailed")<{
  readonly cause: unknown;
}> {}

function handing(standing: Map<string, TxWait>, id: string) {
  let handed: TxWait | undefined;

  return {
    onTxWait: (wait: TxWait | undefined) => {
      if (wait !== undefined) standing.set(id, wait);
      else if (standing.get(id) === handed) standing.delete(id);
      handed = wait;
    },
    handed: () => handed,
  };
}

function automationFollows(
  dependencies: AutomationsDependencies,
  asked: Asked,
  state: RunState,
): AutomationFollows {
  const { kernel, client } = dependencies;
  const workspaceRunsHeld = new Map<string, HeldAnswers<readonly AutomationWorkspaceRun[]>>();
  const workspaceListed = new Map<string, ReadonlySet<string>>();

  const pagedAgain = (workspaceId: string) => {
    const window = state.workspaceWindows.get(workspaceId);
    const answers = workspaceRunsHeld.get(workspaceId);
    const live = state.workspaceLive.get(workspaceId);

    if (window === undefined || answers === undefined || live === undefined) return;
    const standing = livePageWindow(window, live);
    state.workspaceResets.set(workspaceId, (state.workspaceResets.get(workspaceId) ?? 0) + 1);
    state.workspaceWindows.set(workspaceId, standing);
    answers.answered(
      handedOnAcross(standing.rows.toReversed(), state.workspaceSeenLive.get(workspaceId)),
    );
  };

  const readsOtherwise = (workspaceId: string, rows: AutomationsLiveRows) => {
    const was = workspaceListed.get(workspaceId);
    workspaceListed.set(workspaceId, new Set(rows.automations.map((each) => each.id)));
    const window = state.workspaceWindows.get(workspaceId);
    const live = state.workspaceLive.get(workspaceId);

    if (window === undefined || live === undefined) return false;

    if (holdsUnread(window, state.lists.get(workspaceId), live)) return true;
    const oldestLive = window.rows.find((run) => live.has(run.id));

    return (
      was !== undefined &&
      oldestLive !== undefined &&
      rows.automations.some((each) => !was.has(each.id) && each.createdAt < oldestLive.firedAt)
    );
  };

  const sealed = <Answer>(
    userId: string | undefined,
    read: (userId: string) => Effect.Effect<Answer, never, HttpClient.HttpClient>,
  ) => (userId === undefined ? Effect.succeed(LIVE_SIGNED_OUT) : asked(read(userId)));

  return {
    [AUTOMATION_FOLLOW.WORKSPACE]: (workspaceId, answers) => {
      const userId = dependencies.accountId();
      const wait = handing(state.waits[AUTOMATION_FOLLOW.WORKSPACE], workspaceId);

      return Effect.scoped(
        Effect.gen(function* () {
          const list = yield* automationListCollections({
            pool: dependencies.pool,
            workspaceId,
            draw: answers.answered,
            serviceBaseUrl: kernel.hostedServiceBaseUrl,
            txWait: wait.handed,
          });

          state.lists.set(workspaceId, list);
          yield* Effect.addFinalizer(() =>
            Effect.sync(() => {
              if (state.lists.get(workspaceId) === list) {
                state.lists.delete(workspaceId);
                workspaceListed.delete(workspaceId);
              }
            }),
          );
          yield* followAutomationRead(AUTOMATIONS_READ.rows, {
            live: (poll, after) =>
              sealed(userId, (user) =>
                client.liveRead(
                  AUTOMATIONS_READ,
                  { workspaceId, userId: user },
                  poll ? { after } : undefined,
                ),
              ),
            take: (rows) =>
              Effect.andThen(
                list.answer(rows),
                Effect.sync(() => {
                  if (readsOtherwise(workspaceId, rows)) pagedAgain(workspaceId);
                }),
              ),
            unanswered: answers.unanswered,
            onTxWait: wait.onTxWait,
          });
        }),
      );
    },
    [AUTOMATION_FOLLOW.RUNS]: (automationId, answers) => {
      const userId = dependencies.accountId();
      const wait = handing(state.waits[AUTOMATION_FOLLOW.RUNS], automationId);

      const draw = (runs: readonly AutomationRunSummary[]) => {
        const page = runsPage(runs);
        state.runsLive.set(automationId, liveThrough(state.runsLive.get(automationId), runs));

        if (!state.paged.has(automationId)) {
          state.windows.set(automationId, withNewestPage(undefined, page, NEWEST_RUNS));
          const out = state.runsOut.get(automationId);

          return out === undefined
            ? answers.answered(runs)
            : answers.answered(withRunsOut(runs, out), () => runs);
        }

        const joined = withNewestPage(state.windows.get(automationId), page, NEWEST_RUNS);
        state.windows.set(automationId, joined);
        answers.answered(
          withRunsOut(
            handedOnAcross(joined.rows.toReversed(), state.runsLive.get(automationId)),
            state.runsOut.get(automationId),
          ),
          () => runs,
        );
      };

      return Effect.scoped(
        Effect.flatMap(
          Effect.andThen(
            Effect.addFinalizer(() =>
              Effect.sync(() => {
                state.windows.delete(automationId);
                state.paged.delete(automationId);
                state.runsLive.delete(automationId);
              }),
            ),
            historyAtEdges(automationRunsOfLiveRows, automationRunsGraceEdge, draw),
          ),
          (take) =>
            followAutomationRead(AUTOMATION_RUNS_READ.rows, {
              live: (poll, after) =>
                sealed(userId, (user) =>
                  client.liveRead(
                    AUTOMATION_RUNS_READ,
                    { id: automationId, userId: user },
                    poll ? { after } : undefined,
                  ),
                ),
              take,
              unanswered: answers.unanswered,
              gone: () => {
                state.refusedHere.add(automationId);
                state.windows.delete(automationId);

                for (const [workspaceId, held] of workspaceRunsHeld) {
                  if (held.rows()?.some((run) => run.automation.id === automationId) === true) {
                    state.workspaceWindows.delete(workspaceId);
                    held.refused(AUTOMATION_GONE);
                  }
                }

                answers.refused(AUTOMATION_GONE);
              },
              onTxWait: wait.onTxWait,
            }),
        ),
      );
    },
    [AUTOMATION_FOLLOW.WORKSPACE_RUNS]: (workspaceId, answers) => {
      const userId = dependencies.accountId();
      const wait = handing(state.waits[AUTOMATION_FOLLOW.WORKSPACE_RUNS], workspaceId);

      const draw = (runs: readonly AutomationWorkspaceRun[]) => {
        if (runs.some((run) => state.refusedHere.has(run.automation.id)))
          return answers.refused(AUTOMATION_GONE);

        const drawn = answers.rows();

        const stood =
          state.workspaceWindows.get(workspaceId) ??
          (drawn === undefined ? undefined : workspaceRunsWindow(drawn));

        const live = new Set(runs.map((run) => run.id));
        const joined = withNewestPage(stood, workspaceRunsPage(runs), NEWEST_WORKSPACE_RUNS);

        const unread = holdsUnread(joined, state.lists.get(workspaceId), live);
        const window = unread ? livePageWindow(joined, live) : joined;

        if (unread)
          state.workspaceResets.set(workspaceId, (state.workspaceResets.get(workspaceId) ?? 0) + 1);

        const everLive = liveThrough(state.workspaceSeenLive.get(workspaceId), runs);
        state.workspaceLive.set(workspaceId, live);
        state.workspaceSeenLive.set(workspaceId, everLive);
        state.workspaceWindows.set(workspaceId, window);
        answers.answered(handedOnAcross(window.rows.toReversed(), everLive));
      };

      return Effect.scoped(
        Effect.flatMap(
          Effect.andThen(
            Effect.acquireRelease(
              Effect.sync(() => workspaceRunsHeld.set(workspaceId, answers)),
              () =>
                Effect.sync(() => {
                  if (workspaceRunsHeld.get(workspaceId) === answers) {
                    workspaceRunsHeld.delete(workspaceId);
                  }

                  state.workspaceWindows.delete(workspaceId);
                  state.workspaceLive.delete(workspaceId);
                  state.workspaceSeenLive.delete(workspaceId);
                }),
            ),
            historyAtEdges(
              automationWorkspaceRunsOfLiveRows,
              automationWorkspaceRunsGraceEdge,
              draw,
            ),
          ),
          (take) =>
            followAutomationRead(AUTOMATION_WORKSPACE_RUNS_READ.rows, {
              live: (poll, after) =>
                sealed(userId, (user) =>
                  client.liveRead(
                    AUTOMATION_WORKSPACE_RUNS_READ,
                    { workspaceId, userId: user },
                    poll ? { after } : undefined,
                  ),
                ),
              take,
              unanswered: answers.unanswered,
              gone: () => {
                state.workspaceWindows.delete(workspaceId);
                answers.refused(AUTOMATION_GONE);
              },
              onTxWait: wait.onTxWait,
            }),
        ),
      );
    },
  };
}

export function composeAutomations(
  dependencies: AutomationsDependencies,
): Effect.Effect<AutomationsComposer, never, Scope.Scope | HttpClient.HttpClient> {
  return Effect.gen(function* () {
    const http = yield* HttpClient.HttpClient;
    const { kernel } = dependencies;
    const gate = gateOf(dependencies);
    const asked = askedOf(dependencies, http);

    const state: RunState = {
      windows: new Map(),
      paged: new Set(),
      workspaceWindows: new Map(),
      workspaceResets: new Map(),
      refusedHere: new Set(),
      waits: {
        [AUTOMATION_FOLLOW.WORKSPACE]: new Map(),
        [AUTOMATION_FOLLOW.RUNS]: new Map(),
        [AUTOMATION_FOLLOW.WORKSPACE_RUNS]: new Map(),
      },
      lists: new Map(),
      runsOut: new Map(),
      runsLive: new Map(),
      workspaceLive: new Map(),
      workspaceSeenLive: new Map(),
    };

    const follows = automationFollows(dependencies, asked, state);

    const follow = AUTOMATION_FOLLOWS.AUTOMATIONS_FOLLOW;

    const sliced = yield* Effect.all({
      [AUTOMATION_FOLLOW.WORKSPACE]: heldSlice<typeof LIVE_READ.AUTOMATIONS, string>({
        slice: LIVE_READ.AUTOMATIONS,
        kept: ephemeral(NOT_KEPT.POOL),
        empty: NO_KEYS_HELD,
        path: (workspaceId) => [workspaceId],
        gate,
        follow: follows[AUTOMATION_FOLLOW.WORKSPACE],
        tell: liveTold(kernel.emit, follow, LIVE_READ.AUTOMATIONS),
      }),
      [AUTOMATION_FOLLOW.RUNS]: heldSlice<typeof LIVE_READ.AUTOMATION_RUNS, string>({
        slice: LIVE_READ.AUTOMATION_RUNS,
        empty: NO_KEYS_HELD,
        path: (automationId) => [automationId],
        gate,
        follow: follows[AUTOMATION_FOLLOW.RUNS],
        tell: liveTold(kernel.emit, follow, LIVE_READ.AUTOMATION_RUNS),
        kept: keptRuns(dependencies.held),
      }),
      [AUTOMATION_FOLLOW.WORKSPACE_RUNS]: heldSlice<
        typeof LIVE_READ.AUTOMATION_WORKSPACE_RUNS,
        string
      >({
        slice: LIVE_READ.AUTOMATION_WORKSPACE_RUNS,
        empty: NO_KEYS_HELD,
        path: (workspaceId) => [workspaceId],
        gate,
        follow: follows[AUTOMATION_FOLLOW.WORKSPACE_RUNS],
        tell: liveTold(kernel.emit, follow, LIVE_READ.AUTOMATION_WORKSPACE_RUNS),
        kept: keptWorkspaceRuns(dependencies.held, state.refusedHere),
      }),
    });

    return composed(dependencies, gate, asked, {
      ...state,
      slices: sliced,
      runRows: sliced[AUTOMATION_FOLLOW.RUNS],
      workspaceRunRows: sliced[AUTOMATION_FOLLOW.WORKSPACE_RUNS],
    });
  });
}

function composed(
  dependencies: AutomationsDependencies,
  gate: () => boolean,
  asked: Asked,
  state: Held,
): AutomationsComposer {
  const { kernel, client } = dependencies;

  const olderRuns = ({
    automationId,
  }: AutomationRunsOlderParams): Effect.Effect<AutomationRunsOlderView> =>
    Effect.gen(function* () {
      const drawn = state.runRows.rowsOf(automationId);

      const held =
        state.windows.get(automationId) ??
        (drawn === undefined ? undefined : withNewestPage(undefined, runsPage(drawn), NEWEST_RUNS));

      if (held?.before === undefined) return NO_OLDER_RUNS;
      const before = held.before;
      const answer = yield* asked(client.runs({ automationId, before }));

      if ("failure" in answer) return answer;
      const standing = state.windows.get(automationId) ?? held;
      const laid = withOlderPage(standing, before, runsPage(answer.runs));

      if (laid === undefined || state.runRows.rowsOf(automationId) === undefined) {
        return { more: standing.before !== undefined };
      }

      state.windows.set(automationId, laid);
      state.paged.add(automationId);
      state.runRows.lay(
        automationId,
        handedOnAcross(laid.rows.toReversed(), state.runsLive.get(automationId)),
      );

      return { more: laid.before !== undefined };
    });

  const olderWorkspaceRuns = ({
    workspaceId,
  }: AutomationWorkspaceRunsOlderParams): Effect.Effect<AutomationWorkspaceRunsOlderView> =>
    Effect.gen(function* () {
      const drawn = state.workspaceRunRows.rowsOf(workspaceId);

      const held =
        state.workspaceWindows.get(workspaceId) ??
        (drawn === undefined ? undefined : workspaceRunsWindow(drawn));

      if (held?.before === undefined) return NO_OLDER_RUNS;
      const before = held.before;
      const resets = state.workspaceResets.get(workspaceId);
      const answer = yield* asked(client.workspaceRuns({ workspaceId, before }));

      if ("failure" in answer) return answer;
      const standing = state.workspaceWindows.get(workspaceId) ?? held;
      const list = state.lists.get(workspaceId);

      if (
        state.workspaceResets.get(workspaceId) !== resets ||
        (list?.served() === true && answer.runs.some((run) => !list.holds(run.automation.id)))
      ) {
        return { more: true };
      }

      const laid = withOlderPage(standing, before, workspaceRunsPage(answer.runs));

      const placed =
        laid !== undefined &&
        state.workspaceRunRows.paged(workspaceId, (rows) =>
          rows === undefined
            ? undefined
            : handedOnAcross(
                laidUnder(rows, answer.runs),
                state.workspaceSeenLive.get(workspaceId),
              ),
        );

      if (laid === undefined || !placed) return { more: standing.before !== undefined };
      state.workspaceWindows.set(workspaceId, laid);

      return { more: laid.before !== undefined };
    });

  const listShowing = (automationId: string) => {
    for (const [workspaceId, list] of state.lists) {
      if (list.holds(automationId)) return { workspaceId, list };
    }

    return undefined;
  };

  const confirmed = (txid: string | undefined, on: readonly (TxWait | undefined)[]) =>
    Effect.suspend(() => {
      const standing = on.filter((wait): wait is TxWait => wait !== undefined);

      return txid === undefined
        ? Effect.void
        : Effect.asVoid(
            Effect.all(
              standing.map((wait) => confirmWrite(wait, txid)),
              { concurrency: "unbounded" },
            ),
          );
    });

  const waitsShowing = (automationId: string, workspaceId: string | undefined, ran: boolean) => {
    const listed = workspaceId ?? listShowing(automationId)?.workspaceId;

    return [
      listed === undefined ? undefined : state.waits[AUTOMATION_FOLLOW.WORKSPACE].get(listed),
      ran ? state.waits[AUTOMATION_FOLLOW.RUNS].get(automationId) : undefined,
      ran && listed !== undefined
        ? state.waits[AUTOMATION_FOLLOW.WORKSPACE_RUNS].get(listed)
        : undefined,
    ];
  };

  const made: WriteDeclaration<
    AutomationRow,
    FieldChange<AutomationRow>,
    {
      readonly request: AutomationCreateParams & { readonly id: string };
      readonly row: AutomationRow | undefined;
    },
    AutomationView
  > = {
    kind: AUTOMATION,
    keys: ({ request, row }) => (row === undefined ? [] : [request.id]),
    change: ({ row }) => (row === undefined ? () => ({}) : { made: row }),
    send: ({ request }) =>
      Effect.map(asked(client.create(request)), (answer) =>
        "automation" in answer
          ? { answer, txid: answer.txid, taken: { made: answeredRow(answer.automation) } }
          : { refused: answer },
      ),
  };

  const changed: WriteDeclaration<
    AutomationRow,
    FieldChange<AutomationRow>,
    AutomationChangeParams,
    AutomationView
  > = {
    kind: AUTOMATION,
    keys: (change) => [change.automationId],
    change: (change) => () => changedFields(change.change),
    send: (change) =>
      Effect.map(asked(client.change(change)), (answer) =>
        "automation" in answer
          ? { answer, txid: answer.txid, taken: () => writtenFields(answer.automation) }
          : { refused: answer },
      ),
  };

  const deleted: WriteDeclaration<
    AutomationRow,
    FieldChange<AutomationRow>,
    AutomationIdParams,
    AutomationDeletedView
  > = {
    kind: AUTOMATION,
    keys: (named) => [named.automationId],
    change: () => () => ROW_GONE,
    send: (named) =>
      Effect.map(asked(client.remove(named)), (answer) =>
        "deleted" in answer ? { answer, txid: answer.txid } : { refused: answer },
      ),
  };

  const ran: WriteDeclaration<
    AutomationRow,
    FieldChange<AutomationRow>,
    AutomationRunParams & { readonly at: number },
    AutomationRunView
  > = {
    kind: AUTOMATION,
    keys: ({ automationId }) => [automationId],
    change:
      ({ idempotencyKey, at }) =>
      () =>
        ranFields(startingRun(idempotencyKey, at)),
    send: ({ automationId, idempotencyKey, payload, replayRunId }) =>
      Effect.map(
        asked(
          client.runNow({
            automationId,
            idempotencyKey,
            ...(payload === undefined ? undefined : { payload }),
            ...(replayRunId === undefined ? undefined : { replayRunId }),
          }),
        ),
        (answer) => {
          if (!("run" in answer)) return { refused: answer };
          const { run } = answer;

          const standsAs: FieldChange<AutomationRow> = (row) =>
            row.runId === run.id || (row.runFiredAt ?? 0) > run.firedAt ? {} : ranFields(run);

          return { answer, txid: answer.txid, standsAs };
        },
      ),
  };

  const relaidRuns = (automationId: string, dropping: ReadonlySet<string>) => {
    const drawn = state.runRows.rowsOf(automationId);

    if (drawn === undefined) return;
    const out = state.runsOut.get(automationId);
    const kept = drawn.filter((run) => !dropping.has(run.id));
    state.runRows.lay(automationId, withRunsOut(kept, out));
  };

  const standRun = (
    automationId: string,
    key: string,
    run: AppAutomationRun | undefined,
    dropping: ReadonlySet<string>,
  ) => {
    const out = state.runsOut.get(automationId) ?? new Map<string, AppAutomationRun>();

    if (run === undefined) out.delete(key);
    else out.set(key, run);

    if (out.size === 0) state.runsOut.delete(automationId);
    else state.runsOut.set(automationId, out);
    relaidRuns(automationId, dropping);
  };

  const instantRun = (run: AutomationRunParams) =>
    Effect.gen(function* () {
      const { automationId, idempotencyKey: key } = run;
      const at = kernel.now();
      standRun(automationId, key, { ...startingRun(key, at), pending: true }, NONE_DROPPED);
      const answer = yield* dependencies.pool.write(ran, { ...run, at });

      if (!("run" in answer)) {
        standRun(automationId, key, undefined, new Set([key]));

        return answer;
      }

      standRun(automationId, key, answer.run, new Set([key]));
      yield* confirmed(answer.txid, waitsShowing(automationId, undefined, true));
      standRun(automationId, key, undefined, NONE_DROPPED);

      return answer;
    });

  const acts: AutomationsComposer["acts"] = {
    AUTOMATIONS_CREATE: declaredWrite(dependencies.pool, made, {
      read: (asked: AutomationCreateParams) =>
        Effect.sync(() => {
          const request = { ...asked, id: asked.id ?? kernel.createId() };
          const userId = dependencies.accountId();

          return {
            request,
            row:
              gate() && userId !== undefined
                ? askedRow(request, { userId, at: kernel.now() })
                : undefined,
          };
        }),
    }),
    AUTOMATIONS_CHANGE: declaredWrite(dependencies.pool, changed),
    AUTOMATIONS_DELETE: declaredWrite(dependencies.pool, deleted),
    AUTOMATIONS_RUN: instantRun,
    AUTOMATIONS_NEW_WEBHOOK_SECRET: (named) =>
      Effect.gen(function* () {
        if (!gate()) return UNANSWERED;
        const secret = mintedWebhookSecret();
        const hashed = yield* Effect.result(webhookSecretHash(secret));

        if (Result.isFailure(hashed)) return UNANSWERED;

        const replaced = yield* asked(
          client.replaceWebhookSecret({
            automationId: named.automationId,
            webhookSecretHash: hashed.success,
          }),
        );

        if ("failure" in replaced) return replaced;
        yield* confirmed(
          replaced.txid,
          waitsShowing(replaced.automation.id, replaced.automation.workspaceId, false),
        );

        return { automation: replaced.automation, webhookSecret: secret };
      }),
    AUTOMATIONS_RUNS_OLDER: olderRuns,
    AUTOMATIONS_RUNS_DAILY: (params) => asked(client.runsDaily(params)),
    AUTOMATIONS_WORKSPACE_RUNS_OLDER: olderWorkspaceRuns,
    AUTOMATIONS_FOLLOW: {
      hold: ({ kind, id }) => state.slices[kind].hold(id),
      live: ({ kind, id }) => state.slices[kind].live(id),
      retry: ({ kind, id }) => state.slices[kind].retry(id),
    },
  };

  const kinds = Object.values(AUTOMATION_FOLLOW);

  const reset = Effect.andThen(
    Effect.forEach(kinds, (kind) => state.slices[kind].end, { discard: true }),
    Effect.sync(() => {
      state.refusedHere.clear();
      state.windows.clear();
      state.paged.clear();
      state.runsOut.clear();
      state.runsLive.clear();
      state.workspaceWindows.clear();
      state.workspaceResets.clear();
      state.workspaceLive.clear();
      state.workspaceSeenLive.clear();
    }),
  );

  const open = Effect.forEach(kinds, (kind) => state.slices[kind].open, { discard: true });

  return { methods: {}, acts, lifetime: Effect.void, open, reset };
}
