import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "@effect/vitest";
import {
  DESCRIPTION_COMMENT_SCOPE,
  DESCRIPTION_COMMENT_STATUS,
} from "@repo/features/description-comment-wire";
import { INBOX_STATUS } from "@repo/features/inbox-wire";
import {
  DESCRIPTION_ACTOR,
  DESCRIPTION_HISTORY_BOUNDS,
  type DescriptionRevisionLine,
} from "@repo/features/task-wire";
import {
  type CollectionsStore,
  type EntityPool,
  entityPool,
  ephemeral,
  NOT_KEPT,
} from "@repo/sync";
import { nodeKeptCollections } from "@repo/sync/testing";
import { Duration, Effect, Exit, Fiber, Queue, Scope } from "effect";
import { TestClock } from "effect/testing";
import { vi } from "vitest";
import type { AppPoolRows } from "./app-state.js";
import { COMMENT_THREAD, type CommentThreadRow } from "./description-comment-reads.js";
import { descriptionDrafts } from "./description-drafts.js";
import { NOT_STORED } from "./held-kept.js";
import {
  INBOX_CHANGE,
  INBOX_THREAD,
  type InboxChange,
  type PlacedInboxRow,
  placedRow,
} from "./inbox-collections.js";
import type { ManagerThreadsPool } from "./manager-threads-pool.js";
import { PAGE, type PooledPage } from "./pages-kept.js";
import { POOL_INDEX, POOL_KIND, type PoolRowsKey } from "./pool-rows.js";
import { heldPoolRows } from "./pool-rows-read.js";
import { ownedRows } from "./pooled-kept.js";
import { pooledRevisions } from "./revisions-kept.js";
import { pooledDescriptions } from "./task-record-kept.js";
import { ITEM } from "./testing/agents-subject.js";
import { task } from "./testing/tasks-subject.js";

const folder = Effect.acquireRelease(
  Effect.sync(() => mkdtempSync(join(tmpdir(), "pool-rows-"))),
  (path) => Effect.sync(() => rmSync(path, { recursive: true, force: true })),
);

function thread(id: string, agentId: string): PlacedInboxRow {
  return placedRow({ ...ITEM, id, key: id, agentId }, null);
}

const FIRST = thread("first", "agent-a");

const SECOND = thread("second", "agent-a");

const ELSEWHERE = thread("elsewhere", "agent-b");

const ACCOUNT = "user-a";

const SETTLED = placedRow(
  { ...ITEM, id: "settled", key: "settled", agentId: "agent-a", status: INBOX_STATUS.CLOSED },
  null,
);

const OF_AGENT_A: PoolRowsKey = {
  kind: POOL_KIND.INBOX_THREAD,
  index: POOL_INDEX.AGENT,
  value: "agent-a",
};

function poolOn(file: string) {
  return Effect.gen(function* () {
    const database = nodeKeptCollections(file);
    const scope = yield* Scope.make();
    yield* Scope.addFinalizer(
      scope,
      Effect.promise(() => database.close()),
    );

    const collections: CollectionsStore = { keep: database.keep, scope, heldRows: undefined };

    const pool = yield* Scope.provide(scope)(
      entityPool({
        mintKey: () => "key",
        replayedForMs: Number.POSITIVE_INFINITY,
        replayRefused: Effect.void,
        store: { collections: () => collections },
      }),
    );

    return { pool, close: Scope.close(scope, Exit.void) };
  });
}

function keptOnDisk(file: string, rows: readonly PlacedInboxRow[]) {
  return Effect.gen(function* () {
    const { pool, close } = yield* poolOn(file);

    const held = yield* pool.stand(INBOX_THREAD, {
      redraw: () => Effect.void,
      confirmation: () => undefined,
      kept: ephemeral(NOT_KEPT.KIND),
      owns: true,
    });

    yield* held.answer(rows);
    yield* close;
  });
}

