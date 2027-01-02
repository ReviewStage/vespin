import type { ListedAgent } from "@repo/features/agent-wire";
import {
  agentGraceEnd,
  type ContinuedBy,
  standsLive,
  type TaskListLiveRows,
} from "@repo/features/task-list-live";
import type {
  ListedPullRequest,
  TaskAgentPin,
  TaskListAnswer,
  TaskPullRequests,
} from "@repo/features/task-wire";
import {
  type Answered,
  type EntityPool,
  type FieldChange,
  fieldKind,
  type HeldRows,
  KEPT_BY_SCOPE,
  type PoolRead,
  type RowKind,
  readByField,
  scopedCollection,
} from "@repo/sync";
import {
  createCollection,
  createLiveQueryCollection,
  localOnlyCollectionOptions,
} from "@tanstack/db";
import { Clock, Deferred, Effect, FiberSet, Option, Schema, type Scope, Semaphore } from "effect";
import { DEVICE_STORED } from "./device-stored.js";
import { drawnRows } from "./drawn-rows.js";
import { KEPT_LIST } from "./kept-lists.js";
import { keyedListLog } from "./list-moves.js";
import { drawnAtEdges, drawnPerTick } from "./live-collection.js";
import { confirmationOf, type SyncStanding, syncIdOf, type TxWait } from "./live-follow.js";
import { archivedAgents, heldApart, mergedByStart } from "./task-list-archived.js";
import { taskListContinuations } from "./task-list-continuations.js";
import { firstPlans, leadingAgent, newestAgents, newestPlans } from "./task-list-first.js";
import { taskListPullRequests } from "./task-list-pull-requests.js";
import type { AgentRow, PastGrace, PlanRow } from "./task-list-rows.js";
import { planTallies } from "./task-list-tallies.js";
import { apartPlans, taskListTasks } from "./task-list-tasks.js";
import { timeOrdered } from "./time-ordered.js";

const RECHECKS = 3;

const KEPT_COLD_TASKS = 200;

export const PLAN: RowKind<PlanRow, FieldChange<PlanRow>> = {
  ...fieldKind((row: PlanRow) => row.id),
  stored: DEVICE_STORED.PLAN,
  byKeys: readByField<PlanRow>("id"),
  keptOffDisk: true,
  indexed: [{ field: (row) => row.id }, { field: (row) => row.updatedAt }],
  first: newestPlans,
};

export const AGENT: RowKind<AgentRow, FieldChange<AgentRow>> = {
  ...fieldKind((row: AgentRow) => row.id),
  stored: DEVICE_STORED.AGENT,
  byKeys: readByField<AgentRow>("id"),
  keptOffDisk: true,
  indexed: [
    { field: (row) => row.id },
    { field: (row) => row.taskId },
    { field: (row) => row.createdAt },
  ],
  first: newestAgents,
};

export interface LiveTaskList {
  readonly list: TaskListAnswer;
  readonly taskAgents: readonly ListedAgent[];
  readonly agentsListed: boolean;
  readonly taskPullRequests: readonly TaskPullRequests[];
  readonly agentPullRequests: readonly ListedPullRequest[];
  readonly taskAgentPins: readonly TaskAgentPin[];
  readonly pendingTasks: readonly string[];
}

export interface TaskListDependencies {
  readonly pool: EntityPool;
  readonly draw: (read: LiveTaskList) => void;
  readonly txWait: () => TxWait | undefined;
  readonly readAgain: (id: string) => Effect.Effect<TaskListLiveRows | undefined>;
}

