import { expect, it } from "@effect/vitest";
import { LIVE_POLL_URL, type SealedLiveQueryWire } from "@repo/features/live-wire";
import type { TaskListLiveAnswer } from "@repo/features/task-list-live";
import { entityPool } from "@repo/sync";
import { Deferred, Duration, Effect } from "effect";
import { TestClock } from "effect/testing";
import type { LiveFailure, TxWait } from "./live-follow.js";
import { AGENT, PLAN, taskListCollections } from "./task-list-collections.js";
import { followTaskList } from "./task-list-follow.js";
import { agentListRow, planListRow } from "./testing/task-list-rows.js";

const PAGE = 2;

const NOW = 1_000_000;

function wireId(id: string): string {
  return `00000000-0000-4000-8000-${id.replace("task-", "").padStart(12, "0")}`;
}

interface ServedTask {
  readonly name: string;
  readonly createdAt: number;
  readonly status?: string;
  readonly updatedAt?: number;
  readonly agents?: Readonly<Record<string, { readonly pinnedAt: number | null }>>;
}

function taskRow(id: string, task: ServedTask) {
  return {
    ...planListRow(wireId(id), task.name),
    createdAt: task.createdAt,
    updatedAt: task.updatedAt ?? NOW,
    status: task.status ?? "todo",
  };
}

function agentRow(id: string, taskId: string, pinnedAt: number | null) {
  return { ...agentListRow(wireId(taskId), 1), id, pinnedAt };
}

function pagedService(first: Readonly<Record<string, ServedTask>>) {
  const tasks = new Map(Object.entries(first));
  const log: { readonly at: number; readonly id: string }[] = [];
  const deltasFrom: string[] = [];
  const pagesWaiting: Deferred.Deferred<LiveFailure | undefined>[] = [];
  let settled = 100;
  let wholeOnce = false;
  let moved = Deferred.makeUnsafe<void>();

  const moves = (id: string) => {
    settled += 1;
    log.push({ at: settled, id });
    const heard = moved;
    moved = Deferred.makeUnsafe<void>();
    Deferred.doneUnsafe(heard, Effect.void);
  };

  const sealed = (
    ids: readonly string[],
    beside: Pick<SealedLiveQueryWire, "sync" | "gone" | "snapshot" | "txids">,
  ): TaskListLiveAnswer => {
    const held = ids.flatMap((id) => {
      const task = tasks.get(id);

      return task === undefined ? [] : [[id, task] as const];
    });

    const part = (rows: readonly unknown[]): SealedLiveQueryWire => ({
      capability: LIVE_POLL_URL,
      queryFingerprint: LIVE_POLL_URL,
      expiresAt: 0,
      rows,
      ...beside,
    });

    return {
      url: LIVE_POLL_URL,
      liveSince: NOW,
      queries: {
        tasks: part(held.map(([id, task]) => taskRow(id, task))),
        agents: part(
          held.flatMap(([taskId, task]) =>
            Object.entries(task.agents ?? {}).map(([id, { pinnedAt }]) =>
              agentRow(id, taskId, pinnedAt),
            ),
          ),
        ),
      },
    };
  };

  const page = (at: number, below: number): TaskListLiveAnswer => {
    const left = [...tasks]
      .filter(([, task]) => task.createdAt < below)
      .toSorted(([, one], [, other]) => other.createdAt - one.createdAt);

    const shown = left.slice(0, PAGE);
    const last = shown.at(-1)?.[1].createdAt;

    const more = left.length > PAGE && last !== undefined;

    return sealed(
      shown.map(([id]) => id),
      more
        ? { sync: { next: String(at), page: `${at}/${last}` } }
        : { sync: { next: String(at) }, snapshot: `${at}:${at}:` },
    );
  };

  const delta = (from: number): Effect.Effect<TaskListLiveAnswer> =>
    Effect.suspend(() => {
      if (wholeOnce) {
        wholeOnce = false;

        return Effect.succeed(page(settled, Number.POSITIVE_INFINITY));
      }

      const past = log.filter((each) => each.at > from);

      if (past.length === 0) return Effect.andThen(Deferred.await(moved), delta(from));
      const ids = [...new Set(past.map((each) => each.id))];

      return Effect.succeed(
        sealed(ids, {
          sync: { past: String(from), next: String(settled) },
          gone: ids.flatMap((id) => (tasks.has(id) ? [] : [wireId(id)])),
          txids: past.map((each) => String(each.at)),
        }),
      );
    });

  return {
    live: (
      sync: string | undefined,
      asked?: string,
    ): Effect.Effect<TaskListLiveAnswer | LiveFailure> =>
      Effect.suspend((): Effect.Effect<TaskListLiveAnswer | LiveFailure> => {
        if (asked === undefined) {
          if ((sync ?? "") === "") {
            return Effect.succeed(page(settled, Number.POSITIVE_INFINITY));
          }

          deltasFrom.push(sync ?? "");

          return delta(Number(sync));
        }

        const [at, below] = asked.split("/").map(Number);
        const read = page(at ?? 0, below ?? 0);
        const landing = Deferred.makeUnsafe<LiveFailure | undefined>();
        pagesWaiting.push(landing);

        return Effect.map(Deferred.await(landing), (failure) => failure ?? read);
      }),
    put: (id: string, task: ServedTask) => {
      tasks.set(id, task);
      moves(id);
    },
    remove: (id: string) => {
      tasks.delete(id);
      moves(id);
    },
    answerWholeNext: (id: string) => {
      wholeOnce = true;
      moves(id);
    },
    settled: () => String(settled),
    names: () => Object.fromEntries([...tasks].map(([id, { name }]) => [id, name])),
    waiting: () => pagesWaiting.length,
    land: (failure?: LiveFailure) => {
      const landing = pagesWaiting.shift();

      if (landing === undefined) throw new Error("No page is waiting to land.");

      return Effect.andThen(Deferred.succeed(landing, failure), settle);
    },
    deltasFrom,
  };
}