function heldOver(pool: EntityPool, key: PoolRowsKey) {
  return Effect.gen(function* () {
    const told = yield* Queue.unbounded<AppPoolRows>();

    const reads = yield* heldPoolRows({
      accountId: () => ACCOUNT,
      pool,
      gate: () => true,
      tell: (held) => void Queue.offerUnsafe(told, held),
    });

    yield* reads.hold(key);

    const drawn = (
      until: (rows: readonly PlacedInboxRow[]) => boolean,
    ): Effect.Effect<readonly PlacedInboxRow[]> =>
      Effect.flatMap(Queue.take(told), (held) => {
        // SAFETY: what an Inbox thread's index draws is that kind's rows.
        const rows = held[key.kind]?.[key.index]?.[key.value]?.rows as
          | readonly PlacedInboxRow[]
          | undefined;

        return rows !== undefined && until(rows) ? Effect.succeed(rows) : drawn(until);
      });

    return drawn;
  });
}

const ids = (rows: readonly PlacedInboxRow[]) => rows.map(({ id }) => id).sort();

it.effect("rows by kind and index draw from the kind kept on the device, with no read open", () =>
  Effect.gen(function* () {
    const file = join(yield* folder, "pool.sqlite");
    yield* keptOnDisk(file, [FIRST, SECOND, ELSEWHERE]);
    const { pool } = yield* poolOn(file);

    const drawn = yield* heldOver(pool, OF_AGENT_A);

    const rows = yield* drawn((each) => each.length > 0);

    assert.deepEqual(ids(rows), [FIRST.id, SECOND.id]);
  }),
);

it.effect(
  "a write laid over the pool draws at once in the rows of its index, in the row's place",
  () =>
    Effect.gen(function* () {
      const { pool } = yield* poolOn(join(yield* folder, "pool.sqlite"));

      const held = yield* pool.stand(INBOX_THREAD, {
        redraw: () => Effect.void,
        confirmation: () => undefined,
        kept: ephemeral(NOT_KEPT.KIND),
        owns: true,
      });

      yield* held.answer([FIRST, SECOND, ELSEWHERE]);
      const drawn = yield* heldOver(pool, OF_AGENT_A);
      const before = (yield* drawn((rows) => rows.length === 2)).map(({ id }) => id);
      const changed = before[0];
      assert.ok(changed !== undefined);

      const marked: InboxChange = {
        kind: INBOX_CHANGE.MARKED,
        itemIds: new Set([changed]),
        unread: true,
        readThrough: 1_234,
      };

      const writing = yield* Effect.forkChild(
        pool.write(
          {
            kind: INBOX_THREAD,
            keys: () => [changed],
            change: () => marked,
            send: () => Effect.never,
          },
          undefined,
        ),
      );

      const rows = yield* drawn((each) => each.some((row) => row.unread === true));

      assert.deepEqual(
        rows.map(({ id, unread, readThrough }) => [id, unread === true, readThrough]),
        before.map((id) => [id, id === changed, id === changed ? 1_234 : undefined]),
      );
      yield* Fiber.interrupt(writing);
    }),
);

it.effect(
  "the account's attention draws the threads that are open, unread or reminded, a settled thread joins once a write marks it unread, its whole draws every thread, and another account's draws none",
  () =>
    Effect.gen(function* () {
      const { pool } = yield* poolOn(join(yield* folder, "pool.sqlite"));

      const held = yield* pool.stand(INBOX_THREAD, {
        redraw: () => Effect.void,
        confirmation: () => undefined,
        kept: ephemeral(NOT_KEPT.KIND),
        owns: true,
      });

      yield* held.answer([FIRST, ELSEWHERE, { ...SETTLED, unread: false }]);

      const attention = yield* heldOver(pool, {
        kind: POOL_KIND.INBOX_THREAD,
        index: POOL_INDEX.ATTENTION,
        value: ACCOUNT,
      });

      assert.deepEqual(ids(yield* attention((rows) => rows.length > 0)), [ELSEWHERE.id, FIRST.id]);

      const whole = yield* heldOver(pool, {
        kind: POOL_KIND.INBOX_THREAD,
        index: POOL_INDEX.WHOLE,
        value: ACCOUNT,
      });

      assert.deepEqual(ids(yield* whole((rows) => rows.length > 0)), [
        ELSEWHERE.id,
        FIRST.id,
        SETTLED.id,
      ]);

      const writing = yield* Effect.forkChild(
        pool.write(
          {
            kind: INBOX_THREAD,
            keys: () => [SETTLED.id],
            change: (): InboxChange => ({
              kind: INBOX_CHANGE.MARKED,
              itemIds: new Set([SETTLED.id]),
              unread: true,
            }),
            send: () => Effect.never,
          },
          undefined,
        ),
      );

      assert.deepEqual(ids(yield* attention((rows) => rows.length === 3)), [
        ELSEWHERE.id,
        FIRST.id,
        SETTLED.id,
      ]);
      yield* Fiber.interrupt(writing);

      for (const index of [POOL_INDEX.ATTENTION, POOL_INDEX.WHOLE]) {
        const elsewhere = yield* heldOver(pool, {
          kind: POOL_KIND.INBOX_THREAD,
          index,
          value: "user-b",
        });

        assert.deepEqual(yield* elsewhere(() => true), []);
      }
    }),
);

