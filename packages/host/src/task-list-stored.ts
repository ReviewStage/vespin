/**
 * task-list-stored.ts -- the account's task list where its plans and agents are kept on disk: the follow's answers written to the kept kinds as they land, the tasks read outside the list held in memory beside them, a task that ages out deleted where it is kept, and no list drawn, since the screens read the kept rows themselves.
 *
 * Where the platform keeps the task list on disk (`taskListKinds`), its
 * screens read windows of the kept rows (`task-list-kept-rows.ts`), so the
 * host draws no list: no live query over every plan and agent, no summary
 * rebuilt, nothing published whole. The follow answers every row of its
 * kinds (`PoolRead.owns`): a whole answer replaces what is kept, an answer
 * past a sync id upserts what moved and deletes what it lets go, whether or
 * not this launch loaded it, and the cursor rides beside the rows as each
 * kind's mark. A task that only ages out of the live list is deleted where it
 * is kept through a filter run in SQLite (`storedAged`), at the launch's
 * first answer and then as the window's edge moves on an hour.
 *
 * A task read outside the list, "what waits" naming an old one, a link, the
 * service's search, a parent's finished sub-tasks, stands in memory alone,
 * on the plain kinds (`PLAN`, `AGENT`), so the kept kinds hold the live list
 * and nothing else, and each such read is one write of its rows, as large as
 * the task, whatever the account's size. Before a read is asked, the kept
 * kinds are asked whether they keep the task (`keeps`), one row read by its
 * key, so a task the list keeps is never read again.
 *
 * What an answer, a write, or a read outside the list moved is handed on as
 * rows (`TaskListRowsMoved`), for the readers that follow the list's moves
 * (its pull requests' parts, the client's notices), and the list is told
 * read once each answer lands, with the tasks a write stands over.
 */

import type { TaskListLiveRows } from "@repo/features/task-list-live";
import { TASK_SETTLED } from "@repo/features/task-wire";
import type { Confirmation, EntityPool, HeldRows, PoolRead } from "@repo/sync";
import { and, createLiveQueryCollection, eq, inArray, isNull, lt } from "@tanstack/db";
import { Deferred, Effect, FiberSet, Option, Schema, type Scope } from "effect";
import { KEPT_LIST } from "./kept-lists.js";
import { confirmWrite, syncIdOf } from "./live-follow.js";
import type { StoredTaskListDependencies, TaskListCollections } from "./task-list-collections.js";
import { AGENT, PLAN, type TaskListKinds } from "./task-list-kinds.js";
import type { AgentRow, PlanRow } from "./task-list-rows.js";

/**
 * How far the live list's window moves before the tasks kept on disk are
 * aged out again (`storedAged`): an hour, so a busy account's answers, many
 * a minute, ask SQLite nothing each, and a task stays kept at most an hour
 * past its last day in the window.
 */
const STORED_AGE_EVERY_MILLIS = 60 * 60 * 1000;

/** How many times a task the follow let go while a read of it outside the list was out is read again before it is left unread. */
const RECHECKS = 3;

/** No list drawn: what the list is told where the screens read the kept rows themselves. */
const NO_LIST = {
  list: { tasks: [] },
  taskAgents: [],
  taskPullRequests: [],
  agentPullRequests: [],
  taskAgentPins: [],
} as const;

/**
 * What the kept kinds keep beside the list's rows, as each read's cursor:
 * the sync id they were read at, and the workspaces the answer said hold any
 * task, where it said.
 */
const taskListKeptSchema = Schema.Struct({
  at: Schema.String,
  taskWorkspaces: Schema.optionalKey(Schema.Array(Schema.String)),
});

const decodeKept = Schema.decodeUnknownOption(taskListKeptSchema);

/** The rows `made` answers once loaded from where its collections keep them, the query let go after. */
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

    // Note that the writes standing are read again after the last wait, since one asked meanwhile draws over its plan until it lands.
    const standingNow = pool.standing(kinds.plan)?.pending;
    const aged = new Set(ids.filter((id) => !pinned.has(id) && standingNow?.has(id) !== true));

    return {
      plans: [...aged],
      agents: theirs.flatMap(({ id, taskId }) => (taskId !== null && aged.has(taskId) ? [id] : [])),
    };
  });
}