const settle = Effect.repeat(TestClock.adjust("1 second"), { times: 3 });

const TASKS = {
  "task-6": { name: "six", createdAt: 6 },
  "task-5": { name: "five", createdAt: 5 },
  "task-4": { name: "four", createdAt: 4 },
  "task-3": { name: "three", createdAt: 3 },
  "task-2": { name: "two", createdAt: 2 },
  "task-1": { name: "one", createdAt: 1 },
} satisfies Readonly<Record<string, ServedTask>>;

function followed(
  service: ReturnType<typeof pagedService>,
  beforeTake: () => Effect.Effect<void> = () => Effect.void,
) {
  return Effect.gen(function* () {
    const pool = yield* entityPool({ mintKey: () => "key", replayRefused: Effect.void });
    const cursors: string[] = [];
    let carried: ReadonlySet<string> | undefined;
    let wait: TxWait | undefined;

    const list = yield* taskListCollections({
      pool,
      draw: () => undefined,
      txWait: () => undefined,
      readAgain: () => Effect.succeed(undefined),
    });

    yield* list.keptRestored;

    const run = followTaskList({
      from: () => cursors.at(-1),
      live: service.live,
      take: (rows, standing, beside) =>
        Effect.andThen(
          Effect.andThen(
            Effect.suspend(beforeTake),
            list.answer(rows, standing, beside?.liveSince),
          ),
          Effect.sync(() => {
            if (standing !== undefined) cursors.push(standing.next);
            carried = standing?.carried ?? carried;
          }),
        ),
      failed: () => undefined,
      behind: () => undefined,
      onTxWait: (handed) => {
        wait = handed;
      },
    });

    const held = () =>
      Object.fromEntries(
        [...new Set([...Object.keys(TASKS), ...Object.keys(service.names())])].flatMap((id) => {
          const row = list.listed(wireId(id)) ? pool.row(PLAN, wireId(id)) : undefined;

          return row === undefined ? [] : [[id, row.name]];
        }),
      );

    return {
      follow: Effect.andThen(Effect.forkScoped(run), settle),
      held,
      agent: (id: string) => pool.row(AGENT, id),
      cursor: () => cursors.at(-1),
      carried: () => [...(carried ?? [])].toSorted(),
      wait: () => wait,
    };
  });
}

it.effect("a task created while later pages are read is listed before they land", () =>
  Effect.gen(function* () {
    const service = pagedService(TASKS);
    const list = yield* followed(service);
    yield* list.follow;
    expect(list.held()).toEqual({ "task-6": "six", "task-5": "five" });

    service.put("task-7", { name: "seven", createdAt: 7 });
    yield* settle;

    expect(service.waiting()).toBe(1);
    expect(list.held()).toEqual({ "task-7": "seven", "task-6": "six", "task-5": "five" });
    expect(list.cursor(), "nothing resumes past pages that have not landed").toBe("");

    yield* service.land();
    yield* service.land();
    expect(list.held()).toEqual(service.names());
  }).pipe(Effect.scoped),
);