it.effect("a read that fails replaces the rows it drew with a failure, then reads them again", () =>
  Effect.gen(function* () {
    const { pool } = yield* poolOn(join(yield* folder, "pool.sqlite"));

    const held = yield* pool.stand(INBOX_THREAD, {
      redraw: () => Effect.void,
      confirmation: () => undefined,
      kept: ephemeral(NOT_KEPT.KIND),
      owns: true,
    });

    yield* held.answer([FIRST]);
    vi.spyOn(pool, "collection").mockImplementationOnce(() =>
      Effect.die(new Error("the kept rows could not be opened")),
    );
    const told = yield* Queue.unbounded<AppPoolRows>();

    const reads = yield* heldPoolRows({
      accountId: () => ACCOUNT,
      pool,
      gate: () => true,
      tell: (laid) => void Queue.offerUnsafe(told, laid),
    });

    const readOf = (laid: AppPoolRows) =>
      laid[OF_AGENT_A.kind]?.[OF_AGENT_A.index]?.[OF_AGENT_A.value];

    const until = (which: (read: ReturnType<typeof readOf>) => boolean): Effect.Effect<void> =>
      Effect.flatMap(Queue.take(told), (laid) =>
        which(readOf(laid)) ? Effect.void : until(which),
      );

    yield* reads.hold(OF_AGENT_A);
    yield* until((read) => read?.failed === true && read.rows === undefined);
    yield* TestClock.adjust(Duration.seconds(1));
    yield* until((read) => read?.rows?.length === 1 && read.failed !== true);
    vi.restoreAllMocks();
  }),
);

it.effect(
  "a threads list's first paint is told as kept rows, and its whole answer of the same rows as live",
  () =>
    Effect.gen(function* () {
      const { pool } = yield* poolOn(join(yield* folder, "pool.sqlite"));
      const told = yield* Queue.unbounded<AppPoolRows>();

      const threads: ManagerThreadsPool = {
        drawn: (answered) =>
          Effect.andThen(
            Effect.sync(() => {
              answered([], true);
              answered([], false);
            }),
            Effect.never,
          ),
        older: Effect.never,
        spared: () => Effect.never,
        forget: Effect.void,
      };

      const reads = yield* heldPoolRows({
        accountId: () => ACCOUNT,
        pool,
        threads,
        gate: () => true,
        tell: (laid) => void Queue.offerUnsafe(told, laid),
      });

      yield* reads.hold({
        kind: POOL_KIND.MANAGER_THREAD,
        index: POOL_INDEX.WHOLE,
        value: ACCOUNT,
      });

      const kept: (boolean | undefined)[] = [];

      while (kept.length < 2) {
        const read = (yield* Queue.take(told))[POOL_KIND.MANAGER_THREAD]?.[POOL_INDEX.WHOLE]?.[
          ACCOUNT
        ];

        if (read?.rows !== undefined) kept.push(read.kept);
      }

      assert.deepEqual(kept, [true, undefined]);
    }),
);

