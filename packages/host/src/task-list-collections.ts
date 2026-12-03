/**
 * task-list-collections.ts -- the account's task list, its plans and its agents each rows of the sync engine's pool: fed by the list's follow, built at the host's own instant, and changed by a write to one row the moment it is asked.
 *
 * A plan and an agent are kinds of the pool (`@repo/sync`), one row however
 * many reads hold it, and the list stands on the rows its follow answers for
 * the signed-in session. The list is built from them as the held read built
 * it (`@repo/features/task-list-live`). The one fact of it the clock alone
 * moves, an agent with no turn yet whose starting grace ends, is held as
 * data beside the rows rather than read off a clock, since a live query
 * reads none: a local-only collection of the agents past their grace
 * (`pastGrace`), keyed by agent id, never a field written onto a synced
 * row. The one clock left here writes it, armed for the nearest grace still
 * to end while such an agent stands, and draws the list again as it does.
 * The follow's answers past a sync id are drawn once a tick
 * (`drawnPerTick`), since every draw pushes the list to every window; a
 * write, a whole answer, the session's first answer, and an edge draw at
 * once.
 *
 * What the list derives row by row is a TanStack DB live query: its plans
 * and agents with their pins (`task-list-tasks.ts`), each agent's pull
 * request (`task-list-pull-requests.ts`), the agents started from each
 * (`task-list-continuations.ts`), and the agents whose status waits on a
 * grace (`waiting`). What a plan's agents derive together, their tally and
 * the plan's pull requests, is held by plan outside the queries
 * (`task-list-tallies.ts`). Each stands on the plans and agents as the list
 * draws them (`drawn-rows.ts`), which take only the keys the pool names as moved:
 * those an answer moved, took up, or let go, and those a write drew again.
 * So each drawing builds again only the plans and agents a moved row or an
 * ended grace reaches, and every other is the object drawn before, whatever
 * the account's size.
 *
 * An archived agent, most of an account's, is held apart from the live
 * queries (`task-list-archived.ts`), drawn once and the very object until
 * its row moves, and merged back into the agents and their pull requests the
 * list draws, so every reader takes them as before; the agents started from
 * another, the archived among them, stand in a drawn collection of their
 * own, which the continuations stand on. A plan none of whose agents stands
 * in the live queries, most of an account's in turn, is held apart from
 * them too (`task-list-tasks.ts`'s `apartPlans`), and drawn into them as an
 * agent of it comes to stand there, and out again as its last one leaves.
 *
 * A write to one row, a plan's or an agent's, is a write the pool draws over
 * it at once (`compose-tasks.ts` and `compose-agents.ts` declare them),
 * standing until the list carries its transaction, or taken back where the
 * service refused it; where the list hands no wait yet, the row as the
 * write's own answer leaves it is taken in the list's place. A task started
 * is a row made on the pool under the id the host minted for it
 * (`compose-tasks.ts`), which the list shows while it stands, so it stands in
 * the list from the press, before the service answers. The tasks a write
 * stands over are the list's pending ones.
 *
 * A task a window opens that the list does not hold is read once from the
 * service with its agents (`compose-tasks.ts`) and stands in the pool on
 * reads of its own, the cold ones (`cold`), drawn into the list beside the
 * rows its follow answers and kept for as long as the scope stands, so a
 * second open reads nothing. They are one row with the list's where both
 * hold it, so a write draws over a cold task as over any, and a cold task
 * the follow comes to answer, as one edited or reopened does, is the list's
 * again and no longer cold.
 *
 * Behind Instant surfaces in a task's workspace, the cold tasks read most
 * recently (`KEPT_COLD_TASKS`) are kept across a launch too, with their
 * agents, in kept lists of their own (`KEPT_LIST.COLD_PLANS`,
 * `KEPT_LIST.COLD_AGENTS`), so a pinned tab, a mention chip, or a task
 * opened by link draws its name at once on the next launch. What a launch
 * before stands in the pool, where Instant surfaces is on in its workspace
 * as the list stands, but is drawn only once a window holds it, as a
 * pinned tab, a chip, or an open page asks for a task the list draws not:
 * the ask draws it at once from what was kept (`restore`) and reads it
 * again, so only the tasks a window holds cost a read, and a kept task no
 * one draws costs nothing. It stands unverified until that read answers,
 * the list said not to hold it (`holds`); the answer replaces it, or, where
 * it reads no row, as of a task the reader can no longer reach, lets it go
 * (`coldGone`). The list's own row always
 * draws over a cold one, and a task the follow comes to answer is the
 * follow's alone, kept or not; the follow's answers and the cold reads'
 * commit one at a time (`answering`), each cold row checked against the
 * list's as it commits.
 *
 * The follow answers a task deleted and one that only left its set alike,
 * as gone, so a cold read that answers a task the follow let go while it
 * was out cannot say which it was. Such a task is read again
 * (`readAgain`), asked after the let-go, and that answer settles it: a task
 * deleted answers nothing, one that left lands. A task let go again while
 * that read is out is read again a few times at most (`RECHECKS`), then
 * left undrawn.
 */

import type { ListedAgent } from "@repo/features/agent-wire";
import {
  agentGraceEnd,
  type ContinuedBy,
  standsLive,
  TASK_LIST_READ,
  type TaskListLiveRows,
} from "@repo/features/task-list-live";
import {
  type ListedPullRequest,
  TASK_SETTLED,
  type TaskAgentPin,
  type TaskListAnswer,
  type TaskPullRequests,
} from "@repo/features/task-wire";
import {
  type Answered,
  type Confirmation,
  type EntityPool,
  type FieldChange,
  fieldKind,
  type HeldRows,
  KEPT_BY_SCOPE,
  type PoolRead,
  type RowKind,
  scopedCollection,
} from "@repo/sync";
import {
  and,
  createCollection,
  createLiveQueryCollection,
  inArray,
  isNull,
  localOnlyCollectionOptions,
  lt,
} from "@tanstack/db";
import { Deferred, Effect, FiberSet, Hash, Option, Schema, type Scope, Semaphore } from "effect";
import { drawnRows } from "./drawn-rows.js";
import { KEPT_LIST } from "./kept-lists.js";
import { keyedListLog } from "./list-moves.js";
import { drawnAtEdges, drawnPerTick } from "./live-collection.js";
import { confirmWrite, type SyncStanding, syncIdOf, type TxWait } from "./live-follow.js";
import { archivedAgents, heldApart, mergedByStart } from "./task-list-archived.js";
import { taskListContinuations } from "./task-list-continuations.js";
import { taskListPullRequests } from "./task-list-pull-requests.js";
import type { AgentRow, PastGrace, PlanRow } from "./task-list-rows.js";
import { planTallies } from "./task-list-tallies.js";
import { apartPlans, taskListTasks } from "./task-list-tasks.js";
import { timeOrdered } from "./time-ordered.js";

