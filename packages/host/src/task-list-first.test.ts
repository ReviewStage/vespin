import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { NodeFileSystem } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import type { EntityPool, FieldChange, WriteDeclaration } from "@repo/sync";
import { TURN_STATUS } from "@repo/wire";
import { Effect } from "effect";
import type { SyncStanding } from "./live-follow.js";
import {
  AGENT,
  PLAN,
  type TaskListCollections,
  taskListCollections,
} from "./task-list-collections.js";
import type { AgentRow, PlanRow } from "./task-list-rows.js";
import { poolOn } from "./testing/pool-on-disk.js";
import { agentListRow, planListRow } from "./testing/task-list-rows.js";

const TASKS = 80;

const FIRST = 24;

const idOf = (n: number) => `task-${String(n).padStart(3, "0")}`;

const planAt = (n: number, fields: Partial<PlanRow> = {}): PlanRow => ({
  ...planListRow(idOf(n), `Task ${n}`),
  createdAt: n,
  updatedAt: n,
  ...fields,
});

const archivedOn = (n: number, fields: Partial<AgentRow> = {}): AgentRow => ({
  ...agentListRow(idOf(n), n),
  id: `agent-${n}`,
  archivedAt: 1,
  turnId: "turn-1",
  turnStatus: TURN_STATUS.SETTLED,
  queuedAt: 1,
  settledAt: 1,
  ...fields,
});

const AGENT_TASK = 3;

const AGENTS_AHEAD = 120;

const SEEDED = {
  tasks: Array.from({ length: TASKS }, (_, n) => planAt(n)),
  agents: [
    archivedOn(AGENT_TASK),
    ...Array.from({ length: AGENTS_AHEAD }, (_, n) =>
      archivedOn(TASKS - 1, { id: `ahead-${n}`, createdAt: TASKS + n }),
    ),
  ],
};

const newest = (from: number, count: number) =>
  Array.from({ length: count }, (_, at) => idOf(from - at));

function launched<A>(
  file: string,
  use: (list: TaskListCollections, pool: EntityPool) => Effect.Effect<A>,
) {
  return Effect.gen(function* () {
    const { pool, close } = yield* poolOn(file);
    const draws: (readonly string[])[] = [];

    const used = yield* Effect.scoped(
      Effect.gen(function* () {
        const list = yield* taskListCollections({
          pool,
          draw: ({ list }) => {
            if (list.tasks.length > 0) draws.push(list.tasks.map((task) => task.id));
          },
          txWait: () => undefined,
          readAgain: () => Effect.succeed(undefined),
        });

        yield* list.keptRestored;

        return yield* use(list, pool);
      }),
    );

    yield* close;

    const whole = draws.at(-1) ?? [];

    for (const drawn of draws) {
      const shown = new Set(drawn);
      assert.deepEqual(
        drawn,
        whole.filter((id) => shown.has(id)),
      );
    }

    return { used, first: new Set(draws[0]), last: new Set(whole) };
  });
}

interface Moved {
  readonly tasks?: readonly PlanRow[];
  readonly agents?: readonly AgentRow[];
  readonly gone?: readonly string[];
}

const moved = (list: TaskListCollections, moves: readonly Moved[]) =>
  Effect.forEach(
    moves,
    ({ tasks = [], agents = [], gone = [] }) => {
      const standing: SyncStanding = { past: "1", next: "2", gone };

      return list.answer({ tasks, agents }, standing, undefined, { at: "2" });
    },
    { discard: true },
  );

const answered = (list: TaskListCollections, moves: readonly Moved[]) =>
  Effect.gen(function* () {
    yield* list.answer(SEEDED, undefined, undefined, { at: "1" });
    yield* moved(list, moves);
  });

const TOUCHED = planAt(5, { updatedAt: 1_000 });

