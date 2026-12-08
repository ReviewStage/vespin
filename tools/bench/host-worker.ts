import { appendFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import type * as EffectModule from "effect";
import type * as TestingModule from "effect/testing";
import type * as AgentWire from "../../packages/features/src/agent-wire.js";
import type * as TaskWire from "../../packages/features/src/task-wire.js";
import type * as KeptLists from "../../packages/host/src/kept-lists.js";
import type * as LiveCollection from "../../packages/host/src/live-collection.js";
import type * as TaskListCollections from "../../packages/host/src/task-list-collections.js";
import type { LiveTaskList } from "../../packages/host/src/task-list-collections.js";
import type { AgentRow, PlanRow } from "../../packages/host/src/task-list-rows.js";
import type * as Sync from "../../packages/sync/src/index.js";
import { NOW, SEED, type SeedConstants, seedRows } from "./host-seed.js";

const WARM_STEPS = 20;

const MODE = { KEPT: "kept", ANSWER: "answer" } as const;

const { values } = parseArgs({
  options: {
    root: { type: "string" },
    mode: { type: "string" },
    agents: { type: "string", default: "5400" },
    steps: { type: "string", default: "400" },
  },
});

const root = path.resolve(values.root ?? process.cwd());
const mode = values.mode === MODE.KEPT ? MODE.KEPT : MODE.ANSWER;
const agentCount = Number(values.agents);
const steps = Number(values.steps);

function loadFile<Module>(file: string): Promise<Module> {
  // SAFETY: `Module` is the type of the file's own module, which each caller names.
  return import(pathToFileURL(path.join(root, file)).href) as Promise<Module>;
}

function loadPackage<Module>(name: string): Promise<Module> {
  const resolved = createRequire(path.join(root, "packages/host/package.json")).resolve(name);

  // SAFETY: `Module` is the type of the package's own module, which each caller names.
  return import(pathToFileURL(resolved).href) as Promise<Module>;
}

const [effect, testing, sync, collectionsModule, keptLists, liveCollection, agentWire, taskWire] =
  await Promise.all([
    loadPackage<typeof EffectModule>("effect"),
    loadPackage<typeof TestingModule>("effect/testing"),
    loadFile<typeof Sync>("packages/sync/src/index.ts"),
    loadFile<typeof TaskListCollections>("packages/host/src/task-list-collections.ts"),
    loadFile<typeof KeptLists>("packages/host/src/kept-lists.ts"),
    loadFile<typeof LiveCollection>("packages/host/src/live-collection.ts"),
    loadFile<typeof AgentWire>("packages/features/src/agent-wire.ts"),
    loadFile<typeof TaskWire>("packages/features/src/task-wire.ts"),
  ]);

const { Effect } = effect;
const { TestClock } = testing;

const constants: SeedConstants = {
  agentArchiver: agentWire.AGENT_ARCHIVER,
  agentBrief: agentWire.AGENT_BRIEF,
  taskPriority: taskWire.TASK_PRIORITY,
  taskStatus: taskWire.TASK_STATUS,
};

const median = (list: readonly number[]) =>
  [...list].sort((one, other) => one - other)[Math.floor(list.length / 2)] ?? 0;

const p95 = (list: readonly number[]) =>
  [...list].sort((one, other) => one - other)[Math.floor(list.length * 0.95)] ?? 0;

const round = (value: number) => Math.round(value * 100) / 100;

function summary(costs: readonly number[]) {
  const timed = costs.slice(WARM_STEPS);

  return {
    median: round(median(timed)),
    p95: round(p95(timed)),
    mean: round(timed.reduce((sum, cost) => sum + cost, 0) / timed.length),
  };
}

const program = Effect.gen(function* () {
  const { plans, agents } = seedRows(constants, agentCount);

  const kept = new Map<string, readonly unknown[]>(
    mode === MODE.KEPT
      ? [
          [keptLists.KEPT_LIST.TASK_LIST_PLANS.name, plans],
          [keptLists.KEPT_LIST.TASK_LIST_AGENTS.name, agents],
        ]
      : [],
  );

  const pool = yield* sync.entityPool({
    mintKey: () => "key",
    replayedForMs: Number.POSITIVE_INFINITY,
    replayRefused: Effect.void,
    store: {
      rows: {
        answered: () => Effect.void,
        loaded: (name) => Effect.succeed({ rows: kept.get(name.read) ?? [], cursor: { at: "1" } }),
      },
    },
  });

  let last: LiveTaskList | undefined;
  let draws = 0;
  const standStarted = performance.now();

  const collections = yield* collectionsModule.taskListCollections({
    pool,
    draw: (read) => {
      last = read;
      draws += 1;

      void read.list.tasks.length;
      void read.taskAgents.length;
      void read.taskPullRequests.length;
      void read.agentPullRequests.length;
    },
    txWait: () => undefined,
    readAgain: () => Effect.succeed(undefined),
  });

  if (mode === MODE.KEPT) {
    let tasksDrawnAt = Number.NaN;

    yield* Effect.forkScoped(
      Effect.tap(collections.keptDrawn, () =>
        Effect.sync(() => {
          tasksDrawnAt = performance.now();
        }),
      ),
    );

    yield* Effect.repeat(Effect.yieldNow, {
      until: () => last?.taskAgents.length === agentCount,
      times: 1_000_000,
    });

    const drawnAt = performance.now();

    return {
      keptDraw: round(drawnAt - standStarted),
      keptTasks: round(tasksDrawnAt - standStarted),
      keptAgents: round(drawnAt - tasksDrawnAt),
    };
  }

  const answerStarted = performance.now();
  yield* collections.answer({ tasks: plans, agents }, undefined, 0);
  const firstAnswer = round(performance.now() - answerStarted);

  if (last?.taskAgents.length !== agentCount) throw new Error("the first answer drew no agents");

  const livePlans = plans.filter((plan) => plan.status !== taskWire.TASK_STATUS.DONE);
  const liveAgents = agents.filter((agent) => agent.archivedAt === null);
  let syncId = 1;

  const step = (rows: { tasks: PlanRow[]; agents: AgentRow[] }) =>
    Effect.gen(function* () {
      const before = draws;
      const started = performance.now();

      yield* collections.answer(
        rows,
        { past: String(syncId), next: String(syncId + 1), gone: [] },
        0,
      );
      yield* TestClock.adjust(liveCollection.DRAW_TICK);

      const cost = performance.now() - started;
      syncId += 1;

      if (draws === before) throw new Error("a step drew nothing");

      return cost;
    });

  const agentCosts: number[] = [];

  for (let at = 0; at < steps; at += 1) {
    // SAFETY: the index is taken modulo the list's length, and the live agents are never none.
    const agent = liveAgents[at % liveAgents.length] as AgentRow;
    const starting = Math.floor(at / liveAgents.length) % 2 === 0;

    // SAFETY: the spread keeps every field of the row, and the turn fields it sets are the row's own.
    const moved = {
      ...agent,
      turnId: `turn-step-${at}`,
      turnStatus: starting ? "running" : "completed",
      settledAt: starting ? null : NOW + at,
      lastSettledAt: starting ? agent.lastSettledAt : NOW + at,
    } as AgentRow;

    agentCosts.push(yield* step({ tasks: [], agents: [moved] }));
  }

  const taskCosts: number[] = [];

  for (let at = 0; at < steps; at += 1) {
    // SAFETY: the index is taken modulo the list's length, and the live plans are never none.
    const plan = livePlans[at % livePlans.length] as PlanRow;
    const todo = Math.floor(at / livePlans.length) % 2 === 0;

    // SAFETY: the spread keeps every field of the row, and the status is one of its own.
    const moved = {
      ...plan,
      status: todo ? taskWire.TASK_STATUS.TODO : taskWire.TASK_STATUS.IN_PROGRESS,
      updatedAt: NOW + at,
    } as PlanRow;

    taskCosts.push(yield* step({ tasks: [moved], agents: [] }));
  }

  return { firstAnswer, agentStep: summary(agentCosts), taskStep: summary(taskCosts) };
});

const result = await Effect.runPromise(
  program.pipe(Effect.scoped, Effect.provide(TestClock.layer())),
);

const line = JSON.stringify({ mode, agents: agentCount, plans: SEED.PLANS, ...result });

if (process.env.OUT !== undefined) appendFileSync(process.env.OUT, `${line}\n`);

process.stdout.write(`${line}\n`);