it.effect("the description drafts laid in the pool draw whole, each under its task", () =>
  Effect.gen(function* () {
    const draft = { id: "task-a", draft: "Mine.", base: "", current: "Theirs." };
    const { pool, close } = yield* poolOn(join(yield* folder, "pool.sqlite"));
    yield* Effect.addFinalizer(() => close);
    yield* (yield* descriptionDrafts(pool)).kept(draft);

    const told = yield* Queue.unbounded<AppPoolRows>();

    const reads = yield* heldPoolRows({
      accountId: () => ACCOUNT,
      pool,
      gate: () => true,
      tell: (held) => void Queue.offerUnsafe(told, held),
    });

    yield* reads.hold({
      kind: POOL_KIND.DESCRIPTION_DRAFT,
      index: POOL_INDEX.WHOLE,
      value: ACCOUNT,
    });

    const drawn = (): Effect.Effect<unknown> =>
      Effect.flatMap(Queue.take(told), (held) => {
        const rows = held[POOL_KIND.DESCRIPTION_DRAFT]?.[POOL_INDEX.WHOLE]?.[ACCOUNT]?.rows;

        return rows !== undefined && rows.length > 0 ? Effect.succeed(rows) : drawn();
      });

    assert.deepEqual(yield* drawn(), [draft]);
  }),
);

it.effect("a task's description kept on one launch draws by its task at the next", () =>
  Effect.gen(function* () {
    const file = join(yield* folder, "pool.sqlite");
    const kept = task("task-a", "Invites", "Links are single use.", 2);
    const before = yield* poolOn(file);
    const descriptions = yield* pooledDescriptions(before.pool, NOT_STORED);
    yield* descriptions.keep(kept.id, { task: kept });
    yield* before.close;

    const { pool, close } = yield* poolOn(file);
    yield* Effect.addFinalizer(() => close);
    const told = yield* Queue.unbounded<AppPoolRows>();

    const reads = yield* heldPoolRows({
      accountId: () => ACCOUNT,
      pool,
      gate: () => true,
      tell: (held) => void Queue.offerUnsafe(told, held),
    });

    yield* reads.hold({ kind: POOL_KIND.TASK_RECORD, index: POOL_INDEX.TASK, value: kept.id });

    const drawn = (): Effect.Effect<unknown> =>
      Effect.flatMap(Queue.take(told), (held) => {
        const rows = held[POOL_KIND.TASK_RECORD]?.[POOL_INDEX.TASK]?.[kept.id]?.rows;

        return rows !== undefined && rows.length > 0 ? Effect.succeed(rows) : drawn();
      });

    assert.deepEqual(yield* drawn(), [kept]);
  }),
);

it.effect("a task's kept description stops drawing once the task's own read finds it gone", () =>
  Effect.gen(function* () {
    const kept = task("task-a", "Invites", "Links are single use.", 2);
    const { pool, close } = yield* poolOn(join(yield* folder, "pool.sqlite"));
    yield* Effect.addFinalizer(() => close);
    const descriptions = yield* pooledDescriptions(pool, NOT_STORED);
    yield* descriptions.keep(kept.id, { task: kept });
    const told = yield* Queue.unbounded<AppPoolRows>();

    const reads = yield* heldPoolRows({
      accountId: () => ACCOUNT,
      pool,
      tasksHeld: {
        task: (taskId) => descriptions.forget(taskId),
        comments: () => Effect.void,
        pages: () => Effect.void,
        history: () => Effect.void,
      },
      gate: () => true,
      tell: (held) => void Queue.offerUnsafe(told, held),
    });

    yield* reads.hold({ kind: POOL_KIND.TASK_RECORD, index: POOL_INDEX.TASK, value: kept.id });

    const emptied = (): Effect.Effect<void> =>
      Effect.flatMap(Queue.take(told), (held) =>
        held[POOL_KIND.TASK_RECORD]?.[POOL_INDEX.TASK]?.[kept.id]?.rows?.length === 0
          ? Effect.void
          : emptied(),
      );

    yield* emptied();
  }),
);

const KEPT_PAGES = 3;

const KEPT_MOST = DESCRIPTION_HISTORY_BOUNDS.PAGE * KEPT_PAGES;