const FIRST_AFTER: readonly {
  readonly name: string;
  readonly moves: readonly Moved[];
  readonly first: readonly string[];
  readonly without?: string;
}[] = [
  { name: "nothing moved", moves: [], first: newest(79, FIRST) },
  {
    name: "an old task pinned",
    moves: [{ tasks: [planAt(2, { pinnedAt: 9 })] }],
    first: [idOf(2), ...newest(79, FIRST - 1)],
  },
  {
    name: "an old task pinned through its archived agent",
    moves: [{ agents: [archivedOn(AGENT_TASK, { pinnedAt: 9 })] }, { tasks: [planAt(70)] }],
    first: [idOf(AGENT_TASK), ...newest(79, FIRST - 1)],
  },
  {
    name: "a task pinned, then unpinned",
    moves: [
      { tasks: [planAt(2, { pinnedAt: 9 }), planAt(1, { pinnedAt: 9 })] },
      { tasks: [planAt(1)] },
    ],
    first: [idOf(2), ...newest(79, FIRST - 1)],
  },
  {
    name: "an old task touched",
    moves: [{ tasks: [TOUCHED] }],
    first: [TOUCHED.id, ...newest(79, FIRST - 1)],
  },
  {
    name: "a new task removed after another was touched",
    moves: [{ tasks: [TOUCHED] }, { gone: [idOf(79)] }],
    first: [TOUCHED.id, ...newest(78, FIRST - 1)],
    without: idOf(79),
  },
];

