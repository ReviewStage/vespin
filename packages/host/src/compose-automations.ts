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
import {
  type ExperimentOn,
  type HeldKept,
  type HeldKeptStore,
  keptHeld,
  NOT_STORED,
} from "./held-kept.js";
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
  /** Whether Instant surfaces is on in a workspace, which an automation's older runs, and the workspace's own, are paged behind. */
  instant: ExperimentOn;
}

export interface AutomationsComposer extends Composer {
  readonly acts: HostActTable<typeof AUTOMATION_ACTS> & HostActTable<typeof AUTOMATION_FOLLOWS>;
  readonly open: Effect.Effect<void>;
  readonly reset: Effect.Effect<void>;
}

type ByKind<Value> = Readonly<Record<AutomationFollow["kind"], Value>>;

type Waits = ByKind<Map<string, TxWait>>;

/** An automation's runs as its window holds them once an older page was read, oldest first (`kept-log.ts`), each page below the run it names. */
type RunsWindow = LogWindow<AutomationRunSummary, string>;

/** A workspace's runs as its window holds them while Instant surfaces is on there, oldest first, each page below the run it names. */
type WorkspaceRunsWindow = LogWindow<AutomationWorkspaceRun, string>;

interface Held {
  readonly slices: ByKind<HeldSlice<string>>;
  readonly windows: Map<string, RunsWindow>;
  /** The automations an older page of runs was laid on, by the workspace whose Instant surfaces it was read under, which their live read's newest page is joined on to while it stays on. */
  readonly paged: Map<string, string>;
  /** The runs each automation's held read draws, which an older page is laid on apart from its follow. */
  readonly runRows: HeldRows<string, readonly AutomationRunSummary[]>;
  /** Each workspace's runs as its window holds them, by workspace, while Instant surfaces is on there. */
  readonly workspaceWindows: Map<string, WorkspaceRunsWindow>;
  /** The runs each workspace's held read draws, which an older page is laid on apart from its follow. */
  readonly workspaceRunRows: HeldRows<string, readonly AutomationWorkspaceRun[]>;
  /** How many times each workspace's runs held past its live page were let go to be paged again, which an older page out meanwhile is laid on none of. */
  readonly workspaceResets: Map<string, number>;
  readonly refusedHere: Set<string>;
  readonly waits: Waits;
  readonly lists: Map<string, AutomationListCollections>;
  /** Each automation's Run now presses still standing, by the press's key: the run drawn queued until the service answers, then the run it made until its runs' read carries it. */
  readonly runsOut: Map<string, Map<string, AppAutomationRun>>;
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

type Asked = <Answer>(
  call: Effect.Effect<Answer, never, HttpClient.HttpClient>,
) => Effect.Effect<Answer | typeof UNANSWERED>;

const UNANSWERED = { failure: AUTOMATION_CALL_FAILURE.UNANSWERED } as const;

const KEPT_RUN_HISTORIES = 20;

function keptRuns(store: HeldKeptStore): HeldKept<string, readonly AutomationRunSummary[]> {
  return keptHeld(store, {
    read: "automationRuns",
    version: 1,
    entries: KEPT_RUN_HISTORIES,
    keyOf: (automationId: string) => automationId,
    schema: Schema.Array(automationRunSummarySchema),
    keptOf: (runs: readonly AutomationRunSummary[]) => runs,
    rowsOf: (runs): readonly AutomationRunSummary[] => runs,
  });
}

/** How much of a workspace's runs past its newest page a launch keeps behind Instant surfaces, in characters of JSON, a whole page at a time, so the kept copy stays well inside its read's room (`HELD_KEPT_CHARACTERS_EACH`). */
const KEPT_OLDER_WORKSPACE_RUNS = 96 * 1024;

/**
 * The runs of a workspace a launch keeps, newest first: its newest page
 * whole, then each page older than it whole while the older pages come to
 * no more than `KEPT_OLDER_WORKSPACE_RUNS`. Note that a run's id is where
 * the runs older than it are read, so the window a launch lays the kept runs
 * back as reads on below the oldest kept (`workspaceRunsWindow`), and that
 * the runs a reader scrolled to are otherwise kept whole, which past the
 * read's room keeps none of them at all.
 */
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

/** A workspace's runs kept across a launch, trimmed to their newest pages while Instant surfaces is on there (`keptWorkspaceRunsOf`), and kept whole, as before it, while it is off. */
function keptWorkspaceRuns(
  store: HeldKeptStore,
  refusedHere: ReadonlySet<string>,
  instant: (workspaceId: string) => boolean,
): HeldKept<string, readonly AutomationWorkspaceRun[]> {
  const kept = keptHeld(store, {
    read: "automationWorkspaceRuns",
    version: 1,
    entries: KEPT_RUN_HISTORIES,
    keyOf: (workspaceId: string) => workspaceId,
    schema: Schema.Array(automationWorkspaceRunSchema),
    keptOf: (runs: readonly AutomationWorkspaceRun[]) => runs,
    rowsOf: (runs): readonly AutomationWorkspaceRun[] => runs,
  });

  return {
    ...kept,
    loaded: (workspaceId) =>
      Effect.flatMap(kept.loaded(workspaceId), (runs) =>
        runs?.some((run) => refusedHere.has(run.automation.id)) === true
          ? Effect.as(kept.forget(workspaceId), undefined)
          : Effect.succeed(runs),
      ),
    keep: (workspaceId, runs) =>
      Effect.suspend(() =>
        kept.keep(workspaceId, instant(workspaceId) ? keptWorkspaceRunsOf(runs) : runs),
      ),
  };
}

/**
 * The runs a page answered, newest first, as a page of the log, oldest
 * first: one as long as a page may be is read below its oldest run, and a
 * shorter one reached the history's start.
 */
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

/** `runs` with each run a Run now still stands as atop them, newest pressed first, but where they carry it already, so a read that lands first never takes a pressed run away. */
function withRunsOut(
  runs: readonly AppAutomationRun[],
  out: ReadonlyMap<string, AppAutomationRun> | undefined,
): readonly AppAutomationRun[] {
  if (out === undefined || out.size === 0) return runs;
  const carried = new Set(runs.map((run) => run.id));
  const standing = [...out.values()].filter((run) => !carried.has(run.id)).toReversed();

  return standing.length === 0 ? runs : [...standing, ...runs];
}

/** A workspace's runs a page answered as a page of its log, as `runsPage` reads an automation's. */
const workspaceRunsPage = (
  newestFirst: readonly AutomationWorkspaceRun[],
): LogPage<AutomationWorkspaceRun, string> =>
  runsPage(newestFirst, AUTOMATION_BOUNDS.WORKSPACE_RUNS_PAGE);

/** Each run held that a page carries, kept as the run held where nothing in it changed, then the page's runs held nowhere. */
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

/**
 * How the newest page the runs' live read answers is joined on: rows held
 * newer than it let go, as its snapshot is the newest there is, and a page
 * meeting none held taken in their place, since no client draws a gap in a
 * run history.
 */
const NEWEST_RUNS: NewestLay<AutomationRunSummary> = {
  apply: applyRuns,
  dropsNewer: true,
  drawsGaps: false,
};

/** How the newest page a workspace's runs' live read answers is joined on, as an automation's is (`NEWEST_RUNS`). */
const NEWEST_WORKSPACE_RUNS: NewestLay<AutomationWorkspaceRun> = {
  apply: applyRuns,
  dropsNewer: true,
  drawsGaps: false,
};

/** `rows` drawn as a window of a workspace's runs, where none was kept of them: the page they stand for, read below their oldest where they fill one. */
const workspaceRunsWindow = (newestFirst: readonly AutomationWorkspaceRun[]): WorkspaceRunsWindow =>
  withNewestPage(undefined, workspaceRunsPage(newestFirst), NEWEST_WORKSPACE_RUNS);

/**
 * Whether `window` holds a run past the live page whose automation the
 * workspace's list, as the service answered it this session, no longer
 * reads: one its owner made personal, or deleted. Note that a run on the
 * live page stands, as one of an automation the list has not caught up with
 * yet.
 */
function holdsUnread(
  window: WorkspaceRunsWindow,
  list: AutomationListCollections | undefined,
  live: ReadonlySet<string>,
): boolean {
  if (list === undefined || !list.served()) return false;

  return window.rows.some((run) => !live.has(run.id) && !list.holds(run.automation.id));
}

/** A workspace's live page as a window of its own, the runs held past it let go, read below its oldest where it fills a page. */
function livePageWindow(
  window: WorkspaceRunsWindow,
  live: ReadonlySet<string>,
): WorkspaceRunsWindow {
  return workspaceRunsWindow(window.rows.filter((run) => live.has(run.id)).toReversed());
}

/** `newestFirst` with each run of `older`, newest first, it does not hold laid under them. */
function laidUnder<Run extends AutomationRunSummary>(
  newestFirst: readonly Run[],
  older: readonly Run[],
): readonly Run[] {
  const ids = new Set(newestFirst.map((run) => run.id));

  return [...newestFirst, ...older.filter((run) => !ids.has(run.id))];
}

const NO_OLDER_RUNS = { more: false } as const;

const NONE_DROPPED: ReadonlySet<string> = new Set();

/**
 * The runs drawn newest first, each whose agent a newer run drawn above it
 * took on drawn as that agent's earlier work, completed, as the live read
 * draws such a run within its page (`automationRunsOfLiveRows`). Note that
 * this holds across pages, since a page read below the newest answers each
 * run's agent as it stands now, the newest run's work among it.
 */
function handedOnAcross<Run extends AutomationRunSummary>(
  newestFirst: readonly Run[],
): readonly Run[] {
  const taken = new Set<string>();

  return newestFirst.map((run) => {
    const { agent } = run;

    if (agent === null) return run;
    const handedOn = taken.has(agent.id);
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
  waits: Waits,
  lists: Held["lists"],
  refusedHere: Set<string>,
  {
    windows,
    paged,
    runsOut,
    workspaceWindows,
    workspaceResets,
  }: Pick<Held, "windows" | "paged" | "runsOut" | "workspaceWindows" | "workspaceResets">,
): AutomationFollows {
  const { kernel, client } = dependencies;
  const workspaceRunsHeld = new Map<string, HeldAnswers<readonly AutomationWorkspaceRun[]>>();
  /** The runs each workspace's live read's newest page carried last, which stand whatever its list holds. */
  const workspaceLive = new Map<string, ReadonlySet<string>>();
  /** The automations each workspace's list, as the service answered it, held last. */
  const workspaceListed = new Map<string, ReadonlySet<string>>();

  /**
   * The workspace's runs held past its live page let go, the live page
   * standing alone, so the reader pages them again below it. Note that this
   * is how a change in which automations the account reads there is met,
   * one made personal or shared again: what was read past the page no longer
   * stands for what the reader may read, and paging again reads it as it
   * stands now.
   */
  const pagedAgain = (workspaceId: string) => {
    const window = workspaceWindows.get(workspaceId);
    const answers = workspaceRunsHeld.get(workspaceId);
    const live = workspaceLive.get(workspaceId);

    if (window === undefined || answers === undefined || live === undefined) return;
    const standing = livePageWindow(window, live);
    workspaceResets.set(workspaceId, (workspaceResets.get(workspaceId) ?? 0) + 1);
    workspaceWindows.set(workspaceId, standing);
    answers.answered(handedOnAcross(standing.rows.toReversed()));
  };

  /**
   * Whether the list, as the service answers it now, moved which of the
   * workspace's automations made before its live page's oldest run the
   * account reads: one it reads no longer that a run held past the page is
   * of, or one it reads now and did not, whose runs may stand among those
   * held.
   */
  const readsOtherwise = (workspaceId: string, rows: AutomationsLiveRows) => {
    const was = workspaceListed.get(workspaceId);
    workspaceListed.set(workspaceId, new Set(rows.automations.map((each) => each.id)));
    const window = workspaceWindows.get(workspaceId);
    const live = workspaceLive.get(workspaceId);

    if (window === undefined || live === undefined) return false;

    if (holdsUnread(window, lists.get(workspaceId), live)) return true;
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
      const wait = handing(waits[AUTOMATION_FOLLOW.WORKSPACE], workspaceId);

      return Effect.scoped(
        Effect.gen(function* () {
          const list = yield* automationListCollections({
            pool: dependencies.pool,
            workspaceId,
            draw: answers.answered,
            serviceBaseUrl: kernel.hostedServiceBaseUrl,
            txWait: wait.handed,
          });

          lists.set(workspaceId, list);
          yield* Effect.addFinalizer(() =>
            Effect.sync(() => {
              if (lists.get(workspaceId) === list) {
                lists.delete(workspaceId);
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
      const wait = handing(waits[AUTOMATION_FOLLOW.RUNS], automationId);

      // Note that the runs stand as the live read answers them, its page standing as the window an older page is read below, until an older page is laid while Instant surfaces is on: then each newest page is joined on by id, the service's own page alone kept; and a window paged as the experiment turns off is let go, so its older runs go with the next answer.
      const draw = (runs: readonly AutomationRunSummary[]) => {
        const page = runsPage(runs);
        const pagedIn = paged.get(automationId);

        if (pagedIn === undefined || !dependencies.instant(pagedIn)) {
          paged.delete(automationId);
          windows.set(automationId, withNewestPage(undefined, page, NEWEST_RUNS));
          const out = runsOut.get(automationId);

          return out === undefined
            ? answers.answered(runs)
            : answers.answered(withRunsOut(runs, out), () => runs);
        }

        const joined = withNewestPage(windows.get(automationId), page, NEWEST_RUNS);
        windows.set(automationId, joined);
        answers.answered(
          withRunsOut(handedOnAcross(joined.rows.toReversed()), runsOut.get(automationId)),
          () => runs,
        );
      };

      return Effect.scoped(
        Effect.flatMap(
          Effect.andThen(
            Effect.addFinalizer(() =>
              Effect.sync(() => {
                windows.delete(automationId);
                paged.delete(automationId);
                paged.delete(automationId);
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
                refusedHere.add(automationId);
                windows.delete(automationId);

                for (const [workspaceId, held] of workspaceRunsHeld) {
                  if (held.rows()?.some((run) => run.automation.id === automationId) === true) {
                    workspaceWindows.delete(workspaceId);
                    held.refused();
                  }
                }

                answers.refused();
              },
              onTxWait: wait.onTxWait,
            }),
        ),
      );
    },
    [AUTOMATION_FOLLOW.WORKSPACE_RUNS]: (workspaceId, answers) => {
      const userId = dependencies.accountId();
      const wait = handing(waits[AUTOMATION_FOLLOW.WORKSPACE_RUNS], workspaceId);

      // Note that with Instant surfaces off in the workspace each answer stands whole, as its page is; on, each is joined by id onto the runs drawn, from those a launch before kept, so no run drawn moves or goes as newer runs push it off the service's page, and an older page laid under them stays.
      const draw = (runs: readonly AutomationWorkspaceRun[]) => {
        if (runs.some((run) => refusedHere.has(run.automation.id))) return answers.refused();

        if (!dependencies.instant(workspaceId)) {
          workspaceWindows.delete(workspaceId);

          return answers.answered(runs);
        }

        const drawn = answers.rows();

        const stood =
          workspaceWindows.get(workspaceId) ??
          (drawn === undefined ? undefined : workspaceRunsWindow(drawn));

        const live = new Set(runs.map((run) => run.id));
        const joined = withNewestPage(stood, workspaceRunsPage(runs), NEWEST_WORKSPACE_RUNS);

        // Note that runs a launch before kept, or read before the list said their automation is no longer read, are paged again below the live page.
        const unread = holdsUnread(joined, lists.get(workspaceId), live);
        const window = unread ? livePageWindow(joined, live) : joined;

        if (unread) workspaceResets.set(workspaceId, (workspaceResets.get(workspaceId) ?? 0) + 1);

        workspaceLive.set(workspaceId, live);
        workspaceWindows.set(workspaceId, window);
        answers.answered(handedOnAcross(window.rows.toReversed()));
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

                  workspaceWindows.delete(workspaceId);
                  workspaceLive.delete(workspaceId);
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
                workspaceWindows.delete(workspaceId);
                answers.refused();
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
    const { kernel, account } = dependencies;
    const gate = () => kernel.runMode.sendsNetwork && account.capabilitiesActive();

    const asked: Asked = (call) =>
      gate()
        ? Effect.provideService(call, HttpClient.HttpClient, http)
        : Effect.succeed(UNANSWERED);

    const waits: Waits = {
      [AUTOMATION_FOLLOW.WORKSPACE]: new Map(),
      [AUTOMATION_FOLLOW.RUNS]: new Map(),
      [AUTOMATION_FOLLOW.WORKSPACE_RUNS]: new Map(),
    };

    const lists: Held["lists"] = new Map();
    const refusedHere = new Set<string>();
    const windows: Held["windows"] = new Map();
    const paged: Held["paged"] = new Map();
    const runsOut: Held["runsOut"] = new Map();
    const workspaceWindows: Held["workspaceWindows"] = new Map();
    const workspaceResets: Held["workspaceResets"] = new Map();

    const follows = automationFollows(dependencies, asked, waits, lists, refusedHere, {
      windows,
      paged,
      runsOut,
      workspaceWindows,
      workspaceResets,
    });

    const follow = AUTOMATION_FOLLOWS.AUTOMATIONS_FOLLOW;

    const sliced = yield* Effect.all({
      [AUTOMATION_FOLLOW.WORKSPACE]: heldSlice<typeof LIVE_READ.AUTOMATIONS, string>({
        kept: ephemeral(NOT_KEPT.POOL),
        empty: NO_KEYS_HELD,
        path: (workspaceId) => [workspaceId],
        gate,
        follow: follows[AUTOMATION_FOLLOW.WORKSPACE],
        tell: liveTold(kernel.emit, follow, LIVE_READ.AUTOMATIONS),
      }),
      [AUTOMATION_FOLLOW.RUNS]: heldSlice<typeof LIVE_READ.AUTOMATION_RUNS, string>({
        empty: NO_KEYS_HELD,
        path: (automationId) => [automationId],
        gate,
        follow: follows[AUTOMATION_FOLLOW.RUNS],
        tell: liveTold(kernel.emit, follow, LIVE_READ.AUTOMATION_RUNS),
        kept: dependencies.held === undefined ? NOT_STORED : keptRuns(dependencies.held),
      }),
      [AUTOMATION_FOLLOW.WORKSPACE_RUNS]: heldSlice<
        typeof LIVE_READ.AUTOMATION_WORKSPACE_RUNS,
        string
      >({
        empty: NO_KEYS_HELD,
        path: (workspaceId) => [workspaceId],
        gate,
        follow: follows[AUTOMATION_FOLLOW.WORKSPACE_RUNS],
        tell: liveTold(kernel.emit, follow, LIVE_READ.AUTOMATION_WORKSPACE_RUNS),
        kept:
          dependencies.held === undefined
            ? NOT_STORED
            : keptWorkspaceRuns(dependencies.held, refusedHere, dependencies.instant),
      }),
    });

    const slices: Held["slices"] = sliced;

    return composed(dependencies, gate, asked, {
      slices,
      runRows: sliced[AUTOMATION_FOLLOW.RUNS],
      windows,
      paged,
      workspaceWindows,
      workspaceRunRows: sliced[AUTOMATION_FOLLOW.WORKSPACE_RUNS],
      workspaceResets,
      waits,
      lists,
      refusedHere,
      runsOut,
    });
  });
}

function composed(
  dependencies: AutomationsDependencies,
  gate: () => boolean,
  asked: Asked,
  {
    slices,
    runRows,
    windows,
    paged,
    workspaceWindows,
    workspaceRunRows,
    workspaceResets,
    waits,
    lists,
    refusedHere,
    runsOut,
  }: Held,
): AutomationsComposer {
  const { kernel, client } = dependencies;

  /**
   * The page of an automation's runs below those its window holds, laid
   * under them, with Instant surfaces on in its workspace as it is asked and
   * as it lands. Note that the window is the one its live read's last answer
   * left, or the runs drawn where it has not answered yet, so a page landing once a newer answer moved where the window is
   * read below lays nothing, rather than lay what it read over runs since
   * drawn; and that a read whose runs reached the history's start, or that
   * has not answered, or was let go or refused, reads or lays nothing.
   */
  const olderRuns = ({
    automationId,
    workspaceId,
  }: AutomationRunsOlderParams): Effect.Effect<AutomationRunsOlderView> =>
    Effect.gen(function* () {
      const drawn = runRows.rowsOf(automationId);

      // Note that runs a launch before kept stand as the window until the live read first answers.
      const held = !dependencies.instant(workspaceId)
        ? undefined
        : (windows.get(automationId) ??
          (drawn === undefined
            ? undefined
            : withNewestPage(undefined, runsPage(drawn), NEWEST_RUNS)));

      if (held?.before === undefined) return NO_OLDER_RUNS;
      const before = held.before;
      const answer = yield* asked(client.runs({ automationId, before }));

      if ("failure" in answer) return answer;
      const standing = windows.get(automationId) ?? held;

      // Note that a page landing as Instant surfaces turned off lays nothing but says older runs still stand, since the history's start was not what stopped it.
      if (!dependencies.instant(workspaceId)) return { more: true };
      const laid = withOlderPage(standing, before, runsPage(answer.runs));

      if (laid === undefined || runRows.rowsOf(automationId) === undefined) {
        return { more: standing.before !== undefined };
      }

      windows.set(automationId, laid);
      paged.set(automationId, workspaceId);
      runRows.lay(automationId, handedOnAcross(laid.rows.toReversed()));

      return { more: laid.before !== undefined };
    });

  /**
   * The page of a workspace's runs below those its window holds, laid under
   * them as the read's own page (`paged`), so the device keeps it with them,
   * with Instant surfaces on in the workspace as it is asked and as it
   * lands. Note that, as an automation's older runs are (`olderRuns`), the
   * window is the one its live read's last answer left, or the runs drawn
   * where it has not answered yet, so a page landing once a newer answer
   * moved where the window is read below lays nothing; and that a read
   * whose runs reached the start of the workspace's, or that has not
   * answered, or was let go or refused, reads or lays nothing.
   */
  const olderWorkspaceRuns = ({
    workspaceId,
  }: AutomationWorkspaceRunsOlderParams): Effect.Effect<AutomationWorkspaceRunsOlderView> =>
    Effect.gen(function* () {
      const drawn = workspaceRunRows.rowsOf(workspaceId);

      const held = !dependencies.instant(workspaceId)
        ? undefined
        : (workspaceWindows.get(workspaceId) ??
          (drawn === undefined ? undefined : workspaceRunsWindow(drawn)));

      if (held?.before === undefined) return NO_OLDER_RUNS;
      const before = held.before;
      const resets = workspaceResets.get(workspaceId);
      const answer = yield* asked(client.workspaceRuns({ workspaceId, before }));

      if ("failure" in answer) return answer;
      const standing = workspaceWindows.get(workspaceId) ?? held;

      // Note that a page landing as Instant surfaces turned off lays nothing but says older runs still stand, since the start of the runs was not what stopped it.
      if (!dependencies.instant(workspaceId)) return { more: true };
      const list = lists.get(workspaceId);

      // Note that a page out as the runs past the live page were let go, or carrying a run of an automation made personal while it was out, lays nothing, and says older runs still stand, so the next ask reads it again as the account reads it now.
      if (
        workspaceResets.get(workspaceId) !== resets ||
        (list?.served() === true && answer.runs.some((run) => !list.holds(run.automation.id)))
      ) {
        return { more: true };
      }

      const laid = withOlderPage(standing, before, workspaceRunsPage(answer.runs));

      const placed =
        laid !== undefined &&
        workspaceRunRows.paged(workspaceId, (rows) =>
          rows === undefined ? undefined : handedOnAcross(laidUnder(rows, answer.runs)),
        );

      if (laid === undefined || !placed) return { more: standing.before !== undefined };
      workspaceWindows.set(workspaceId, laid);

      return { more: laid.before !== undefined };
    });

  const listShowing = (automationId: string) => {
    for (const [workspaceId, list] of lists) {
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
      listed === undefined ? undefined : waits[AUTOMATION_FOLLOW.WORKSPACE].get(listed),
      ran ? waits[AUTOMATION_FOLLOW.RUNS].get(automationId) : undefined,
      ran && listed !== undefined ? waits[AUTOMATION_FOLLOW.WORKSPACE_RUNS].get(listed) : undefined,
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

  /**
   * A Run now as the automation's row draws it: its last run queued under
   * the press's key at once, then the run the service made until the list
   * carries it, and taken back where the service refused it. Note that a
   * row whose read carries a run fired since leaves it alone.
   */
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
    send: ({ automationId, idempotencyKey }) =>
      Effect.map(asked(client.runNow({ automationId, idempotencyKey })), (answer) => {
        if (!("run" in answer)) return { refused: answer };
        const { run } = answer;

        const standsAs: FieldChange<AutomationRow> = (row) =>
          row.runId === run.id || (row.runFiredAt ?? 0) > run.firedAt ? {} : ranFields(run);

        return { answer, txid: answer.txid, standsAs };
      }),
  };

  /** The runs drawn for `automationId` laid again with its presses standing atop them, those `dropping` names let go; nothing where its runs' read has not answered. */
  const relaidRuns = (automationId: string, dropping: ReadonlySet<string>) => {
    const drawn = runRows.rowsOf(automationId);

    if (drawn === undefined) return;
    const out = runsOut.get(automationId);
    const kept = drawn.filter((run) => !dropping.has(run.id));
    runRows.lay(automationId, withRunsOut(kept, out));
  };

  /** The press `key` standing on `automationId`'s runs as `run`, or let go where `run` is none, laid at once. */
  const standRun = (
    automationId: string,
    key: string,
    run: AppAutomationRun | undefined,
    dropping: ReadonlySet<string>,
  ) => {
    const out = runsOut.get(automationId) ?? new Map<string, AppAutomationRun>();

    if (run === undefined) out.delete(key);
    else out.set(key, run);

    if (out.size === 0) runsOut.delete(automationId);
    else runsOut.set(automationId, out);
    relaidRuns(automationId, dropping);
  };

  /**
   * Run now with Instant surfaces on in the automation's workspace: drawn at
   * once as a queued run on its row and atop its runs, under the press's key,
   * the run the service made standing in its place until the runs' read
   * carries it, and taken back on a refusal, which its caller says.
   */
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

  const workspaceOf = (automationId: string) =>
    dependencies.pool.row(AUTOMATION, automationId)?.organizationId ??
    listShowing(automationId)?.workspaceId;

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
    AUTOMATIONS_RUN: (run) =>
      Effect.gen(function* () {
        const workspaceId = workspaceOf(run.automationId);

        if (
          workspaceId !== undefined &&
          workspaceId !== null &&
          dependencies.instant(workspaceId)
        ) {
          return yield* instantRun(run);
        }

        const answer = yield* asked(client.runNow(run));

        if ("run" in answer) {
          yield* confirmed(answer.txid, waitsShowing(run.automationId, undefined, true));
        }

        return answer;
      }),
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
    AUTOMATIONS_WORKSPACE_RUNS_OLDER: olderWorkspaceRuns,
    AUTOMATIONS_FOLLOW: {
      hold: ({ kind, id }) => slices[kind].hold(id),
      retry: ({ kind, id }) => slices[kind].retry(id),
    },
  };

  const kinds = Object.values(AUTOMATION_FOLLOW);

  const reset = Effect.andThen(
    Effect.forEach(kinds, (kind) => slices[kind].end, { discard: true }),
    Effect.sync(() => {
      refusedHere.clear();
      windows.clear();
      paged.clear();
      runsOut.clear();
      workspaceWindows.clear();
      workspaceResets.clear();
    }),
  );

  const open = Effect.forEach(kinds, (kind) => slices[kind].open, { discard: true });

  return { methods: {}, acts, lifetime: Effect.void, open, reset };
}