/**
 * How far the live list's window moves before the tasks kept on disk are
 * aged out again (`storedAged`): an hour, so a busy account's answers, many
 * a minute, ask SQLite nothing each, and a task stays kept at most an hour
 * past its last day in the window.
 */
const STORED_AGE_EVERY_MILLIS = 60 * 60 * 1000;

/** How many times a task the follow let go while a cold read of it was out is read again before it is left undrawn. */
const RECHECKS = 3;

/** How many cold tasks are kept across a launch, those read most recently first, each with its agents. */
const KEPT_COLD_TASKS = 200;

/** A plan as the pool holds it, by its id, in memory. */
export const PLAN = fieldKind((row: PlanRow) => row.id);

/** An agent as the pool holds it, by its id, in memory. */
export const AGENT = fieldKind((row: AgentRow) => row.id);

/**
 * How a platform keeps the task list's plans and agents in the pool: in
 * memory, kept beside them in the local database's rows store as the desktop
 * keeps them (`KEPT_LIST`), or on disk whole in the account's database of
 * collections, loaded on demand, as the iPhone's screens read them.
 */
export const TASK_LIST_KEEPING = {
  WHOLE: "whole",
  STORED: "stored",
} as const;

export type TaskListKeeping = (typeof TASK_LIST_KEEPING)[keyof typeof TASK_LIST_KEEPING];

/** The kinds the task list's plans and agents stand in, as a platform keeps them (`TASK_LIST_KEEPING`). */
export interface TaskListKinds {
  readonly plan: RowKind<PlanRow, FieldChange<PlanRow>>;
  readonly agent: RowKind<AgentRow, FieldChange<AgentRow>>;
  /** Whether the plans and agents are kept on disk whole where the account's database opened. */
  readonly stored: boolean;
}

/** The plans and agents held in memory, as the desktop and the web keep them. */
const WHOLE_KINDS: TaskListKinds = { plan: PLAN, agent: AGENT, stored: false };

/**
 * The generation of the kept plans and agents, hashed beside their shape
 * (`storedVersion`), moved where a list kept at the current shape still has
 * to be read again, as `local-database.ts`'s `KEPT_ROWS_GENERATION` is.
 */
const TASK_LIST_KEPT_GENERATION = 1;

/**
 * The version both stored kinds are kept at: a hash of the list's rows'
 * shape (`TASK_LIST_READ.rows`) and their generation, so a build that
 * carries a new field reads the plans and agents whole again, as the rows
 * store's schema hash does, and never reads past a sync id rows it kept
 * without the field. Note that the two share one version, since each keeps
 * the sync id the other is read past.
 */
function storedVersion(): number {
  const keptRows = JSON.stringify({
    generation: TASK_LIST_KEPT_GENERATION,
    rows: Schema.toJsonSchemaDocument(TASK_LIST_READ.rows),
  });

  return Hash.string(keptRows) >>> 0;
}

/**
 * The plans and agents as a platform keeps them: in memory, or, where it
 * keeps collections on disk (`TASK_LIST_KEEPING.STORED`), as stored twins of
 * `PLAN` and `AGENT` with the same key and drawing. The stored twins are
 * made once for the host's composition, since a kind is told apart by its
 * own object.
 */
export function taskListKinds(keeping: TaskListKeeping): TaskListKinds {
  if (keeping === TASK_LIST_KEEPING.WHOLE) return WHOLE_KINDS;
  const version = storedVersion();

  return {
    plan: { ...PLAN, stored: { name: "plan", version } },
    agent: { ...AGENT, stored: { name: "agent", version } },
    stored: true,
  };
}

/** The list as the rows make it, every agent on a plan beside it, and the plans a write stands over. */
export interface LiveTaskList {
  readonly list: TaskListAnswer;
  readonly taskAgents: readonly ListedAgent[];
  /** Whether `taskAgents` holds every agent the list stands on, false while the agents the local database kept still fill in behind their tasks. */
  readonly agentsListed: boolean;
  readonly taskPullRequests: readonly TaskPullRequests[];
  readonly agentPullRequests: readonly ListedPullRequest[];
  readonly taskAgentPins: readonly TaskAgentPin[];
  readonly pendingTasks: readonly string[];
}

export interface TaskListDependencies {
  /** The pool the list's rows stand in. */
  readonly pool: EntityPool;
  /** Draws the list as it now stands. */
  readonly draw: (read: LiveTaskList) => void;
  /** The followed list's wait for a write's transaction; none while the follow hands none. */
  readonly txWait: () => TxWait | undefined;
  /** The task or the agent `id` names read again from the service with the task's agents, as a cold read reads it; none where the service did not answer. */
  readonly readAgain: (id: string) => Effect.Effect<TaskListLiveRows | undefined>;
  /** The kinds the follow's plans and agents stand in (`taskListKinds`); in memory where none is named. Note that a task read outside the list stands in memory always. */
  readonly kinds?: TaskListKinds;
  /** Whether the rows the local database kept are drawn tasks and agents together, the list said drawn only once both are, as Instant surfaces draws them; tasks first, their agents filling behind, where none is named. */
  readonly keptTogether?: () => boolean;
  /** Whether Instant surfaces is on in `workspaceId`, so its cold tasks are kept across a launch; none keeps none. */
  readonly instantIn?: (workspaceId: string) => boolean;
}