for (const { name, moves, first, without } of FIRST_AFTER) {
  it.effect(`a relaunch first draws the pinned tasks and the newest: ${name}`, () =>
    Effect.gen(function* () {
      const file = join(yield* temporaryDirectoryScoped("first-tasks-"), "collections.sqlite");
      yield* launched(file, (list) => answered(list, moves));
      const seen = yield* launched(file, () => Effect.void);

      assert.deepEqual(
        first.filter((id) => !seen.first.has(id)),
        [],
      );
      assert.ok(seen.first.size <= FIRST * 2);
      assert.equal(seen.last.size, without === undefined ? TASKS : TASKS - 1);
      assert.equal(without !== undefined && seen.last.has(without), false);
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );
}

it.effect("tasks opened past the live list, each newer than it, leave its newest first drawn", () =>
  Effect.gen(function* () {
    const file = join(yield* temporaryDirectoryScoped("first-tasks-"), "collections.sqlite");
    const cold = Array.from({ length: 60 }, (_, n) => planAt(200 + n, { updatedAt: 2_000 + n }));

    yield* launched(file, (list) =>
      Effect.andThen(
        answered(list, [{ tasks: [TOUCHED] }]),
        Effect.suspend(() => list.cold({ tasks: cold, agents: [] }, list.mark())),
      ),
    );

    const { first } = yield* launched(file, () => Effect.void);

    assert.deepEqual(
      [TOUCHED.id, ...newest(79, FIRST - 1)].filter((id) => !first.has(id)),
      [],
    );
  }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
);

it.effect("a task that moves writes its own row and no other task's key", () =>
  Effect.gen(function* () {
    const file = join(yield* temporaryDirectoryScoped("first-tasks-"), "collections.sqlite");
    yield* launched(file, (list) => answered(list, [{ tasks: [TOUCHED] }]));

    const database = new DatabaseSync(file);
    const logged = database.prepare("SELECT replay_json AS log FROM applied_tx").all();
    database.close();
    const moved = logged.filter(({ log }) => String(log).includes('"updatedAt":1000'));

    assert.equal(moved.length, 1);
    assert.equal(String(moved[0]?.log).includes(idOf(50)), false);
  }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
);

const inPlace = (
  fields: Partial<PlanRow>,
): WriteDeclaration<PlanRow, FieldChange<PlanRow>, string, void> => ({
  kind: PLAN,
  keys: (id) => [id],
  change: () => () => fields,
  send: () => Effect.succeed({ answer: undefined, txid: undefined }),
});

const agentInPlace = (
  fields: Partial<AgentRow>,
): WriteDeclaration<AgentRow, FieldChange<AgentRow>, string, void> => ({
  kind: AGENT,
  keys: (id) => [id],
  change: () => () => fields,
  send: () => Effect.succeed({ answer: undefined, txid: undefined }),
});

const WAL_HEADER = 32;

const FRAME_HEADER = 24;

function committedEnds(wal: Buffer): readonly number[] {
  const frame = FRAME_HEADER + wal.readUInt32BE(8);
  const ends: number[] = [];

  for (let at = WAL_HEADER; at + frame <= wal.length; at += frame) {
    if (wal.readUInt32BE(at + 4) !== 0) ends.push(at + frame);
  }

  return ends;
}

function firstByRows(file: string): readonly string[] {
  const database = new DatabaseSync(file);

  const rowsOf = <Row>(kind: string): readonly Row[] => {
    const tables = database
      .prepare(
        `SELECT registry.table_name AS name FROM cache_generation AS generation
         JOIN collection_registry AS registry ON registry.collection_id = generation.physical_id
         WHERE generation.logical_id = ? AND generation.retired = 0`,
      )
      .all(kind);

    assert.equal(tables.length, 1);

    return database
      .prepare(`SELECT value FROM "${tables[0]?.name}"`)
      .all()
      .map(({ value }) => JSON.parse(String(value)));
  };

  const plans = rowsOf<PlanRow>(PLAN.stored?.name ?? "");
  const agents = rowsOf<AgentRow>(AGENT.stored?.name ?? "");
  database.close();

  const pinned = new Set([
    ...plans.filter((plan) => plan.pinnedAt !== null).map((plan) => plan.id),
    ...agents.flatMap((agent) =>
      agent.pinnedAt === null || agent.taskId === null ? [] : [agent.taskId],
    ),
  ]);

  const newestFirst = plans.toSorted((one, other) => other.updatedAt - one.updatedAt);

  return [...new Set([...pinned, ...newestFirst.map((plan) => plan.id)])].slice(0, FIRST);
}

it.effect("a crash after any one commit relaunches in the order its rows give, none missing", () =>
  Effect.gen(function* () {
    const folder = yield* temporaryDirectoryScoped("first-tasks-");
    const file = join(folder, "collections.sqlite");
    const crashed = join(folder, "crashed.sqlite");
    yield* launched(file, (list) => answered(list, []));
    const base = readFileSync(file);

    const keepsLogOnClose = new DatabaseSync(file);
    keepsLogOnClose.prepare("SELECT COUNT(*) FROM collection_registry").get();

    yield* launched(file, (list, pool) =>
      Effect.gen(function* () {
        yield* moved(list, [{ tasks: [TOUCHED] }, { tasks: [planAt(2, { pinnedAt: 9 })] }]);
        yield* pool.write(inPlace({ pinnedAt: 9 }), idOf(4));
        yield* pool.write(inPlace({ pinnedAt: null }), idOf(2));
        yield* pool.write(agentInPlace({ pinnedAt: 9 }), `agent-${AGENT_TASK}`);
        yield* moved(list, [
          { agents: [archivedOn(AGENT_TASK)] },
          { agents: [archivedOn(AGENT_TASK, { pinnedAt: 9 })] },
          { gone: [idOf(79)] },
        ]);
      }),
    );

    const wal = readFileSync(`${file}-wal`);
    keepsLogOnClose.close();
    const orders = new Set<string>();

    for (const end of committedEnds(wal)) {
      writeFileSync(crashed, base);
      writeFileSync(`${crashed}-wal`, wal.subarray(0, end));
      const first = firstByRows(crashed);
      const seen = yield* launched(crashed, () => Effect.void);
      orders.add(first.join());

      assert.deepEqual(
        first.filter((id) => !seen.first.has(id)),
        [],
      );
      assert.equal(seen.last.size, first.includes(idOf(79)) ? TASKS : TASKS - 1);
    }

    assert.ok(orders.size >= 7);
  }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
);

it.effect("the first draw holds no more than the list's front and as many newest", () =>
  Effect.gen(function* () {
    const file = join(yield* temporaryDirectoryScoped("first-tasks-"), "collections.sqlite");
    const touched = Array.from({ length: 30 }, (_, n) => planAt(n, { updatedAt: 1_000 + n }));

    yield* launched(file, (list) => answered(list, [{ tasks: touched }]));
    const { first } = yield* launched(file, () => Effect.void);

    assert.deepEqual(first, new Set([...newest(79, FIRST), ...newest(29, FIRST)]));
  }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
);