it.effect("a page read before a delta and landing after it never writes over the delta's row", () =>
  Effect.gen(function* () {
    const service = pagedService(TASKS);
    const list = yield* followed(service);
    yield* list.follow;

    service.put("task-4", { name: "four again", createdAt: 4 });
    yield* settle;
    yield* service.land();

    service.put("task-3", { name: "three again", createdAt: 3 });
    service.put("task-1", { name: "one again", createdAt: 1 });
    service.put("task-6", { name: "six again", createdAt: 6 });
    yield* settle;

    const moved = {
      "task-6": "six again",
      "task-4": "four again",
      "task-3": "three again",
      "task-1": "one again",
    };

    expect(list.held()).toEqual({ ...moved, "task-5": "five" });
    yield* service.land();
    expect(list.held()).toEqual({ ...moved, "task-5": "five", "task-2": "two" });
  }).pipe(Effect.scoped),
);

it.effect("a task deleted while later pages are read is not brought back by them", () =>
  Effect.gen(function* () {
    const service = pagedService(TASKS);
    const list = yield* followed(service);
    yield* list.follow;

    service.remove("task-6");
    service.remove("task-4");
    service.put("task-7", { name: "seven", createdAt: 7 });
    service.put("task-8", { name: "eight", createdAt: 8 });
    yield* settle;
    expect(list.held()).toEqual({ "task-8": "eight", "task-7": "seven", "task-5": "five" });

    service.remove("task-8");
    yield* settle;
    yield* service.land();
    service.remove("task-3");
    service.remove("task-2");
    yield* settle;
    service.put("task-2", { name: "two is back", createdAt: 2 });
    yield* settle;
    yield* service.land();

    expect(list.held()).toEqual({
      "task-7": "seven",
      "task-5": "five",
      "task-2": "two is back",
      "task-1": "one",
    });

    expect(list.carried()).toEqual(Object.keys(service.names()).map(wireId).toSorted());
  }).pipe(Effect.scoped),
);

it.effect("the last page resumes from the last delta and lets go what nothing carried", () =>
  Effect.gen(function* () {
    const service = pagedService(TASKS);
    const list = yield* followed(service);
    yield* list.follow;
    yield* service.land();
    yield* service.land();
    expect(list.held()).toEqual(service.names());

    service.answerWholeNext("task-6");
    yield* settle;
    service.put("task-7", { name: "seven", createdAt: 7 });
    yield* settle;
    const stood = service.settled();
    yield* service.land();
    expect(list.cursor()).toBe("");
    yield* service.land();

    expect(list.cursor()).toBe(stood);
    expect(list.held()).toEqual(service.names());

    service.put("task-1", { name: "one again", createdAt: 1 });
    yield* settle;
    expect(service.deltasFrom.filter((from) => from === stood)).toEqual([stood]);
    expect(list.cursor()).toBe(service.settled());
    expect(list.held()).toEqual(service.names());
  }).pipe(Effect.scoped),
);

it.effect("a whole answer that replaces one in pages drops the pages still to land", () =>
  Effect.gen(function* () {
    const service = pagedService(TASKS);
    const list = yield* followed(service);
    yield* list.follow;

    service.remove("task-4");
    service.answerWholeNext("task-6");
    yield* settle;
    expect(service.waiting()).toBe(2);

    yield* service.land();
    expect(list.held(), "the first answer's page is not taken").toEqual({
      "task-6": "six",
      "task-5": "five",
    });

    yield* service.land();
    yield* service.land();
    expect(list.held()).toEqual(service.names());
    expect(list.cursor()).toBe(service.settled());
  }).pipe(Effect.scoped),
);