/** Whether the kept kinds keep the task, or the agent, `id` names, one row read by its key from where they are kept. */
function storedKeeps(pool: EntityPool, kinds: TaskListKinds, id: string): Effect.Effect<boolean> {
  return Effect.gen(function* () {
    const plans = yield* pool.collection(kinds.plan);
    const agents = yield* pool.collection(kinds.agent);

    const plan = yield* loadedOnce(() =>
      createLiveQueryCollection({
        query: (q) =>
          q
            .from({ plan: plans })
            .where(({ plan }) => eq(plan.id, id))
            .select(({ plan }) => ({ id: plan.id })),
        startSync: true,
        gcTime: 0,
      }),
    );

    if (plan.length > 0) return true;

    const agent = yield* loadedOnce(() =>
      createLiveQueryCollection({
        query: (q) =>
          q
            .from({ agent: agents })
            .where(({ agent }) => eq(agent.id, id))
            .select(({ agent }) => ({ id: agent.id })),
        startSync: true,
        gcTime: 0,
      }),
    );

    return agent.length > 0;
  });
}

/** The tasks of `taskIds` the kept kinds keep, read in one ask of where they are kept. */
function storedKeptOf(
  pool: EntityPool,
  kinds: TaskListKinds,
  taskIds: readonly string[],
): Effect.Effect<ReadonlySet<string>> {
  if (taskIds.length === 0) return Effect.succeed(new Set());

  return Effect.gen(function* () {
    const plans = yield* pool.collection(kinds.plan);

    const kept = yield* loadedOnce(() =>
      createLiveQueryCollection({
        query: (q) =>
          q
            .from({ plan: plans })
            .where(({ plan }) => inArray(plan.id, [...taskIds]))
            .select(({ plan }) => ({ id: plan.id })),
        startSync: true,
        gcTime: 0,
      }),
    );

    return new Set(kept.map(({ id }) => id));
  });
}

/** Where a read outside the list was asked: the follow's answers given by then, and how many such reads were asked before it. */
interface ColdMark {
  readonly answers: number;
  readonly asked: number;
}