function revision(seq: number): DescriptionRevisionLine {
  return {
    seq,
    lastEdit: { actor: DESCRIPTION_ACTOR.DEVELOPER, at: seq * 10, duringCall: false },
    startedAt: seq * 10 - 5,
    changes: 1,
  };
}

function newestFirst(count: number): readonly DescriptionRevisionLine[] {
  return Array.from({ length: count }, (_, at) => revision(count - at));
}

it.effect(
  "a task's history kept on one launch draws its newest pages by its task at the next",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const answered = newestFirst(KEPT_MOST + 10);
      const before = yield* poolOn(file);
      const histories = yield* pooledRevisions(before.pool, NOT_STORED);
      yield* histories.keep("task-a", { revisions: answered });
      yield* before.close;

      const { pool, close } = yield* poolOn(file);
      yield* Effect.addFinalizer(() => close);
      const told = yield* Queue.unbounded<AppPoolRows>();

      const reads = yield* heldPoolRows({
        accountId: () => ACCOUNT,
        pool,
        gate: () => true,
        tell: (held) => void Queue.offerUnsafe(told, held),
      });

      yield* reads.hold({ kind: POOL_KIND.REVISION, index: POOL_INDEX.TASK, value: "task-a" });

      const drawn = (): Effect.Effect<unknown> =>
        Effect.flatMap(Queue.take(told), (held) => {
          const rows = held[POOL_KIND.REVISION]?.[POOL_INDEX.TASK]?.["task-a"]?.rows;

          return rows !== undefined && rows.length > 0 ? Effect.succeed(rows) : drawn();
        });

      assert.deepEqual(yield* drawn(), [
        {
          id: "task-a",
          revisions: newestFirst(KEPT_MOST + 10).slice(0, KEPT_MOST),
          earlier: 11,
        },
      ]);
    }),
);

it.effect(
  "a device keeps the history of the forty tasks whose history it kept most lately, and lets the oldest go",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const before = yield* poolOn(file);
      const histories = yield* pooledRevisions(before.pool, NOT_STORED);

      for (const at of Array.from({ length: 41 }, (_, index) => index)) {
        yield* histories.keep(`task-${at}`, { revisions: newestFirst(2) });
      }

      yield* before.close;

      const { pool, close } = yield* poolOn(file);
      yield* Effect.addFinalizer(() => close);
      const after = yield* pooledRevisions(pool, NOT_STORED);

      assert.deepEqual(
        [
          yield* after.loaded("task-0"),
          yield* after.loaded("task-1"),
          yield* after.loaded("task-40"),
        ],
        [undefined, { revisions: newestFirst(2) }, { revisions: newestFirst(2) }],
      );
    }),
);

it.effect("a task's kept history stops drawing once the task's history read is refused", () =>
  Effect.gen(function* () {
    const { pool, close } = yield* poolOn(join(yield* folder, "pool.sqlite"));
    yield* Effect.addFinalizer(() => close);
    const histories = yield* pooledRevisions(pool, NOT_STORED);
    yield* histories.keep("task-a", { revisions: newestFirst(3) });
    const told = yield* Queue.unbounded<AppPoolRows>();

    const reads = yield* heldPoolRows({
      accountId: () => ACCOUNT,
      pool,
      tasksHeld: {
        task: () => Effect.void,
        comments: () => Effect.void,
        pages: () => Effect.void,
        history: (taskId) => histories.forget(taskId),
      },
      gate: () => true,
      tell: (held) => void Queue.offerUnsafe(told, held),
    });

    yield* reads.hold({ kind: POOL_KIND.REVISION, index: POOL_INDEX.TASK, value: "task-a" });

    const emptied = (): Effect.Effect<void> =>
      Effect.flatMap(Queue.take(told), (held) =>
        held[POOL_KIND.REVISION]?.[POOL_INDEX.TASK]?.["task-a"]?.rows?.length === 0
          ? Effect.void
          : emptied(),
      );

    yield* emptied();
  }),
);

const PAGE_ID = "5b1e0c2a-8d4f-4e6b-9a3c-1f7d2e8b6a40";