export interface TaskListCollections {
  readonly answer: (
    rows: TaskListLiveRows,
    standing?: SyncStanding,
    liveSince?: number,
    kept?: TaskListKept,
  ) => Effect.Effect<boolean>;
  readonly stored: () => StoredTaskList | undefined;
  readonly keptDrawn: Effect.Effect<void>;
  readonly keptRestored: Effect.Effect<void>;
  readonly unrestored: () => boolean;
  readonly holds: (id: string) => boolean;
  readonly listed: (id: string) => boolean;
  readonly mark: () => ColdMark;
  readonly cold: (rows: TaskListLiveRows, mark: ColdMark) => Effect.Effect<void>;
  readonly coldHold: () => ColdHold;
  readonly coldHeldBy: (
    rows: TaskListLiveRows,
    mark: ColdMark,
    holdOf: (taskId: string) => ColdHold,
  ) => Effect.Effect<void>;
  readonly restore: (id: string) => Effect.Effect<string | undefined>;
  readonly restoreTasks: (taskIds: readonly string[]) => Effect.Effect<void>;
}

const taskListKeptSchema = Schema.Struct({
  at: Schema.String,
  taskWorkspaces: Schema.optionalKey(Schema.Array(Schema.String)),
});

type TaskListKept = typeof taskListKeptSchema.Type;

const decodeKept = Schema.decodeUnknownOption(taskListKeptSchema);

interface StoredTaskList {
  readonly kept: TaskListKept | undefined;
}

interface ColdMark {
  readonly answers: number;
  readonly asked: number;
}

export interface ColdHold {
  readonly answered: (
    rows: TaskListLiveRows,
    mark: ColdMark,
    whole: boolean,
  ) => Effect.Effect<void>;
  readonly gone: (ids: readonly string[]) => Effect.Effect<void>;
  readonly holds: (id: string) => boolean;
}

interface ColdHolding {
  readonly members: Set<string>;
  readonly since: Map<string, number>;
}

function answeredTasks(rows: TaskListLiveRows): Set<string> {
  return new Set([
    ...rows.tasks.map((row) => row.id),
    ...rows.agents.flatMap((row) => (row.taskId === null ? [] : [row.taskId])),
  ]);
}

const DRAWN_CHUNK = 25;

const DRAWN_SLICE_MS = 8;

function inChunks<Item>(
  items: readonly Item[],
  draw: (items: readonly Item[]) => void,
): Effect.Effect<void> {
  return Effect.gen(function* () {
    let sliceFrom = yield* Clock.currentTimeMillis;

    for (let at = 0; at < items.length; at += DRAWN_CHUNK) {
      if (at > 0 && (yield* Clock.currentTimeMillis) - sliceFrom >= DRAWN_SLICE_MS) {
        yield* Effect.yieldNow;
        sliceFrom = yield* Clock.currentTimeMillis;
      }

      draw(items.slice(at, at + DRAWN_CHUNK));
    }
  });
}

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

function concatenated<Value>(live: readonly Value[], apart: readonly Value[]): readonly Value[] {
  return apart.length === 0 ? live : [...live, ...apart];
}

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