/** The account's task list standing in the pool, for as long as its scope stands. */
export interface TaskListCollections {
  /**
   * Takes one answer of the list's follow, both its parts, whole or past a
   * sync id, and draws it, answering whether a row the list holds moved, or
   * it took one up or let one go. Where it names the `liveSince` the service
   * bound it at, each task that no longer stands live by it (`standsLive`)
   * is let go with its agents. One past a sync id that carries no row and
   * lets none go is neither taken nor drawn.
   */
  readonly answer: (
    rows: TaskListLiveRows,
    standing?: SyncStanding,
    liveSince?: number,
    kept?: TaskListKept,
  ) => Effect.Effect<boolean>;
  /**
   * Where the local database kept the list it held as it stood, which the
   * follow reads past, and the list is drawn from at once; none where it
   * held neither its plans nor its agents.
   */
  readonly stored: () => StoredTaskList | undefined;
  /** Ends once the tasks the local database kept are drawn, their agents still filling behind, which they are just after the list stands, or with them where they are drawn together (`keptTogether`); at once where it kept none. */
  readonly keptDrawn: Effect.Effect<void>;
  /** Whether the list draws the task or the agent `id` names, from its follow or as a cold one a read answered this launch, so a cold one only kept from a launch before is read again. */
  readonly holds: (id: string) => boolean;
  /** Marks a read outside the list as it is asked: where the follow's answers stand, and its own place among such reads. */
  readonly mark: () => ColdMark;
  /**
   * Takes one task read outside the list, its plan and its agents, as cold
   * rows drawn beside the list's, and draws it, the read asked at `mark`;
   * each the follow holds is the follow's alone, each it let go since
   * `mark` is read again rather than drawn from an answer read before it
   * went, and each a read asked later already drew stands as that one drew
   * it.
   */
  readonly cold: (rows: TaskListLiveRows, mark: ColdMark) => Effect.Effect<void>;
  /**
   * Lets go of the cold tasks `ids` names, with their agents, and of each
   * cold agent it names, as a page read again found them gone or a read
   * found none; each the follow holds is the follow's and stands, and none
   * is drawn back by a read asked before.
   */
  readonly coldGone: (ids: readonly string[]) => Effect.Effect<void>;
  /** Lets go of the cold tasks a launch before kept that no read has answered since, in each workspace Instant surfaces is no longer on in, as `instantIn` now says, and keeps no other cold task of it. */
  readonly instantMoved: Effect.Effect<void>;
  /**
   * Draws the cold task a launch before kept that `id` names, a task or an
   * agent of it, as a window first holds it, answering the task's id where
   * no read has answered it since, so it is read again by its own id, which
   * answers every agent of it; none for any other. Note that a kept task is
   * drawn only once held, since a window drawing one would ask nothing of it.
   */
  readonly restore: (id: string) => Effect.Effect<string | undefined>;
}

/**
 * What the local database keeps beside the list's rows, as each read's
 * cursor: the sync id they were read at, and the workspaces the answer said
 * hold any task, where it said.
 */
const taskListKeptSchema = Schema.Struct({
  at: Schema.String,
  taskWorkspaces: Schema.optionalKey(Schema.Array(Schema.String)),
});

type TaskListKept = typeof taskListKeptSchema.Type;

const decodeKept = Schema.decodeUnknownOption(taskListKeptSchema);

/** Where the list the local database held was kept at; none where the two reads were kept at different ids, as a quit between their writes leaves them. */
interface StoredTaskList {
  readonly kept: TaskListKept | undefined;
}

/** Where a read outside the list was asked: the follow's answers given by then, and how many such reads were asked before it. */
interface ColdMark {
  readonly answers: number;
  readonly asked: number;
}

/**
 * The most rows the list's live queries take in one stretch, so a first
 * answer of a large account never holds the process for the whole build.
 * Note that it is a hundred because a row costs the live queries about half a
 * millisecond on a phone's interpreter (an account of 5,400 agents took 2.4 s
 * on V8's interpreter alone), so a stretch stays near a tenth of a second
 * there, short enough for a frame or a tap to come between two.
 */
const DRAWN_CHUNK = 100;

/** Hands `keys` to `draw` a chunk at a time, yielding between chunks; at once where they fit one. */
function inChunks(
  keys: readonly string[],
  draw: (keys: readonly string[]) => void,
): Effect.Effect<void> {
  return Effect.gen(function* () {
    for (let at = 0; at < keys.length; at += DRAWN_CHUNK) {
      if (at > 0) yield* Effect.yieldNow;
      draw(keys.slice(at, at + DRAWN_CHUNK));
    }
  });
}

/**
 * The tasks of `candidates` that no longer stand live as of `liveSince`
 * (`standsLive`), each read as `planOf` shows it, a task pinned through one
 * of its agents (`pinnedThroughAgent`) standing by that pin.
 */
function agedOut(
  candidates: Iterable<string>,
  planOf: (id: string) => PlanRow | undefined,
  pinnedThroughAgent: (taskId: string) => boolean,
  liveSince: number,
): ReadonlySet<string> {
  const left = new Set<string>();

  for (const id of candidates) {
    const plan = planOf(id);

    if (plan !== undefined && !standsLive(plan, pinnedThroughAgent(id), liveSince)) left.add(id);
  }

  return left;
}

/**
 * The ids of the plans the kinds keep on disk that no longer stand live as
 * of `liveSince` (`standsLive`), and of every agent kept on them: the
 * settled plans, pinned by no one, last touched before it, but those one of
 * whose agents is pinned, and any a write stands over, which draws over it
 * until it lands. Note that each filter runs in SQLite, so only those plans
 * and their agents are read, never the list.
 */
function storedAged(
  pool: EntityPool,
  kinds: TaskListKinds,
  liveSince: number,
): Effect.Effect<{ readonly plans: readonly string[]; readonly agents: readonly string[] }> {
  return Effect.gen(function* () {
    const plans = yield* pool.collection(kinds.plan);
    const agents = yield* pool.collection(kinds.agent);
    const pending = pool.standing(kinds.plan)?.pending;

    const candidates = yield* loadedOnce(() =>
      createLiveQueryCollection({
        query: (q) =>
          q
            .from({ plan: plans })
            .where(({ plan }) =>
              and(
                inArray(plan.status, [...TASK_SETTLED]),
                isNull(plan.pinnedAt),
                lt(plan.updatedAt, liveSince),
              ),
            )
            .select(({ plan }) => ({ id: plan.id })),
        startSync: true,
        gcTime: 0,
      }),
    );

    const ids = candidates.map(({ id }) => id).filter((id) => pending?.has(id) !== true);

    if (ids.length === 0) return { plans: [], agents: [] };

    const theirs = yield* loadedOnce(() =>
      createLiveQueryCollection({
        query: (q) =>
          q
            .from({ agent: agents })
            .where(({ agent }) => inArray(agent.taskId, ids))
            .select(({ agent }) => ({
              id: agent.id,
              taskId: agent.taskId,
              pinnedAt: agent.pinnedAt,
            })),
        startSync: true,
        gcTime: 0,
      }),
    );

    const pinned = new Set(
      theirs.flatMap(({ taskId, pinnedAt }) => (pinnedAt === null ? [] : [taskId])),
    );

    const aged = new Set(ids.filter((id) => !pinned.has(id)));

    return {
      plans: [...aged],
      agents: theirs.flatMap(({ id, taskId }) => (taskId !== null && aged.has(taskId) ? [id] : [])),
    };
  });
}

/** The rows a live query `made` answers once loaded from where its collections keep them, the query let go after. */
function loadedOnce<Row extends object>(
  made: () => {
    readonly preload: () => Promise<void>;
    readonly toArray: readonly Row[];
    readonly cleanup: () => Promise<void>;
  },
): Effect.Effect<readonly Row[]> {
  return Effect.promise(async () => {
    const read = made();

    try {
      await read.preload();

      return read.toArray;
    } finally {
      await read.cleanup();
    }
  });
}