function commentThread(id: string, pageId?: string): CommentThreadRow {
  return {
    id,
    taskId: "task-a",
    scope: DESCRIPTION_COMMENT_SCOPE.BLOCK,
    quote: "Invites expire.",
    ...(pageId === undefined ? undefined : { page: { id: pageId, version: 1 } }),
    section: "Goal",
    status: DESCRIPTION_COMMENT_STATUS.OPEN,
    entries: [],
    createdAt: 1,
    updatedAt: 1,
    revision: 1,
  };
}

it.effect(
  "a task's threads kept on one launch draw at the next by its description and by its page",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const described = commentThread("0f9b5f6e-6a8e-4c51-9a0e-2c1f2f0b7a11");

      const onPage = commentThread("7c2d9e41-3b5a-4f8e-a1c6-0d4b8f2e9a37", PAGE_ID);

      const before = yield* poolOn(file);

      yield* Effect.scoped(
        Effect.flatMap(ownedRows(before.pool, COMMENT_THREAD), ({ rows }) =>
          rows.answer([described, onPage], { gone: [] }),
        ),
      );
      yield* before.close;

      const { pool, close } = yield* poolOn(file);
      yield* Effect.addFinalizer(() => close);
      const told = yield* Queue.unbounded<AppPoolRows>();

      const reads = yield* heldPoolRows({
        accountId: () => ACCOUNT,
        pool,
        gate: () => true,
        tell: (held) => void Queue.offerUnsafe(told, held),
      });

      yield* reads.hold({
        kind: POOL_KIND.COMMENT_THREAD,
        index: POOL_INDEX.TASK,
        value: "task-a",
      });
      yield* reads.hold({ kind: POOL_KIND.COMMENT_THREAD, index: POOL_INDEX.PAGE, value: PAGE_ID });

      const drawn = (): Effect.Effect<readonly unknown[]> =>
        Effect.flatMap(Queue.take(told), (held) => {
          const threads = held[POOL_KIND.COMMENT_THREAD];
          const ofTask = threads?.[POOL_INDEX.TASK]?.["task-a"]?.rows ?? [];
          const ofPage = threads?.[POOL_INDEX.PAGE]?.[PAGE_ID]?.rows ?? [];

          return ofTask.length > 0 && ofPage.length > 0
            ? Effect.succeed([ofTask, ofPage])
            : drawn();
        });

      assert.deepEqual(yield* drawn(), [[described], [onPage]]);
    }),
);

it.effect("a task's pages kept on one launch draw by its task at the next", () =>
  Effect.gen(function* () {
    const file = join(yield* folder, "pool.sqlite");

    const page: PooledPage = {
      id: PAGE_ID,
      title: "Invite flow",
      version: 2,
      at: 1,
      taskId: "task-a",
    };

    const onAgent: PooledPage = {
      id: "9d3c1b7a-2e4f-4a6b-8c0d-5e7f9a1b3c2d",
      title: "Agent notes",
      version: 1,
      at: 1,
      agentId: "agent-a",
    };

    const before = yield* poolOn(file);

    yield* Effect.scoped(
      Effect.flatMap(ownedRows(before.pool, PAGE), ({ rows }) =>
        rows.answer([page, onAgent], { gone: [] }),
      ),
    );
    yield* before.close;

    const { pool, close } = yield* poolOn(file);
    yield* Effect.addFinalizer(() => close);
    const told = yield* Queue.unbounded<AppPoolRows>();

    const reads = yield* heldPoolRows({
      accountId: () => ACCOUNT,
      pool,
      gate: () => true,
      tell: (held) => void Queue.offerUnsafe(told, held),
    });

    yield* reads.hold({ kind: POOL_KIND.PAGE, index: POOL_INDEX.TASK, value: "task-a" });

    const drawn = (): Effect.Effect<unknown> =>
      Effect.flatMap(Queue.take(told), (held) => {
        const rows = held[POOL_KIND.PAGE]?.[POOL_INDEX.TASK]?.["task-a"]?.rows;

        return rows !== undefined && rows.length > 0 ? Effect.succeed(rows) : drawn();
      });

    assert.deepEqual(yield* drawn(), [page]);
  }),
);