/** The account's task list kept on disk, empty until its follow first answers. */
export function storedTaskList(
  dependencies: StoredTaskListDependencies,
): Effect.Effect<TaskListCollections, never, Scope.Scope> {
  return Effect.gen(function* () {
    const { pool, kinds } = dependencies;
    /** The plans and the agents the follow answered this launch, by id, which a read outside the list hands over to it. */
    const planKeys = new Set<string>();
    const agentKeys = new Set<string>();
    /** How many answers the follow gave, and the answer each id it let go was let go at. */
    let answers = 0;
    const letGoAt = new Map<string, number>();
    /** The window's edge the kept tasks were last aged out at (`storedAged`); none before the launch's first answer. */
    let agedThrough: number | undefined;
    /** How many reads outside the list were asked, and the newest read each cold row was drawn from. */
    let coldAsked = 0;
    const coldDrawnBy = new Map<string, number>();

    /** Lets the follow go of the rows `ids` names, at the answer given last, so a read outside the list asked before then reads each again. */
    const letGo = (ids: readonly string[]) => {
      for (const id of ids) {
        letGoAt.set(id, answers);
        planKeys.delete(id);
        agentKeys.delete(id);
      }
    };

    // Note that a write still standing once the scope closed tells nothing, since a sign-out closed it and its rows were the account's that left.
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

    /** Tells the list read, with the tasks a write stands over, as each answer, write, or read outside the list lands. */
    const told = () =>
      Effect.sync(() => {
        if (open) dependencies.draw({ ...NO_LIST, pendingTasks: plans.pending() });
      });

    /** The plan `id` names as the follow or a read outside the list holds it now, every write standing drawn over it. */
    const planOf = (id: string): PlanRow | undefined =>
      pool.row(kinds.plan, id) ?? coldPlans.row(id);

    /** The agent `id` names, as `planOf` reads a plan. */
    const agentOf = (id: string): AgentRow | undefined =>
      pool.row(kinds.agent, id) ?? coldAgents.row(id);

    /** Hands on the rows of `planIds` and `agentIds` as they stand now, and those gone, as one move of the list. */
    const movedOf = (
      planIds: readonly string[],
      agentIds: readonly string[],
      gone: readonly string[],
    ) =>
      Effect.sync(() => {
        if (!open || planIds.length + agentIds.length + gone.length === 0) return;

        dependencies.moved({
          plans: planIds.flatMap((id) => planOf(id) ?? []),
          agents: agentIds.flatMap((id) => agentOf(id) ?? []),
          gone,
        });
      });

    // Note that a write the member asks redraws nothing here, since no list is drawn: its rows are handed on as moved, and the list told the tasks it stands over.
    const plansRedraw: PoolRead<PlanRow>["redraw"] = (keys) =>
      Effect.andThen(movedOf(keys, [], []), told());

    const agentsRedraw: PoolRead<AgentRow>["redraw"] = (keys) => movedOf([], keys, []);

    const plans: HeldRows<PlanRow> = yield* pool.stand(kinds.plan, {
      redraw: plansRedraw,
      confirmation,
      adopts: () => true,
      kept: KEPT_LIST.TASK_LIST_PLANS,
      owns: true,
    });

    const agents: HeldRows<AgentRow> = yield* pool.stand(kinds.agent, {
      redraw: agentsRedraw,
      confirmation,
      kept: KEPT_LIST.TASK_LIST_AGENTS,
      owns: true,
    });

    const coldPlans: HeldRows<PlanRow> = yield* pool.stand(PLAN, {
      redraw: plansRedraw,
      confirmation,
    });

    const coldAgents: HeldRows<AgentRow> = yield* pool.stand(AGENT, {
      redraw: agentsRedraw,
      confirmation,
    });

    /** The tasks read outside the list and their agents, which the follow has not answered. */
    const coldPlanKeys = new Set<string>();
    const coldAgentKeys = new Set<string>();

    /**
     * Lets go of each cold row the follow now answered (`answered`), which is
     * the follow's alone from then on. Note that only the rows the answer
     * carried are asked of the cold ones, since a cold read never takes a
     * row the follow holds, so an answer costs its own rows however many
     * tasks were read outside the list.
     */
    const settleCold = (answered: TaskListLiveRows) =>
      Effect.suspend(() => {
        const plansLetGo = answered.tasks.flatMap(({ id }) => (coldPlanKeys.has(id) ? [id] : []));

        const agentsLetGo = answered.agents.flatMap(({ id }) =>
          coldAgentKeys.has(id) ? [id] : [],
        );

        for (const id of plansLetGo) coldPlanKeys.delete(id);

        for (const id of agentsLetGo) coldAgentKeys.delete(id);

        return Effect.asVoid(
          Effect.all([
            plansLetGo.length === 0 ? Effect.void : coldPlans.answer([], { gone: plansLetGo }),
            agentsLetGo.length === 0 ? Effect.void : coldAgents.answer([], { gone: agentsLetGo }),
          ]),
        );
      });

    const mark = (): ColdMark => {
      coldAsked += 1;

      return { answers, asked: coldAsked };
    };

    /** The reads again of tasks the follow let go while a read of them outside the list was out. */
    const rechecks = yield* FiberSet.make<void>();

    /** Reads the task `id` names again, marked before it is asked, and takes its answer as the `tries`th read again. */
    const recheck = (id: string, tries: number): Effect.Effect<void> =>
      Effect.gen(function* () {
        const at = mark();
        const rows = yield* dependencies.readAgain(id);

        if (rows !== undefined && open) yield* takenCold(rows, at, tries);
      });

    /**
     * Takes one read outside the list, asked at `at`, as cold rows in memory:
     * each the follow answered is the follow's alone; each it let go since
     * the read was asked is read again rather than taken from an answer read
     * before it went; each a read asked later already took stands as that
     * one took it; and a cold agent of a task taken here that its snapshot
     * leaves out is gone.
     */
    const takenCold = (rows: TaskListLiveRows, at: ColdMark, tries: number): Effect.Effect<void> =>
      Effect.gen(function* () {
        const letGoSince = (id: string) => (letGoAt.get(id) ?? 0) > at.answers;
        const takenLater = (id: string) => (coldDrawnBy.get(id) ?? 0) > at.asked;
        const standing = (id: string) => !letGoSince(id) && !takenLater(id);

        const letGo = new Set([
          ...rows.tasks
            .filter((row) => !planKeys.has(row.id) && letGoSince(row.id) && !takenLater(row.id))
            .map((row) => row.id),
          ...rows.agents
            .filter(
              (row) =>
                !agentKeys.has(row.id) &&
                !takenLater(row.id) &&
                (letGoSince(row.id) || (row.taskId !== null && letGoSince(row.taskId))),
            )
            .flatMap((row) => (row.taskId === null ? [] : [row.taskId])),
        ]);

        if (tries < RECHECKS) {
          for (const id of letGo) yield* FiberSet.run(rechecks, recheck(id, tries + 1));
        }

        const planRows = rows.tasks.filter((row) => !planKeys.has(row.id) && standing(row.id));

        const agentRows = rows.agents.filter(
          (row) =>
            !agentKeys.has(row.id) &&
            standing(row.id) &&
            row.taskId !== null &&
            standing(row.taskId),
        );

        if (planRows.length + agentRows.length === 0) return;
        const tasksTaken = new Set(planRows.map((row) => row.id));
        const inSnapshot = new Set(rows.agents.map((row) => row.id));

        const omitted = [...coldAgentKeys].filter(
          (id) => !inSnapshot.has(id) && tasksTaken.has(coldAgents.row(id)?.taskId ?? ""),
        );

        for (const id of [...tasksTaken, ...agentRows.map((row) => row.id), ...omitted]) {
          coldDrawnBy.set(id, at.asked);
        }

        for (const row of planRows) coldPlanKeys.add(row.id);

        for (const row of agentRows) coldAgentKeys.add(row.id);

        for (const id of omitted) coldAgentKeys.delete(id);

        // Note that each read hands the cold reads only its own rows and what it lets go, so a read costs its task whatever the account's size.
        const plansMoved = yield* coldPlans.answer(planRows, { gone: [] });
        const agentsMoved = yield* coldAgents.answer(agentRows, { gone: omitted });
        yield* movedOf(plansMoved, agentsMoved, omitted);
        yield* told();
      });

    const keptDrawn = yield* Deferred.make<void>();
    yield* Deferred.succeed(keptDrawn, undefined);

    return {
      answer: (answeredRows, standing, liveSince, kept) =>
        Effect.suspend(() => {
          const past = standing?.past !== undefined;
          const gone = past ? standing.gone : [];

          const still =
            past &&
            answeredRows.tasks.length + answeredRows.agents.length === 0 &&
            gone.length === 0;

          // Note that a task ages out where it is kept whether or not the answer moved anything, at the launch's first answer and then as the window's edge moves on.
          const keptAgedOut = Effect.suspend(() => {
            if (liveSince === undefined) return Effect.void;

            if (agedThrough !== undefined && liveSince - agedThrough < STORED_AGE_EVERY_MILLIS) {
              return Effect.void;
            }

            // Note that the edge is marked as the scan starts, so an answer landing meanwhile starts no second one, and taken back where it fails, so the next answer scans again.
            const before = agedThrough;
            agedThrough = liveSince;

            const scanned = Effect.gen(function* () {
              const aged = yield* storedAged(pool, kinds, liveSince);

              if (aged.agents.length > 0) yield* agents.answer([], { gone: aged.agents });

              if (aged.plans.length > 0) yield* plans.answer([], { gone: aged.plans });
              const agedIds = [...aged.plans, ...aged.agents];
              // Note that a task aged out is no longer the follow's, so a read outside the list asked before it went is read again, and one asked after takes it.
              letGo(agedIds);
              yield* movedOf([], [], agedIds);
            });

            return Effect.onError(scanned, () =>
              Effect.sync(() => {
                agedThrough = before;
              }),
            );
          });

          if (still) return Effect.as(keptAgedOut, false);
          answers += 1;

          // Note that a whole answer names every row there is, so each the follow held that it leaves out is let go, as one past a sync id lets go only what it names.
          const answeredIds = new Set([
            ...answeredRows.tasks.map(({ id }) => id),
            ...answeredRows.agents.map(({ id }) => id),
          ]);

          const left = past
            ? gone
            : [...planKeys, ...agentKeys].filter((id) => !answeredIds.has(id));

          letGo(left);

          for (const row of answeredRows.tasks) planKeys.add(row.id);

          for (const row of answeredRows.agents) agentKeys.add(row.id);

          const at = syncIdOf(standing);
          const sinceAt = { ...(at === undefined ? undefined : { at }), cursor: kept };

          return Effect.gen(function* () {
            // Note that a whole answer names every row there is, so it replaces what is kept; one past a sync id names only what moved, and what the service let go, which is deleted where kept whether or not this launch loaded it.
            const plansMoved = past
              ? yield* plans.answer(answeredRows.tasks, { gone: [...gone], ...sinceAt })
              : yield* plans.answer(answeredRows.tasks, sinceAt);

            const agentsMoved = past
              ? yield* agents.answer(answeredRows.agents, { gone: [...gone], ...sinceAt })
              : yield* agents.answer(answeredRows.agents, sinceAt);

            yield* settleCold(answeredRows);
            yield* keptAgedOut;
            yield* movedOf(plansMoved, agentsMoved, left);
            yield* told();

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
        planKeys.has(id) || agentKeys.has(id) || coldPlans.holds(id) || coldAgents.holds(id),
      keeps: (id) => storedKeeps(pool, kinds, id),
      keptOf: (taskIds) => storedKeptOf(pool, kinds, taskIds),
      mark,
      cold: (rows, at) => takenCold(rows, at, 0),
    };
  });
}