/** `live` and then `apart`, as one list. */
function concatenated<Value>(live: readonly Value[], apart: readonly Value[]): readonly Value[] {
  return apart.length === 0 ? live : [...live, ...apart];
}

/**
 * `merge`, answering the very list it answered last for as long as both
 * lists it is handed are the very ones it was handed then, and each list it
 * builds logged with what moved by `keyOf` (`keyedListLog`), so a reader of
 * two is told what moved between them as it is of a live query's.
 */
function merged<Value>(
  merge: (live: readonly Value[], apart: readonly Value[]) => readonly Value[],
  keyOf: (value: Value) => string,
): (live: readonly Value[], apart: readonly Value[]) => readonly Value[] {
  const logged = keyedListLog(keyOf);

  let last:
    | { live: readonly Value[]; apart: readonly Value[]; merged: readonly Value[] }
    | undefined;

  return (live, apart) => {
    if (last?.live !== live || last.apart !== apart) {
      last = { live, apart, merged: logged(merge(live, apart)) };
    }

    return last.merged;
  };
}

/** The account's task list, empty until its follow first answers. */
export function taskListCollections(
  dependencies: TaskListDependencies,
): Effect.Effect<TaskListCollections, never, Scope.Scope> {
  return Effect.gen(function* () {
    const { pool } = dependencies;
    /** The plans and the agents the list holds, by id, as its answers joined them, in the order they came. */
    let planKeys = new Set<string>();
    let agentKeys = new Set<string>();
    // Note that an answer past a sync id names only what moved, so the list keeps, as each row is drawn, what it needs to settle one without walking every row: the plans that could age out, by when each was last touched, and the agents of each plan.
    const mayAge = timeOrdered();
    const agentsOfTask = new Map<string, Set<string>>();
    const taskOfAgent = new Map<string, string>();
    /** How many answers the follow gave, and the answer each id it let go was let go at. */
    let answers = 0;
    const letGoAt = new Map<string, number>();
    /** The window's edge the kept tasks were last aged out at (`storedAged`); none before the launch's first answer. */
    let agedThrough: number | undefined;
    /** How many reads outside the list were asked, and the newest read each cold row was drawn from. */
    let coldAsked = 0;
    const coldDrawnBy = new Map<string, number>();
    // Note that a write still standing once the scope closed draws nothing, since a sign-out closed it and its rows were the account's that left.
    let open = true;
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        open = false;
      }),
    );

    const confirmation = (): Confirmation | undefined => {
      const wait = dependencies.txWait();

      return wait === undefined ? undefined : (txid) => confirmWrite(wait, txid);
    };

    // Note that only the list's own follow stands on these kinds, so the pool redraws them for a write the member made, or its answer taken in the list's place: at once, so a press never waits a tick.
    const redraw = () => Effect.suspend(() => ticks.drawn);

    // The plans and agents as the list draws them, for its live queries to stand on, written only for the keys that moved: the agents but the archived held apart (`task-list-archived.ts`), and apart from them every agent started from another, the archived among them, which the continuations stand on.
    const drawnPlans = yield* drawnRows<PlanRow>(PLAN.key);
    const apart = apartPlans();
    const drawnAgents = yield* drawnRows<AgentRow>(AGENT.key);
    const drawnStarted = yield* drawnRows<AgentRow>(AGENT.key);
    const continuations = yield* taskListContinuations(drawnStarted.collection);
    /** The agents started from each agent, by its id, as the continuations last changed. */
    const continuedBy = new Map<string, ContinuedBy>();
    const archived = archivedAgents((agentId) => continuedBy.get(agentId));
    // The agents that stand in the live queries, every agent but those held apart, by plan, with what each plan's derive together; a plan holding none is held apart from the queries.
    const tallies = planTallies((agentId) => pastGrace.get(agentId));

    const continuedMoves = continuations.subscribeChanges(
      (changes) => {
        const moved = new Set<string>();

        for (const change of changes) {
          const { agentId } = change.value;

          if (agentId === undefined) continue;
          moved.add(agentId);

          if (change.type === "delete") continuedBy.delete(agentId);
          else continuedBy.set(agentId, change.value.continuedBy);
        }

        archived.continued(moved);
      },
      { includeInitialState: false },
    );

    yield* Effect.addFinalizer(() => Effect.sync(() => continuedMoves.unsubscribe()));

    // Note that a plan the follow does not hold is drawn as its cold read left it, where one did.
    const plansDrawn = (keys: readonly string[]) => {
      for (const key of keys) {
        const row = plans.row(key);

        // Note that a plan stands live at every instant but its last touch only where it is settled and unpinned, so those alone may age out.
        if (row === undefined || standsLive(row, false, Number.POSITIVE_INFINITY)) {
          mayAge.delete(key);
        } else mayAge.set(key, row.updatedAt);
      }

      // Note that a plan stands in the live queries only while one of its agents does, and is held apart from them otherwise, since they would tally it from nothing.
      const rowOf = (key: string) => plans.row(key) ?? coldPlanDrawn(key);
      drawnPlans.drawn(keys, (key) => (tallies.holds(key) ? rowOf(key) : undefined));
      apart.drawn(keys, (key) => (tallies.holds(key) ? undefined : rowOf(key)));
    };

    const plansRedraw: PoolRead<PlanRow>["redraw"] = (keys) =>
      Effect.suspend(() => {
        plansDrawn(keys);

        return ticks.drawn;
      });

    const kinds = dependencies.kinds ?? WHOLE_KINDS;
    // Note that on disk the follow answers every row of its kinds, so its whole answer replaces what is kept and what it lets go is deleted, and no other read removes a kept row.
    const owns = kinds.stored ? ({ owns: true } as const) : undefined;

    // Note that every plan made is the list's, since it holds every task the account reaches.
    const plans: HeldRows<PlanRow> = yield* pool.stand(kinds.plan, {
      redraw: plansRedraw,
      confirmation,
      adopts: () => true,
      kept: KEPT_LIST.TASK_LIST_PLANS,
      ...owns,
    });

    // Note that an agent the follow does not hold is drawn as its cold read left it, where one did.
    const agentsDrawn = (keys: readonly string[]) => {
      const rows = new Map(keys.map((key) => [key, agents.row(key) ?? coldAgentDrawn(key)]));

      for (const key of keys) {
        const taskId = agents.row(key)?.taskId ?? undefined;
        const was = taskOfAgent.get(key);

        if (was === taskId) continue;

        if (was !== undefined) agentsOfTask.get(was)?.delete(key);

        if (was !== undefined && agentsOfTask.get(was)?.size === 0) agentsOfTask.delete(was);

        if (taskId === undefined) {
          taskOfAgent.delete(key);
          continue;
        }

        taskOfAgent.set(key, taskId);
        agentsOfTask.set(taskId, (agentsOfTask.get(taskId) ?? new Set()).add(key));
      }

      // Note that an agent moving into or out of its archive moves between the live queries and the agents held apart, which each draw it where it now stands.
      const liveOf = (key: string) => {
        const row = rows.get(key);

        return row === undefined || heldApart(row) ? undefined : row;
      };

      drawnAgents.drawn(keys, liveOf);
      drawnStarted.drawn(keys, (key) => {
        const row = rows.get(key);

        return row?.startedFrom == null ? undefined : row;
      });
      archived.drawn(keys, (key) => rows.get(key));
      // Note that a plan that came to hold its first agent standing in the queries, or let go of its last, moves into or out of them.
      const turned = tallies.drawn(keys, liveOf);

      if (turned.length > 0) plansDrawn(turned);
    };

    const agentsRedraw: PoolRead<AgentRow>["redraw"] = (keys) =>
      Effect.suspend(() => {
        agentsDrawn(keys);

        return ticks.drawn;
      });

    const agents: HeldRows<AgentRow> = yield* pool.stand(kinds.agent, {
      redraw: agentsRedraw,
      confirmation,
      kept: KEPT_LIST.TASK_LIST_AGENTS,
      ...owns,
    });

    /** The cold tasks the reads keep across a launch now (`keptNow`), by id. */
    let keptCold: ReadonlySet<string> = new Set();

    /** The tasks read outside the list and their agents, by id, which the list's follow does not hold, the most recently read first. Note that they stand in memory, never in a kind kept on disk, which holds the account's live list alone, and only the newest are kept beside it (`keptCold`). */
    // Note that the cold reads follow nothing, so they hand no wait: the list's follow never answers their rows, so its wait could only run out, and a write over one is taken into it once the service answers.
    const coldPlans: HeldRows<PlanRow> = yield* pool.stand(PLAN, {
      kept: { ...KEPT_LIST.COLD_PLANS, keeps: (row) => keptCold.has(row.id) },
      redraw: plansRedraw,
      confirmation: () => undefined,
    });

    const coldAgents: HeldRows<AgentRow> = yield* pool.stand(AGENT, {
      kept: {
        ...KEPT_LIST.COLD_AGENTS,
        keeps: (row) => row.taskId !== null && keptCold.has(row.taskId),
      },
      redraw: agentsRedraw,
      confirmation: () => undefined,
    });

    /**
     * Serializes what the list's follow and the cold reads commit to the
     * pool. Note that a kept answer waits on its store before it commits, so
     * a cold row checked against the list's before that wait could land
     * over a row the list took during it, as a reopened task's agent.
     */
    const answering = (yield* Semaphore.make(1)).withPermits(1);

    /** Whether Instant surfaces is on in the workspace of the cold task `id`, as `answered` names it, or its row where it does not. */
    const instantFor = (id: string, answered?: ReadonlyMap<string, PlanRow>): boolean => {
      const workspaceId = (answered?.get(id) ?? coldPlans.row(id))?.workspaceId;

      return workspaceId !== undefined && dependencies.instantIn?.(workspaceId) === true;
    };

    /** The cold tasks to keep across a launch: the newest read, in workspaces Instant surfaces is on in. */
    const keptNow = (answered?: ReadonlyMap<string, PlanRow>): ReadonlySet<string> => {
      const keep = new Set<string>();

      for (const id of coldPlanKeys) {
        if (keep.size === KEPT_COLD_TASKS) break;

        if (instantFor(id, answered)) keep.add(id);
      }

      return keep;
    };

    /** Takes the cold tasks as `coldPlanKeys` and `coldAgentKeys` now hold them, with `planRows` and `agentRows` answered, each the list holds left to the list; under `answering`, held by its caller. */
    const coldTaken = (
      planRows: readonly PlanRow[],
      agentRows: readonly AgentRow[],
    ): Effect.Effect<void> =>
      Effect.gen(function* () {
        keptCold = keptNow(new Map(planRows.map((row) => [row.id, row])));
        // Note that each row is checked against the list's as it commits, since the plans' commit may wait on its store, during which the list may take an agent.
        const plansLeft = planRows.filter((row) => !plans.holds(row.id));
        yield* coldPlans.answer(plansLeft, { held: coldPlanKeys });
        const agentsLeft = agentRows.filter((row) => !agents.holds(row.id));
        yield* coldAgents.answer(agentsLeft, { held: coldAgentKeys });
      });

    /** `coldTaken` under `answering`. */
    const coldAnswered = (planRows: readonly PlanRow[], agentRows: readonly AgentRow[]) =>
      answering(coldTaken(planRows, agentRows));

    let coldPlanKeys: readonly string[] = coldPlans.synced().map((row) => row.id);
    let coldAgentKeys: readonly string[] = coldAgents.synced().map((row) => row.id);

    // Note that a cold task a launch before kept stands only where Instant surfaces is on in its workspace as the list stands, the workspaces kept being drawn before it; each other is let go, on disk too.
    const restoredOff = new Set(coldPlanKeys.filter((id) => !instantFor(id)));

    if (restoredOff.size > 0) {
      coldPlanKeys = coldPlanKeys.filter((id) => !restoredOff.has(id));
      const standing = new Set(coldPlanKeys);

      coldAgentKeys = coldAgentKeys.filter((id) => standing.has(coldAgents.row(id)?.taskId ?? ""));

      yield* coldAnswered([], []);
    }

    /** The cold tasks a launch before kept that no read has answered since, and those of them no window has held yet, which the list draws not (`restore`). */
    const unverified = new Set(coldPlanKeys);
    const undrawn = new Set(coldPlanKeys);

    /** The task's own row or the cold row where one is drawn, by task id; none for a kept cold task no window holds yet. */
    const coldPlanDrawn = (key: string) => (undrawn.has(key) ? undefined : coldPlans.row(key));

    const coldAgentDrawn = (key: string) => {
      const row = coldAgents.row(key);

      return row?.taskId != null && undrawn.has(row.taskId) ? undefined : row;
    };

    /** Lets `ids` be drawn no more as kept and unread, as a read answered them, the follow took them, or they were let go. */
    const verified = (ids: Iterable<string>): void => {
      for (const id of ids) {
        unverified.delete(id);
        undrawn.delete(id);
      }
    };

    /** The cold keys the list's follow holds no more of, standing on the cold reads alone. */
    const settleCold = Effect.suspend(() => {
      const planKeys = coldPlanKeys.filter((id) => !plans.holds(id));
      const agentKeys = coldAgentKeys.filter((id) => !agents.holds(id));

      if (planKeys.length === coldPlanKeys.length && agentKeys.length === coldAgentKeys.length) {
        return Effect.void;
      }

      // Note that a task the follow now answers is the follow's alone, so its kept cold copy is never drawn over its row again.
      verified(coldPlanKeys.filter((id) => plans.holds(id)));
      coldPlanKeys = planKeys;
      coldAgentKeys = agentKeys;

      return coldTaken([], []);
    });

    const pastGrace = yield* scopedCollection(() =>
      createCollection(
        localOnlyCollectionOptions<PastGrace, string>({ getKey: (row) => row.agentId }),
      ),
    );

    // Note that a grace marked or let go moves its plan's tally, under the plan it stood under and the one it stands under now.
    const gracedMoves = pastGrace.subscribeChanges(
      (changes) => {
        tallies.graced(
          changes.flatMap((change) =>
            change.previousValue === undefined
              ? [change.value]
              : [change.value, change.previousValue],
          ),
        );
      },
      { includeInitialState: false },
    );

    yield* Effect.addFinalizer(() => Effect.sync(() => gracedMoves.unsubscribe()));

    // The agents whose status waits on a grace, and when each grace ends, derived again only as an agent's row moves.
    const waiting = yield* scopedCollection(() =>
      createLiveQueryCollection({
        query: (q) =>
          q
            .from({ agent: drawnAgents.collection })
            .fn.where(({ agent }) => agentGraceEnd(agent) !== undefined)
            .fn.select(({ agent }) => ({
              agentId: agent.id,
              taskId: agent.taskId,
              end: agentGraceEnd(agent),
            })),
        gcTime: KEPT_BY_SCOPE,
        startSync: true,
      }),
    );

    const pullRequests = yield* taskListPullRequests(drawnAgents.collection);

    const tasks = yield* taskListTasks({
      plans: drawnPlans.collection,
      apart,
      agents: drawnAgents.collection,
      pastGrace,
      continuations,
      archived: { activityOf: archived.activityOf, moved: archived.activityMoved },
      tallies: { tallyOf: tallies.tallyOf, moved: tallies.moved },
    });

    /**
     * Marks past its grace every agent whose grace ended by `at`, lets go of
     * those the list no longer holds waiting on one, and answers the nearest
     * grace still to end; none where no agent waits on one.
     */
    const gracesAt = (at: number): number | undefined => {
      const waits = new Set<string>();
      const ended: PastGrace[] = [];
      let next: number | undefined;

      for (const { agentId, taskId, end } of waiting.values()) {
        if (end === undefined) continue;
        waits.add(agentId);

        if (at < end) next = next === undefined ? end : Math.min(next, end);
        else if (pastGrace.get(agentId)?.taskId !== taskId) ended.push({ agentId, taskId });
      }

      // Note that an agent moved to another plan is marked again under it, so it is let go first.
      const gone = [...pastGrace.keys()].filter(
        (id) => !waits.has(id) || ended.some((each) => each.agentId === id),
      );

      if (gone.length > 0) pastGrace.delete(gone);

      if (ended.length > 0) pastGrace.insert(ended);

      return next;
    };

    /** The list as last drawn, one object for as long as its plans are. */
    let list: TaskListAnswer | undefined;
    /** Whether the agents the list stands on are drawn, false only while the kept agents fill in behind their tasks. */
    let agentsListed = true;
    /** The agents and their pull requests as last drawn, each one list for as long as both lists it merges are. */
    const taskAgents = merged(mergedByStart<ListedAgent>, (agent) => agent.id);
    const agentPullRequests = merged(concatenated<ListedPullRequest>, (listed) => listed.agentId);

    /** Draws the list as it stands now, what every standing write drew among it, the graces ended by `at` written first, and arms the next grace's end. */
    const drawn: Effect.Effect<void> = yield* drawnAtEdges((at) => {
      if (!open) return undefined;
      const edge = gracesAt(at);
      const listed = tasks.plans();

      if (list?.tasks !== listed) list = { tasks: listed };

      dependencies.draw({
        list,
        taskAgents: taskAgents(tasks.taskAgents(), archived.taskAgents()),
        agentsListed,
        taskAgentPins: tasks.taskAgentPins(),
        taskPullRequests: tallies.taskPullRequests(),
        agentPullRequests: agentPullRequests(
          pullRequests.agentPullRequests(),
          archived.agentPullRequests(),
        ),
        pendingTasks: plans.pending(),
      });

      return edge;
    });

    const ticks = yield* drawnPerTick(drawn);

    // Note that the rows the local database held are the list's own as it stands, so its follow's next answer settles them as any it held.
    const shownAtStand = plans.rows().length + agents.rows().length > 0;
    const keptDrawn = yield* Deferred.make<void>();
    // Note that a list let go before its kept rows are drawn says them drawn, so nothing waiting on it waits for good.
    yield* Effect.addFinalizer(() => Deferred.succeed(keptDrawn, undefined));

    if (!(plans.loaded || agents.loaded || shownAtStand))
      yield* Deferred.succeed(keptDrawn, undefined);
    else {
      planKeys = new Set(plans.synced().map((row) => row.id));
      agentKeys = new Set(agents.synced().map((row) => row.id));

      const planIds = () => plans.rows().map((row) => row.id);
      const agentIds = () => agents.rows().map((row) => row.id);

      // Note that they are drawn after the list stands, a chunk at a time, rather than before, because drawing an account of thousands through the live queries held the host's start for seconds on a phone, and the first document waited on it. Each row is read as it stands when its chunk is drawn, so an answer landing between chunks is never drawn over.
      const together = Effect.gen(function* () {
        // Note that the list is drawn once, after the last chunk of both, so a window never shows a task whose agents are still to come; each chunk still yields as before, so the thread is held no longer at a stretch.
        yield* inChunks(planIds(), plansDrawn);
        yield* inChunks(agentIds(), agentsDrawn);
        agentsListed = true;
        yield* ticks.drawn;
        yield* Deferred.succeed(keptDrawn, undefined);
      });

      // Note that the kept agents are said undrawn until their last chunk is, so no drawing between, an answer's among them, says the list holds agents it has yet to draw.
      agentsListed = false;

      yield* Effect.forkScoped(
        dependencies.keptTogether?.() === true
          ? together
          : Effect.gen(function* () {
              yield* inChunks(planIds(), plansDrawn);
              // Note that the tasks are drawn and said before their agents, because a task's row and the Inbox's threads under it need the task alone, and an account's agents are most of the work: their marks fill in behind.
              yield* ticks.drawn;
              yield* Deferred.succeed(keptDrawn, undefined);
              yield* inChunks(agentIds(), agentsDrawn);
              agentsListed = true;
              yield* ticks.drawn;
            }),
      );
    }

    const mark = (): ColdMark => {
      coldAsked += 1;

      return { answers, asked: coldAsked };
    };

    /** The reads again of tasks the follow let go while a cold read of them was out, each drawn by its own mark as any cold read is. */
    const rechecks = yield* FiberSet.make<void>();

    /** Reads the task `id` names again, marked before it is asked, and draws its answer as the `tries`th read again. */
    const recheck = (id: string, tries: number): Effect.Effect<void> =>
      Effect.gen(function* () {
        const at = mark();
        const rows = yield* dependencies.readAgain(id);

        if (rows !== undefined && open) yield* drawnCold(rows, at, tries);
      });

    /** Draws one cold read's answer, asked at `at`, which is the `tries`th read again of its tasks; none for a first read. */
    const drawnCold = (rows: TaskListLiveRows, at: ColdMark, tries: number): Effect.Effect<void> =>
      Effect.gen(function* () {
        const letGoSince = (id: string) => (letGoAt.get(id) ?? 0) > at.answers;
        // Note that two reads outside the list may answer one row, a task's and one of its agents', so a row a later-asked read drew is not drawn back as an earlier one read it.
        const drawnLater = (id: string) => (coldDrawnBy.get(id) ?? 0) > at.asked;

        const standing = (row: { readonly id: string }) =>
          !letGoSince(row.id) && !drawnLater(row.id);

        // Note that the follow answers a task deleted and one that only left its set alike, as gone, so one it let go while this read was out is neither drawn nor dropped but read again, asked after the let-go, whose answer settles which it was.
        const letGo = new Set([
          ...rows.tasks
            .filter((row) => !plans.holds(row.id) && letGoSince(row.id) && !drawnLater(row.id))
            .map((row) => row.id),
          ...rows.agents
            .filter(
              (row) =>
                !agents.holds(row.id) &&
                !drawnLater(row.id) &&
                (letGoSince(row.id) || (row.taskId !== null && letGoSince(row.taskId))),
            )
            .flatMap((row) => (row.taskId === null ? [] : [row.taskId])),
        ]);

        if (tries < RECHECKS) {
          for (const id of letGo) yield* FiberSet.run(rechecks, recheck(id, tries + 1));
        }

        const planRows = rows.tasks.filter((row) => !plans.holds(row.id) && standing(row));

        // Note that an agent stands only where its task's snapshot does, so an earlier read draws back no agent a later one of its task left out.
        const agentRows = rows.agents.filter(
          (row) =>
            !agents.holds(row.id) &&
            standing(row) &&
            row.taskId !== null &&
            standing({ id: row.taskId }),
        );

        if (planRows.length + agentRows.length === 0) return;

        // Note that a task's snapshot answers every agent of it, so a cold agent of a task drawn here that it leaves out is gone, and marked so an earlier read draws it not back.
        const tasksDrawn = new Set(planRows.map((row) => row.id));
        const answered = new Set(agentRows.map((row) => row.id));
        const inSnapshot = new Set(rows.agents.map((row) => row.id));

        const omitted = coldAgentKeys.filter(
          (id) => !inSnapshot.has(id) && tasksDrawn.has(coldAgents.row(id)?.taskId ?? ""),
        );

        for (const id of [...tasksDrawn, ...answered, ...omitted]) {
          coldDrawnBy.set(id, at.asked);
        }

        const gone = new Set(omitted);

        verified(tasksDrawn);
        // Note that the tasks read now stand first, so the newest read are those kept (`KEPT_COLD_TASKS`).
        coldPlanKeys = [...new Set([...tasksDrawn, ...coldPlanKeys])];
        coldAgentKeys = [...new Set([...answered, ...coldAgentKeys])].filter((id) => !gone.has(id));
        yield* coldAnswered(planRows, agentRows);
        plansDrawn([...tasksDrawn]);
        agentsDrawn([...answered, ...omitted]);
        yield* redraw();
      });

    const coldGone = (ids: readonly string[]): Effect.Effect<void> =>
      Effect.suspend(() => {
        const named = new Set(ids);
        const gone = new Set(ids.filter((id) => !plans.holds(id) && coldPlans.holds(id)));

        const agentsGone = coldAgentKeys.filter(
          (id) =>
            gone.has(coldAgents.row(id)?.taskId ?? "") || (named.has(id) && !agents.holds(id)),
        );

        if (gone.size + agentsGone.length === 0) return Effect.void;
        const at = mark();

        for (const id of [...gone, ...agentsGone]) coldDrawnBy.set(id, at.asked);

        verified(gone);
        const agentsLeft = new Set(agentsGone);
        coldPlanKeys = coldPlanKeys.filter((id) => !gone.has(id));
        coldAgentKeys = coldAgentKeys.filter((id) => !agentsLeft.has(id));

        return Effect.gen(function* () {
          yield* coldAnswered([], []);
          plansDrawn([...gone]);
          agentsDrawn(agentsGone);
          yield* redraw();
        });
      });

    return {
      answer: (answeredRows, standing, liveSince, kept) =>
        Effect.suspend(() => {
          // Note that one past a sync id joins what it names onto the rows held, less those it lets go, and a whole one holds its rows alone.
          const past = standing?.past !== undefined;
          const gone = new Set(past ? standing.gone : []);
          const answeredPlans = new Map(answeredRows.tasks.map((row) => [row.id, row]));
          const answeredAgents = new Map(answeredRows.agents.map((row) => [row.id, row]));
          const planOf = (id: string) => answeredPlans.get(id) ?? plans.row(id);
          const agentOf = (id: string) => answeredAgents.get(id) ?? agents.row(id);

          const holdsAgent = (id: string) =>
            !gone.has(id) && (answeredAgents.has(id) || (past && agentKeys.has(id)));

          const holdsPlan = (id: string) =>
            !gone.has(id) && (answeredPlans.has(id) || (past && planKeys.has(id)));

          const answeredOfTask = new Map<string, string[]>();

          for (const { id, taskId } of answeredRows.agents) {
            if (taskId === null) continue;
            const ofTask = answeredOfTask.get(taskId) ?? [];
            ofTask.push(id);
            answeredOfTask.set(taskId, ofTask);
          }

          /** The agents of `taskId` the list holds once the answer is taken. */
          const agentsOf = (taskId: string): readonly string[] => [
            ...new Set(
              [
                ...(past ? (agentsOfTask.get(taskId) ?? []) : []),
                ...(answeredOfTask.get(taskId) ?? []),
              ].filter((id) => holdsAgent(id) && agentOf(id)?.taskId === taskId),
            ),
          ];

          const pinnedThroughAgent = (taskId: string) =>
            agentsOf(taskId).some((id) => (agentOf(id)?.pinnedAt ?? null) !== null);

          // Note that a task only ages out of the set, which logs nothing, so the list lets it go itself, at the instant the service bound, and its agents with it.
          const left =
            liveSince === undefined
              ? new Set<string>()
              : agedOut(
                  [...(past ? mayAge.before(liveSince) : []), ...answeredPlans.keys()].filter(
                    holdsPlan,
                  ),
                  planOf,
                  pinnedThroughAgent,
                  liveSince,
                );

          const leftAgents = new Set([...left].flatMap(agentsOf));
          const ofStanding = (row: AgentRow) => row.taskId === null || !left.has(row.taskId);

          const rows = {
            plans: answeredRows.tasks.filter((row) => !left.has(row.id)),
            agents: answeredRows.agents.filter(ofStanding),
          };

          // Note that a whole answer lets go every row held but those it answers and keeps.
          const plansGone = past
            ? [...gone, ...left].filter((id) => planKeys.has(id))
            : [...planKeys].filter((id) => !answeredPlans.has(id) || left.has(id));

          const agentsGone = past
            ? [...gone, ...leftAgents].filter((id) => agentKeys.has(id))
            : [...agentKeys].filter((id) => !answeredAgents.has(id) || leftAgents.has(id));

          // Note that on disk a row the service let go may stand there alone, never loaded this launch, so every key the answer lets go is the kept kinds' to delete, whether or not the list holds it in memory.
          const letGoKeys = plans.onDisk ? [...gone, ...left] : [...plansGone, ...agentsGone];

          // Note that an answer past a sync id carrying no row and letting none go moves nothing, as most of a busy service's do, so neither the pool nor the list is walked: the edge armed stands, and a write settles on the follow's wait.
          const still =
            past && rows.plans.length + rows.agents.length === 0 && letGoKeys.length === 0;

          // Note that on disk a task ages out where it is kept whether or not the answer moved anything, at the launch's first answer and then as the window's edge moves on.
          const keptAgedOut = Effect.suspend(() => {
            if (!plans.onDisk || liveSince === undefined) return Effect.void;

            if (agedThrough !== undefined && liveSince - agedThrough < STORED_AGE_EVERY_MILLIS) {
              return Effect.void;
            }

            agedThrough = liveSince;

            return Effect.gen(function* () {
              const aged = yield* storedAged(pool, kinds, liveSince);

              if (aged.agents.length > 0) yield* agents.answer([], { gone: aged.agents });

              if (aged.plans.length > 0) yield* plans.answer([], { gone: aged.plans });
            });
          });

          if (still) return Effect.as(answering(keptAgedOut), false);
          answers += 1;
          // Note that the session's first answer is drawn at once, read past a sync id or not, since it is what makes the list the service's word (`listAnswered`), which no window may be told before the rows that make it so.
          const first = answers === 1;

          for (const id of letGoKeys) letGoAt.set(id, answers);

          if (!past) {
            planKeys = new Set();
            agentKeys = new Set();
          }

          for (const id of plansGone) planKeys.delete(id);

          for (const id of agentsGone) agentKeys.delete(id);

          for (const row of rows.plans) if (!gone.has(row.id)) planKeys.add(row.id);

          for (const row of rows.agents) if (!gone.has(row.id)) agentKeys.add(row.id);

          const at = syncIdOf(standing);
          const sinceAt = { ...(at === undefined ? undefined : { at }), cursor: kept };

          // Note that one past a sync id hands the pool only what moved and what it let go, the list's own and any a write's answer laid among its rows, so its work is as large as the change.
          const answered = (held: ReadonlySet<string>, letGo: Iterable<string>): Answered =>
            past ? { gone: [...new Set(letGo)], ...sinceAt } : { held: [...held], ...sinceAt };

          const plansAnswered = answered(planKeys, [...gone, ...left]);
          const agentsAnswered = answered(agentKeys, [...gone, ...leftAgents]);

          return Effect.gen(function* () {
            const [plansMoved, agentsMoved] = yield* answering(
              Effect.gen(function* () {
                const plansTaken = yield* plans.answer(rows.plans, plansAnswered);
                const agentsTaken = yield* agents.answer(rows.agents, agentsAnswered);

                // Note that a kept task that only aged out is let go where it is kept, whether or not this launch loaded it, since the follow holds in memory only what it answered.
                yield* keptAgedOut;

                // Note that a cold task the follow now answers is the follow's alone, so one it later lets go is gone from the list too.
                yield* settleCold;

                return [plansTaken, agentsTaken] as const;
              }),
            );

            yield* inChunks(plansMoved, plansDrawn);
            yield* inChunks(agentsMoved, agentsDrawn);
            // Note that a whole answer, the list's first or one read again, draws at once, and one past a sync id rides the tick, since a busy account's agents answer many a second.
            yield* past && !first ? ticks.soon : ticks.drawn;

            return plansMoved.length + agentsMoved.length > 0;
          });
        }),
      keptDrawn: Deferred.await(keptDrawn),
      stored: () => {
        if (!plans.loaded && !agents.loaded) return undefined;
        const plansAt = Option.getOrUndefined(decodeKept(plans.stored));
        const agentsAt = Option.getOrUndefined(decodeKept(agents.stored));

        return { kept: plansAt !== undefined && plansAt.at === agentsAt?.at ? plansAt : undefined };
      },
      holds: (id) =>
        plans.holds(id) ||
        agents.holds(id) ||
        (coldPlans.holds(id) && !unverified.has(id)) ||
        (coldAgents.holds(id) && !unverified.has(coldAgents.row(id)?.taskId ?? "")),
      mark,
      cold: (rows, at) => drawnCold(rows, at, 0),
      coldGone,
      // Note that what is kept is taken again too, so a task read this launch in a workspace now off leaves the disk, though it stays drawn as it would without the experiment.
      instantMoved: Effect.suspend(() => {
        const off = [...unverified].filter((id) => !instantFor(id));
        const kept = keptNow();
        const moved = kept.size !== keptCold.size || [...kept].some((id) => !keptCold.has(id));

        return Effect.andThen(
          coldGone(off),
          off.length === 0 && moved ? coldAnswered([], []) : Effect.void,
        );
      }),
      restore: (id) =>
        Effect.suspend(() => {
          const taskId = coldPlans.holds(id) ? id : (coldAgents.row(id)?.taskId ?? undefined);

          if (taskId === undefined || !unverified.has(taskId) || plans.holds(taskId)) {
            return Effect.undefined;
          }

          if (!undrawn.has(taskId)) return Effect.succeed(taskId);
          undrawn.delete(taskId);
          plansDrawn([taskId]);
          agentsDrawn(coldAgentKeys.filter((key) => coldAgents.row(key)?.taskId === taskId));

          return Effect.as(redraw(), taskId);
        }),
    };
  });
}