export function taskListCollections(
  dependencies: TaskListDependencies,
): Effect.Effect<TaskListCollections, never, Scope.Scope> {
  return Effect.gen(function* () {
    const { pool } = dependencies;
    let planKeys = new Set<string>();
    let agentKeys = new Set<string>();
    const mayAge = timeOrdered();
    const agentsOfTask = new Map<string, Set<string>>();
    const taskOfAgent = new Map<string, string>();
    let answers = 0;
    const letGoAt = new Map<string, number>();
    let coldAsked = 0;
    const coldDrawnBy = new Map<string, number>();
    let open = true;
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        open = false;
      }),
    );

    const confirmation = () => confirmationOf(dependencies.txWait());

    const redraw = () => Effect.suspend(() => ticks.drawn);

    const drawnPlans = yield* drawnRows<PlanRow>(PLAN.key);
    const apart = apartPlans();
    const drawnAgents = yield* drawnRows<AgentRow>(AGENT.key);
    const drawnStarted = yield* drawnRows<AgentRow>(AGENT.key);
    const continuations = yield* taskListContinuations(drawnStarted.collection);
    const continuedBy = new Map<string, ContinuedBy>();
    const archived = archivedAgents((agentId) => continuedBy.get(agentId));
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

    const plansDrawn = (keys: readonly string[]) => {
      for (const key of keys) {
        const row = plans.row(key);

        if (row === undefined || standsLive(row, false, Number.POSITIVE_INFINITY)) {
          mayAge.delete(key);
        } else mayAge.set(key, row.updatedAt);
      }

      const rowOf = (key: string) => plans.row(key) ?? coldPlanDrawn(key);
      drawnPlans.drawn(keys, (key) => (tallies.holds(key) ? rowOf(key) : undefined));
      apart.drawn(keys, (key) => (tallies.holds(key) ? undefined : rowOf(key)));
    };

    let stood = false;
    const redrawnAsStood = { plans: new Set<string>(), agents: new Set<string>() };

    const plansRedraw: PoolRead<PlanRow>["redraw"] = (keys) =>
      Effect.suspend(() => {
        if (!stood) {
          for (const key of keys) redrawnAsStood.plans.add(key);

          return Effect.void;
        }

        plansDrawn(keys);

        return ticks.drawn;
      });

    const pinnedTask = (row: PlanRow) =>
      row.pinnedAt !== null ||
      [...(agentsOfTask.get(row.id) ?? [])].some(
        (id) => (agents.row(id)?.pinnedAt ?? null) !== null,
      );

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
      const turned = tallies.drawn(keys, liveOf);

      if (turned.length > 0) plansDrawn(turned);
    };

    const agentsRedraw: PoolRead<AgentRow>["redraw"] = (keys) =>
      Effect.suspend(() => {
        if (!stood) {
          for (const key of keys) redrawnAsStood.agents.add(key);

          return Effect.void;
        }

        agentsDrawn(keys);

        return ticks.drawn;
      });

    const agents: HeldRows<AgentRow> = yield* pool.stand(AGENT, {
      redraw: agentsRedraw,
      confirmation,
      adopts: () => true,
      kept: KEPT_LIST.TASK_LIST_AGENTS,
      owns: true,
      ranks: (row) => (row.taskId === null ? Number.NEGATIVE_INFINITY : -row.createdAt),
      restores: { leads: leadingAgent },
    });

    const plans: HeldRows<PlanRow> = yield* pool.stand(PLAN, {
      redraw: plansRedraw,
      confirmation,
      adopts: () => true,
      kept: KEPT_LIST.TASK_LIST_PLANS,
      owns: true,
      ranks: (row) => (pinnedTask(row) ? Number.NEGATIVE_INFINITY : -row.updatedAt),
      restores: { with: (held) => firstPlans(held, agents.rows()) },
    });

    let keptCold: ReadonlySet<string> = new Set();

    const coldPlans: HeldRows<PlanRow> = yield* pool.stand(PLAN, {
      kept: { ...KEPT_LIST.COLD_PLANS, keeps: (row) => keptCold.has(row.id) },
      redraw: plansRedraw,
      confirmation: () => undefined,
      restores: {},
    });

    const coldAgents: HeldRows<AgentRow> = yield* pool.stand(AGENT, {
      kept: {
        ...KEPT_LIST.COLD_AGENTS,
        keeps: (row) => row.taskId !== null && keptCold.has(row.taskId),
      },
      redraw: agentsRedraw,
      confirmation: () => undefined,
      restores: {},
    });

    const answering = (yield* Semaphore.make(1)).withPermits(1);
    const coldReady = yield* Deferred.make<void>();
    yield* Effect.addFinalizer(() => Deferred.succeed(coldReady, undefined));

    const keptNow = (): ReadonlySet<string> => new Set(coldPlanKeys.slice(0, KEPT_COLD_TASKS));

    const coldTaken = (
      planRows: readonly PlanRow[],
      agentRows: readonly AgentRow[],
    ): Effect.Effect<void> =>
      Effect.gen(function* () {
        yield* Deferred.await(coldReady);
        keptCold = keptNow();
        const plansLeft = planRows.filter((row) => !plans.holds(row.id));
        yield* coldPlans.answer(plansLeft, { held: coldPlanKeys });
        const agentsLeft = agentRows.filter((row) => !agents.holds(row.id));
        yield* coldAgents.answer(agentsLeft, { held: coldAgentKeys });
      });

    const coldAnswered = (planRows: readonly PlanRow[], agentRows: readonly AgentRow[]) =>
      answering(coldTaken(planRows, agentRows));

    let coldPlanKeys: readonly string[] = [];
    let coldAgentKeys: readonly string[] = [];
    const unverified = new Set<string>();
    const undrawn = new Set<string>();

    const coldRestored = Effect.gen(function* () {
      yield* coldPlans.restored;
      yield* coldAgents.restored;
      coldPlanKeys = coldPlans.synced().map((row) => row.id);
      coldAgentKeys = coldAgents.synced().map((row) => row.id);

      for (const id of coldPlanKeys) {
        unverified.add(id);
        undrawn.add(id);
      }

      yield* Deferred.succeed(coldReady, undefined);
    });

    const coldPlanDrawn = (key: string) => (undrawn.has(key) ? undefined : coldPlans.row(key));

    const coldAgentDrawn = (key: string) => {
      const row = coldAgents.row(key);

      return row?.taskId != null && undrawn.has(row.taskId) ? undefined : row;
    };

    const keptColdDrawn = (taskIds: readonly string[]): Effect.Effect<void> =>
      Effect.suspend(() => {
        const tasksDrawn = new Set(taskIds);

        for (const id of tasksDrawn) undrawn.delete(id);
        plansDrawn([...tasksDrawn]);
        agentsDrawn(
          coldAgentKeys.filter((key) => tasksDrawn.has(coldAgents.row(key)?.taskId ?? "")),
        );

        return redraw();
      });

    const verified = (ids: Iterable<string>): void => {
      for (const id of ids) {
        unverified.delete(id);
        undrawn.delete(id);
      }
    };

    const settleCold = Effect.andThen(
      Deferred.await(coldReady),
      Effect.suspend(() => {
        const planKeys = coldPlanKeys.filter((id) => !plans.holds(id));
        const agentKeys = coldAgentKeys.filter((id) => !agents.holds(id));

        if (planKeys.length === coldPlanKeys.length && agentKeys.length === coldAgentKeys.length) {
          return Effect.void;
        }

        verified(coldPlanKeys.filter((id) => plans.holds(id)));
        coldPlanKeys = planKeys;
        coldAgentKeys = agentKeys;

        return coldTaken([], []);
      }),
    );

    const pastGrace = yield* scopedCollection(() =>
      createCollection(
        localOnlyCollectionOptions<PastGrace, string>({ getKey: (row) => row.agentId }),
      ),
    );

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

      const gone = [...pastGrace.keys()].filter(
        (id) => !waits.has(id) || ended.some((each) => each.agentId === id),
      );

      if (gone.length > 0) pastGrace.delete(gone);

      if (ended.length > 0) pastGrace.insert(ended);

      return next;
    };

    let list: TaskListAnswer | undefined;
    let agentsListed = true;
    const taskAgents = merged(mergedByStart<ListedAgent>, (agent) => agent.id);
    const agentPullRequests = merged(concatenated<ListedPullRequest>, (listed) => listed.agentId);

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
    const summarized = Effect.suspend(() => inChunks(tasks.livePlans(), tasks.liveSummarized));
    stood = true;
    plansDrawn([...redrawnAsStood.plans]);
    agentsDrawn([...redrawnAsStood.agents]);

    if (redrawnAsStood.plans.size + redrawnAsStood.agents.size > 0) yield* ticks.drawn;

    const shownAtStand = plans.rows().length + agents.rows().length > 0;
    const keptDrawn = yield* Deferred.make<void>();
    const keptRestored = yield* Deferred.make<void>();
    yield* Effect.addFinalizer(() => Deferred.succeed(keptDrawn, undefined));
    yield* Effect.addFinalizer(() => Deferred.succeed(keptRestored, undefined));

    yield* Effect.forkScoped(Effect.andThen(Deferred.await(keptDrawn), coldRestored));

    const restoredBehind = (first: Effect.Effect<void>, rest: () => Effect.Effect<void>) =>
      Effect.gen(function* () {
        yield* first;
        yield* plans.restored;
        yield* agents.restored;
        yield* rest();
        yield* Deferred.await(coldReady);
        yield* Deferred.succeed(keptRestored, undefined);
      });

    if (!(plans.loaded || agents.loaded || shownAtStand)) {
      yield* Deferred.succeed(keptDrawn, undefined);
      yield* Effect.forkScoped(restoredBehind(Effect.void, () => Effect.void));
    } else {
      const planIds = () => plans.rows().map((row) => row.id);
      const agentIds = () => agents.rows().map((row) => row.id);

      const drawnKept = (except: ReadonlySet<string>) =>
        Effect.gen(function* () {
          planKeys = new Set(plans.synced().map((row) => row.id));
          agentKeys = new Set(agents.synced().map((row) => row.id));
          yield* inChunks(
            planIds().filter((id) => !except.has(id)),
            plansDrawn,
          );
          yield* inChunks(
            agentIds().filter((id) => !except.has(id)),
            agentsDrawn,
          );
          yield* inChunks(planIds(), tasks.apartSummarized);
          yield* summarized;
          yield* ticks.drawn;
        });

      const drawnFirst = new Set([...planIds(), ...agentIds()]);

      const firstDrawn = Effect.gen(function* () {
        yield* drawnKept(new Set());
        agentsListed = true;
        yield* ticks.drawn;
        yield* Deferred.succeed(keptDrawn, undefined);
      });

      agentsListed = false;
      yield* Effect.forkScoped(restoredBehind(firstDrawn, () => drawnKept(drawnFirst)));
    }

    const mark = (): ColdMark => {
      coldAsked += 1;

      return { answers, asked: coldAsked };
    };

    const rechecks = yield* FiberSet.make<void>();

    const recheck = (id: string, tries: number): Effect.Effect<void> =>
      Effect.gen(function* () {
        const at = mark();
        const rows = yield* dependencies.readAgain(id);

        if (rows !== undefined && open) yield* drawnCold(rows, at, tries);
      });

    const drawnCold = (
      rows: TaskListLiveRows,
      at: ColdMark,
      tries: number,
      whole = true,
    ): Effect.Effect<void> =>
      Effect.gen(function* () {
        yield* Deferred.await(coldReady);
        const letGoSince = (id: string) => (letGoAt.get(id) ?? 0) > at.answers;
        const drawnLater = (id: string) => (coldDrawnBy.get(id) ?? 0) > at.asked;

        const standing = (row: { readonly id: string }) =>
          !letGoSince(row.id) && !drawnLater(row.id);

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

        const agentRows = rows.agents.filter(
          (row) =>
            !agents.holds(row.id) &&
            standing(row) &&
            row.taskId !== null &&
            standing({ id: row.taskId }),
        );

        if (planRows.length + agentRows.length === 0) return;

        const tasksDrawn = new Set(planRows.map((row) => row.id));
        const answered = new Set(agentRows.map((row) => row.id));
        const inSnapshot = new Set(rows.agents.map((row) => row.id));

        const omitted = whole
          ? coldAgentKeys.filter(
              (id) => !inSnapshot.has(id) && tasksDrawn.has(coldAgents.row(id)?.taskId ?? ""),
            )
          : [];

        for (const id of [...tasksDrawn, ...answered, ...omitted]) {
          coldDrawnBy.set(id, at.asked);
        }

        const gone = new Set(omitted);

        verified(tasksDrawn);
        coldPlanKeys = [...new Set([...tasksDrawn, ...coldPlanKeys])];
        coldAgentKeys = [...new Set([...answered, ...coldAgentKeys])].filter((id) => !gone.has(id));
        yield* coldAnswered(planRows, agentRows);
        plansDrawn([...tasksDrawn]);
        agentsDrawn([...answered, ...omitted]);
        yield* redraw();
      });

    const coldGone = (ids: readonly string[], kept: (id: string) => boolean): Effect.Effect<void> =>
      Effect.andThen(
        Deferred.await(coldReady),
        Effect.suspend(() => {
          const named = new Set(ids);

          const gone = new Set(
            ids.filter((id) => !kept(id) && !plans.holds(id) && coldPlans.holds(id)),
          );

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
        }),
      );

    const coldHolds = new Map<ColdHold, ColdHolding>();

    const heldAnywhere = (id: string) =>
      [...coldHolds.values()].some((holding) => holding.members.has(id));

    const holdingOf = (hold: ColdHold): ColdHolding => {
      const held = coldHolds.get(hold);

      if (held !== undefined) return held;
      const holding = { members: new Set<string>(), since: new Map<string, number>() };
      coldHolds.set(hold, holding);

      return holding;
    };

    const membersAnswered = (
      holding: ColdHolding,
      answered: ReadonlySet<string>,
      at: ColdMark,
      whole: boolean,
    ): readonly string[] => {
      const newer = (id: string) => (holding.since.get(id) ?? 0) <= at.asked;

      for (const id of answered) {
        if (!newer(id)) continue;
        holding.members.add(id);
        holding.since.set(id, at.asked);
      }

      const dropped = whole
        ? [...holding.members].filter((id) => !answered.has(id) && newer(id))
        : [];

      for (const id of dropped) {
        holding.members.delete(id);
        holding.since.set(id, at.asked);
      }

      return dropped;
    };

    const unreached = (id: string): Effect.Effect<void> =>
      Effect.gen(function* () {
        const at = mark();
        const rows = yield* dependencies.readAgain(id);

        if (rows === undefined || !open) return;

        if (rows.tasks.some((row) => row.id === id)) {
          yield* drawnCold(rows, at, 0);

          return;
        }

        for (const holding of coldHolds.values()) {
          holding.members.delete(id);
          holding.since.set(id, at.asked);
        }

        yield* coldGone([id], () => false);
      });

    const released = (ids: readonly string[]): Effect.Effect<void> =>
      Effect.gen(function* () {
        const shared = ids.filter(heldAnywhere);
        yield* coldGone(ids, heldAnywhere);
        yield* Effect.forEach(shared, unreached, { discard: true });
      });

    const coldHold = (): ColdHold => {
      const hold: ColdHold = {
        answered: (rows, at, whole) =>
          Effect.gen(function* () {
            const dropped = membersAnswered(holdingOf(hold), answeredTasks(rows), at, whole);
            yield* drawnCold(rows, at, 0, whole);

            if (dropped.length > 0) yield* released(dropped);
          }),
        gone: (ids) =>
          Effect.suspend(() => {
            const at = mark();
            const holding = holdingOf(hold);

            for (const id of ids) {
              holding.members.delete(id);
              holding.since.set(id, at.asked);
            }

            return released(ids);
          }),
        holds: (id) => {
          const { members } = holdingOf(hold);

          return members.has(id) || members.has(coldAgents.row(id)?.taskId ?? "");
        },
      };

      return hold;
    };

    const coldHeldBy = (
      rows: TaskListLiveRows,
      at: ColdMark,
      holdOf: (taskId: string) => ColdHold,
    ): Effect.Effect<void> =>
      Effect.gen(function* () {
        const dropped = [...answeredTasks(rows)].flatMap((id) =>
          membersAnswered(holdingOf(holdOf(id)), new Set([id]), at, true),
        );

        yield* drawnCold(rows, at, 0);

        if (dropped.length > 0) yield* released(dropped);
      });

    return {
      answer: (answeredRows, standing, liveSince, kept) =>
        Effect.andThen(
          Effect.andThen(plans.restored, agents.restored),
          Effect.suspend(() => {
            const past = standing?.past !== undefined;
            const carried = standing?.carried;

            const gone = new Set([
              ...(past ? standing.gone : []),
              ...(carried === undefined
                ? []
                : [...planKeys, ...agentKeys].filter((id) => !carried.has(id))),
            ]);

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

            const plansGone = past
              ? [...gone, ...left].filter((id) => planKeys.has(id))
              : [...planKeys].filter((id) => !answeredPlans.has(id) || left.has(id));

            const agentsGone = past
              ? [...gone, ...leftAgents].filter((id) => agentKeys.has(id))
              : [...agentKeys].filter((id) => !answeredAgents.has(id) || leftAgents.has(id));

            const letGoKeys = [...plansGone, ...agentsGone];

            const still =
              past &&
              answers > 0 &&
              rows.plans.length + rows.agents.length === 0 &&
              letGoKeys.length === 0;

            if (still) return Effect.as(answering(Effect.void), false);
            answers += 1;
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

            const answered = (held: ReadonlySet<string>, letGo: Iterable<string>): Answered =>
              past ? { gone: [...new Set(letGo)], ...sinceAt } : { held: [...held], ...sinceAt };

            const plansAnswered = answered(planKeys, [...gone, ...left]);
            const agentsAnswered = answered(agentKeys, [...gone, ...leftAgents]);

            const taken = Effect.gen(function* () {
              const [plansMoved, agentsMoved] = yield* answering(
                Effect.gen(function* () {
                  const plansTaken = yield* plans.answer(rows.plans, plansAnswered);
                  yield* Effect.yieldNow;
                  const agentsTaken = yield* agents.answer(rows.agents, agentsAnswered);

                  yield* settleCold;

                  return [plansTaken, agentsTaken] as const;
                }),
              );

              yield* inChunks(plansMoved, plansDrawn);
              yield* inChunks(agentsMoved, agentsDrawn);

              if (plansMoved.length + agentsMoved.length > DRAWN_CHUNK) yield* summarized;
              yield* past && !first ? ticks.soon : ticks.drawn;

              return plansMoved.length + agentsMoved.length > 0;
            });

            return Effect.uninterruptible(taken);
          }),
        ),
      keptDrawn: Deferred.await(keptDrawn),
      keptRestored: Deferred.await(keptRestored),
      unrestored: () => plans.unrestored() || agents.unrestored(),
      stored: () => {
        if (!plans.loaded && !agents.loaded) return undefined;
        const plansAt = Option.getOrUndefined(decodeKept(plans.stored));
        const agentsAt = Option.getOrUndefined(decodeKept(agents.stored));

        return { kept: plansAt !== undefined && plansAt.at === agentsAt?.at ? plansAt : undefined };
      },
      listed: (id) => plans.holds(id),
      holds: (id) =>
        plans.holds(id) ||
        agents.holds(id) ||
        (coldPlans.holds(id) && !unverified.has(id)) ||
        (coldAgents.holds(id) && !unverified.has(coldAgents.row(id)?.taskId ?? "")),
      mark,
      cold: (rows, at) => drawnCold(rows, at, 0),
      coldHold,
      coldHeldBy,
      restoreTasks: (taskIds) =>
        Effect.andThen(
          Deferred.await(coldReady),
          Effect.suspend(() => {
            const restored = taskIds.filter((id) => undrawn.has(id) && !plans.holds(id));

            return restored.length === 0 ? Effect.void : keptColdDrawn(restored);
          }),
        ),
      restore: (id) =>
        Effect.andThen(
          Deferred.await(coldReady),
          Effect.suspend(() => {
            const taskId = coldPlans.holds(id) ? id : (coldAgents.row(id)?.taskId ?? undefined);

            if (taskId === undefined || !unverified.has(taskId) || plans.holds(taskId)) {
              return Effect.undefined;
            }

            if (!undrawn.has(taskId)) return Effect.succeed(taskId);

            return Effect.as(keptColdDrawn([taskId]), taskId);
          }),
        ),
    };
  });
}