it.effect("a replaced answer's page landing while its replacement is taken is not taken", () =>
  Effect.gen(function* () {
    const service = pagedService(TASKS);
    let taking: Effect.Effect<void> = Effect.void;
    const list = yield* followed(service, () => taking);
    yield* list.follow;

    service.remove("task-4");
    yield* settle;
    const taken = yield* Deferred.make<void>();
    taking = Deferred.await(taken);
    service.answerWholeNext("task-6");
    yield* settle;
    yield* service.land();
    taking = Effect.void;
    yield* Deferred.succeed(taken, undefined);
    yield* settle;
    expect(list.held()).toEqual({ "task-6": "six", "task-5": "five" });

    yield* service.land();
    yield* service.land();
    expect(list.held()).toEqual(service.names());
    expect(list.cursor()).toBe(service.settled());
  }).pipe(Effect.scoped),
);

it.effect("deltas go on landing while a page fails, and the page is asked again", () =>
  Effect.gen(function* () {
    const service = pagedService(TASKS);
    const list = yield* followed(service);
    yield* list.follow;
    yield* service.land({ failure: "unanswered" });

    service.put("task-7", { name: "seven", createdAt: 7 });
    yield* settle;
    expect(list.held()["task-7"]).toBe("seven");

    yield* service.land();
    yield* service.land();
    expect(list.held()).toEqual(service.names());
  }).pipe(Effect.scoped),
);

it.effect("a settled task listed for its pinned agent stands when a delta names it first", () =>
  Effect.gen(function* () {
    const old = { createdAt: 1, status: "done", updatedAt: 1 };
    const agents = { "agent-1": { pinnedAt: 5 } };
    const service = pagedService({ ...TASKS, "task-1": { ...old, name: "one", agents } });
    const list = yield* followed(service);
    yield* list.follow;

    service.put("task-1", { ...old, name: "one again", agents });
    yield* settle;
    yield* service.land();
    yield* service.land();

    expect(list.held()).toEqual(service.names());
    expect(list.agent("agent-1")?.pinnedAt).toBe(5);
  }).pipe(Effect.scoped),
);

it.effect("a write is confirmed by the delta or by the last page that shows it", () =>
  Effect.gen(function* () {
    const service = pagedService(TASKS);
    const list = yield* followed(service);
    yield* list.follow;
    service.put("task-7", { name: "seven", createdAt: 7 });
    yield* settle;

    const confirmed: string[] = [];

    const confirms = (txid: string) =>
      Effect.forkScoped(
        Effect.andThen(
          list.wait()?.(txid, Duration.hours(1)) ?? Effect.never,
          Effect.sync(() => confirmed.push(txid)),
        ),
      );

    yield* confirms(service.settled());
    yield* confirms("50");
    yield* settle;
    expect(confirmed).toEqual([service.settled()]);

    yield* service.land();
    yield* service.land();
    expect(confirmed).toEqual([service.settled(), "50"]);
  }).pipe(Effect.scoped),
);

function drawnFrom(seed: number): (most: number) => number {
  let state = seed;

  return (most) => {
    state = (state * 48_271) % 2_147_483_647;

    return state % most;
  };
}

it.effect(
  "whatever order pages and moves land in, no listed row is stale and none is missing",
  () =>
    Effect.forEach(
      Array.from({ length: 40 }, (_, at) => at + 1),
      (seed) =>
        Effect.gen(function* () {
          const next = drawnFrom(seed * 7919);
          const service = pagedService(TASKS);
          const list = yield* followed(service);
          yield* list.follow;
          const touched = new Set(["task-6", "task-5"]);

          for (let step = 0; step < 14; step += 1) {
            const how = next(8);
            const at = next(9) + 1;
            const id = `task-${at}`;

            if (how < 3 && service.waiting() > 0) yield* service.land();
            else if (how === 3) service.answerWholeNext(id);
            else if (how < 6) service.put(id, { name: `${id} at step ${step}`, createdAt: at });
            else service.remove(id);

            if (how >= 4) touched.add(id);
            yield* settle;

            const now = service.names();
            const held = list.held();

            for (const [listed, name] of Object.entries(held)) {
              expect(name, `seed ${seed}, step ${step}, ${listed}`).toBe(now[listed]);
            }

            for (const moved of touched) {
              expect(held[moved], `seed ${seed}, step ${step}, ${moved}`).toBe(now[moved]);
            }
          }

          while (service.waiting() > 0) yield* service.land();
          expect(list.held(), `seed ${seed}`).toEqual(service.names());
          expect(list.cursor(), `seed ${seed}`).toBe(service.settled());
        }).pipe(Effect.scoped),
      { discard: true },
    ),
);
