import { writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { NodeFileSystem } from "@effect/platform-node";
import { it } from "@effect/vitest";
import type { SqlStatement } from "@repo/host/account-sql";
import { UNSEQUENCED } from "@repo/host/pool-rows";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { invalidationBus } from "@repo/sync";
import {
  AGENT_VIEWPORT,
  COMMENT_THREAD_VIEWPORT,
  ENTITY_KIND,
  INBOX_MESSAGE_VIEWPORT,
  INBOX_THREAD_VIEWPORT,
  MANAGER_THREAD_VIEWPORT,
  MESSAGE_VIEWPORT,
  type MessageColumns,
  PAGE_VIEWPORT,
  PLAN_VIEWPORT,
  TURN_VIEWPORT,
  type ViewportKind,
  type ViewportScope,
} from "@repo/sync/store-contract";
import { Effect, Exit } from "effect";
import { describe, expect } from "vitest";
import { rowUpserted } from "./account-schema.js";
import type { SyncedTables } from "./account-sqlite.js";
import type { ExpoAsyncDatabase, OpenDatabaseAsync } from "./expo-connections.js";
import { nodeOpenDatabaseAsync } from "./node-sqlite-stand-in.js";
import { sqliteQueryEngine, sqliteRowStore } from "./sqlite-row-store.js";
import { syncedAccountOpened } from "./synced-account.js";

const device = Effect.gen(function* () {
  const root = yield* temporaryDirectoryScoped().pipe(Effect.provide(NodeFileSystem.layer));
  const file = `${root}/account.sqlite`;
  const connections: { readonly own: boolean; readonly database: ExpoAsyncDatabase }[] = [];
  let open = 0;

  const counted: OpenDatabaseAsync = async (name, options, directory) => {
    const database = await nodeOpenDatabaseAsync(name, options, directory);
    open += 1;
    connections.push({ own: options?.useNewConnection === true, database });

    return {
      ...database,
      closeAsync: async () => {
        open -= 1;
        await database.closeAsync();
      },
    };
  };

  return {
    file,
    connections,
    openCount: () => open,
    opening: syncedAccountOpened(counted, file),
  };
});

const opened = Effect.gen(function* () {
  const made = yield* device;

  return { ...made, account: yield* made.opening };
});

const task = (id: string, taken_at: number | null, payload: string) =>
  rowUpserted("tasks", {
    id,
    workspace_id: "w1",
    created_at: 1,
    updated_at: 1,
    taken_at,
    payload,
  });

const message = (id: string, words: string, taken_at: number) =>
  rowUpserted("inbox_messages", {
    id,
    thread_id: "t1",
    created_at: 1,
    words,
    taken_at,
    payload: "{}",
  });

const PRAGMAS = [
  "journal_mode",
  "synchronous",
  "foreign_keys",
  "busy_timeout",
  "temp_store",
  "cache_size",
  "auto_vacuum",
  "query_only",
] as const;

const settingsOf = ({ own, database }: { own: boolean; database: ExpoAsyncDatabase }) => ({
  own,
  settings: PRAGMAS.map(
    (name) => Object.values(database.getAllSync(`PRAGMA ${name}`, [])[0] ?? {})[0],
  ),
});

const WRITER = { own: false, settings: ["wal", 1, 1, 5000, 2, -16000, 2, 0] };

const READER = { own: true, settings: ["wal", 2, 1, 50, 2, -16000, 2, 1] };

it.effect("opens a writer and a read-only reader, on first open and after a park", () =>
  Effect.gen(function* () {
    const { account, connections } = yield* opened;
    const first = connections.map(settingsOf);
    yield* Effect.promise(account.park);
    yield* Effect.promise(account.resume);

    expect({ first, again: connections.slice(2).map(settingsOf) }).toEqual({
      first: [WRITER, READER],
      again: [WRITER, READER],
    });
  }),
);

it.effect("holds no file open in the background, where a write lands and a read waits", () =>
  Effect.gen(function* () {
    const { account, openCount } = yield* opened;
    yield* Effect.promise(account.park);
    const parkedAt = openCount();
    yield* Effect.promise(() => account.write([task("a", 1, "away")]));
    const written = openCount();
    const reading = account.read("SELECT payload FROM tasks WHERE id = ?", ["a"]);
    yield* Effect.promise(account.resume);
    const rows = yield* Effect.promise(() => reading);

    expect({ parkedAt, written, rows }).toEqual({
      parkedAt: 0,
      written: 0,
      rows: [{ payload: "away" }],
    });
  }),
);

it.effect("still reads after a park whose writer would not close", () =>
  Effect.gen(function* () {
    const { file } = yield* device;
    let refusals = 1;

    const stuck: OpenDatabaseAsync = async (name, options, directory) => {
      const database = await nodeOpenDatabaseAsync(name, options, directory);

      return {
        ...database,
        closeAsync: async () => {
          if (options?.useNewConnection !== true && refusals-- > 0) throw new Error("busy");
          await database.closeAsync();
        },
      };
    };

    const account = yield* syncedAccountOpened(stuck, file);
    yield* Effect.promise(() => account.write([task("a", 1, "kept")]));
    yield* Effect.promise(account.park);

    expect(account.readNow?.("SELECT payload FROM tasks", [])).toBeUndefined();
    expect(yield* Effect.promise(() => account.read("SELECT payload FROM tasks"))).toEqual([
      { payload: "kept" },
    ]);
  }),
);

it.effect("a write that fails keeps none of its statements", () =>
  Effect.gen(function* () {
    const { account } = yield* opened;

    const failed = yield* Effect.promise(() =>
      account.write([task("a", 1, "kept"), { sql: "INSERT INTO nowhere VALUES (1)" }]).then(
        () => false,
        () => true,
      ),
    );

    const rows = yield* Effect.promise(() => account.read("SELECT id FROM tasks"));

    expect({ failed, rows }).toEqual({ failed: true, rows: [] });
  }),
);

it.effect("a file that is no database fails to open and leaves no connection", () =>
  Effect.gen(function* () {
    const { file, opening, openCount } = yield* device;
    writeFileSync(file, "not a database".repeat(100));

    const failed = Exit.isFailure(yield* Effect.exit(Effect.scoped(opening)));

    expect({ failed, open: openCount() }).toEqual({ failed: true, open: 0 });
  }),
);

it.effect(
  "an older row never replaces a newer one, and an undated one lands and keeps the mark",
  () =>
    Effect.gen(function* () {
      const { account } = yield* opened;
      const payloads: unknown[] = [];

      for (const row of [
        task("a", 5, "first"),
        task("a", 4, "older"),
        task("a", 5, "same"),
        task("a", 6, "newer"),
        task("a", null, "undated"),
        task("a", 1, "dated"),
      ]) {
        yield* Effect.promise(() => account.write([row]));
        const [kept] = yield* Effect.promise(() => account.read("SELECT payload FROM tasks"));
        payloads.push(kept?.payload);
      }

      expect(payloads).toEqual(["first", "first", "same", "newer", "undated", "undated"]);
    }),
);

it.effect(
  "message search follows each message as it is added, changed, passed over, and gone",
  () =>
    Effect.gen(function* () {
      const { account } = yield* opened;

      const found = (words: string) =>
        Effect.map(sqliteQueryEngine(account).threadsSaying([words]), (saying) => [
          ...saying.keys(),
        ]);

      yield* Effect.promise(() => account.write([message("m1", "ship the build", 2)]));
      const added = yield* found("buil");
      yield* Effect.promise(() => account.write([message("m1", "stale words", 1)]));
      const passedOver = yield* found("stale");
      yield* Effect.promise(() => account.write([message("m1", "hold the release", 3)]));
      const changed = [yield* found("buil"), yield* found("release")];

      yield* Effect.promise(() =>
        account.write([{ sql: "DELETE FROM inbox_messages WHERE id = ?", params: ["m1"] }]),
      );

      expect({ added, passedOver, changed, gone: yield* found("release") }).toEqual({
        added: ["t1"],
        passedOver: [],
        changed: [[], ["t1"]],
        gone: [],
      });
    }),
);

it.effect("a table whose version moved is made again alone, and unsent work stays", () =>
  Effect.gen(function* () {
    const { file, opening } = yield* device;

    const cursor = (read: string, table: string) => ({
      sql: "INSERT INTO sync_cursors (read, workspace, table_name, cursor) VALUES (?, 'w1', ?, 'c')",
      params: [read, table],
    });

    const kept = (statements: readonly SqlStatement[]) =>
      Effect.scoped(
        Effect.flatMap(opening, (account) => Effect.promise(() => account.write(statements))),
      );

    yield* kept([
      task("a", 1, "{}"),
      message("m1", "ship the build", 1),
      cursor("taskList.plans", "tasks"),
      cursor("inbox.messages", "inbox_messages"),
      {
        sql: "INSERT INTO outbox (name, idempotency_key, input, trace_parent, baggage) VALUES ('send', 'k1', '{}', 'trace', 'bag')",
      },
      { sql: "INSERT INTO refused (entry) VALUES ('{}')" },
      { sql: "INSERT INTO draft (task, draft) VALUES ('a', '{}')" },
    ]);

    const counts = Effect.gen(function* () {
      const reopened = yield* opening;

      const [row] = yield* Effect.promise(() =>
        reopened.read(`SELECT
          (SELECT COUNT(*) FROM tasks) AS tasks,
          (SELECT COUNT(*) FROM inbox_messages) AS messages,
          (SELECT group_concat(read) FROM sync_cursors) AS cursors,
          (SELECT group_concat(trace_parent || baggage) FROM outbox) AS outbox,
          (SELECT COUNT(*) FROM refused) AS refused,
          (SELECT COUNT(*) FROM draft) AS drafts`),
      );

      return row;
    }).pipe(Effect.scoped);

    const bumped = (table: string) => {
      const other = new DatabaseSync(file);
      other
        .prepare("UPDATE meta SET value = 'before' WHERE key = ?")
        .run(`schema_version:${table}`);
      other.close();
    };

    const whole = {
      tasks: 1,
      messages: 1,
      cursors: "inbox.messages,taskList.plans",
      outbox: "tracebag",
      refused: 1,
      drafts: 1,
    };

    expect(yield* counts).toEqual(whole);
    bumped("tasks");
    expect(yield* counts).toEqual({ ...whole, tasks: 0, cursors: "inbox.messages" });
    bumped("inbox_messages");
    expect(yield* counts).toEqual({ ...whole, tasks: 0, messages: 0, cursors: null });
  }),
);

const QUERIES = {
  tasks: {
    updated:
      "SELECT payload FROM tasks WHERE workspace_id = ? AND (updated_at, id) < (?, ?) ORDER BY updated_at DESC, id DESC LIMIT 50",
  },
  agents: {
    pinned:
      "SELECT payload FROM agents WHERE pinned_at IS NOT NULL AND archived_at IS NULL ORDER BY pinned_at, id",
    startedFrom:
      "SELECT payload FROM agents WHERE started_from_agent_id = ? ORDER BY created_at, id",
    workedForDropped: "DELETE FROM agent_works_for WHERE agent_id = ?",
  },
  messages: {
    chatId:
      "SELECT payload FROM messages WHERE agent_id = ? AND chat_id = ? AND (seq, id) < (?, ?) ORDER BY seq DESC, id DESC LIMIT 50",
    itemAgent: "SELECT payload FROM messages WHERE item_agent_id = ? ORDER BY item_id",
    unsequenced: `SELECT payload FROM messages WHERE seq = ${UNSEQUENCED} ORDER BY item_id`,
  },
  heldRead: {
    leastRecent: "SELECT read, key, size FROM held_read WHERE at <= ? ORDER BY at LIMIT 50",
    byKey: "SELECT json FROM held_read WHERE read = ? AND key = ? AND version = ?",
  },
} as const;

type EveryViewport = {
  readonly [Kind in ViewportKind]: {
    readonly [By in ViewportScope<Kind>["where"]["by"]]: Extract<
      ViewportScope<Kind>["where"],
      { readonly by: By }
    >;
  };
};

const ANY_WORKSPACE = { workspaceId: undefined };

const VIEWPORTS: EveryViewport = {
  turn: { transcript: { by: TURN_VIEWPORT.TRANSCRIPT, agentId: "a1", call: "own" } },
  message: {
    chat: { by: MESSAGE_VIEWPORT.CHAT, agentId: "a1" },
    thread: { by: MESSAGE_VIEWPORT.THREAD, agentId: "a1", root: "r1" },
    item: { by: MESSAGE_VIEWPORT.ITEM, itemId: "i1" },
    pinned: { by: MESSAGE_VIEWPORT.PINNED, agentId: "a1" },
  },
  plan: {
    open: { by: PLAN_VIEWPORT.OPEN, workspaceId: "w1" },
    pinned: { by: PLAN_VIEWPORT.PINNED, workspaceId: "w1" },
    children: { by: PLAN_VIEWPORT.CHILDREN, parentTaskId: "p1" },
    open_or_pinned: { by: PLAN_VIEWPORT.OPEN_OR_PINNED, workspaceId: "w1" },
    workspace: { by: PLAN_VIEWPORT.WORKSPACE, workspaceId: "w1" },
    recent: { by: PLAN_VIEWPORT.RECENT, since: 1 },
    number: { by: PLAN_VIEWPORT.NUMBER, number: 1 },
    person: { by: PLAN_VIEWPORT.PERSON, userId: "u1", workspaceId: "w1" },
    about_agent: { by: PLAN_VIEWPORT.ABOUT_AGENT, agentId: "a1", workspaceId: "w1" },
    asked_in: { by: PLAN_VIEWPORT.ASKED_IN, agentId: "a1" },
  },
  agent: {
    workspace: { by: AGENT_VIEWPORT.WORKSPACE, workspaceId: "w1" },
    task: { by: AGENT_VIEWPORT.TASK, taskId: "p1" },
    with_archived: { by: AGENT_VIEWPORT.WITH_ARCHIVED, workspaceId: "w1" },
    managers: { by: AGENT_VIEWPORT.MANAGERS, workspaceId: "w1" },
    working_for: { by: AGENT_VIEWPORT.WORKING_FOR, userId: "u1", workspaceId: "w1" },
    started_by: { by: AGENT_VIEWPORT.STARTED_BY, agentId: "a1" },
    asked_in: { by: AGENT_VIEWPORT.ASKED_IN, agentId: "a1" },
  },
  manager_thread: {
    whole: { by: MANAGER_THREAD_VIEWPORT.WHOLE },
    agent: { by: MANAGER_THREAD_VIEWPORT.AGENT, agentId: "a1" },
  },
  inbox_thread: {
    attention: { by: INBOX_THREAD_VIEWPORT.ATTENTION },
    whole: { by: INBOX_THREAD_VIEWPORT.WHOLE },
    agent: { by: INBOX_THREAD_VIEWPORT.AGENT, agentId: "a1" },
    task: { by: INBOX_THREAD_VIEWPORT.TASK, taskId: "p1" },
  },
  inbox_message: { thread: { by: INBOX_MESSAGE_VIEWPORT.THREAD, threadId: "i1" } },
  comment_thread: {
    task: { by: COMMENT_THREAD_VIEWPORT.TASK, taskId: "p1" },
    page: { by: COMMENT_THREAD_VIEWPORT.PAGE, pageId: "g1" },
  },
  page: {
    task: { by: PAGE_VIEWPORT.TASK, taskId: "p1" },
    agent: { by: PAGE_VIEWPORT.AGENT, agentId: "a1" },
  },
};

const ACROSS_WORKSPACES: readonly ViewportScope[] = [
  ...[
    VIEWPORTS.plan.open_or_pinned,
    VIEWPORTS.plan.workspace,
    VIEWPORTS.plan.person,
    VIEWPORTS.plan.about_agent,
  ].map((where) => ({ kind: ENTITY_KIND.PLAN, where: { ...where, ...ANY_WORKSPACE } })),
  ...[VIEWPORTS.agent.workspace, VIEWPORTS.agent.with_archived, VIEWPORTS.agent.working_for].map(
    (where) => ({ kind: ENTITY_KIND.AGENT, where: { ...where, ...ANY_WORKSPACE } }),
  ),
];

const VIEWPORT_KINDS = Object.values(ENTITY_KIND).filter(
  (kind): kind is ViewportKind => kind in VIEWPORTS,
);

const SENT: MessageColumns = {
  id: "m1",
  agentId: "a1",
  itemId: null,
  threadRoot: null,
  topLevel: true,
  seq: 1,
  clientKey: "k1",
  pinnedAt: null,
};

const SHORT_SEARCH = "search.short";

const storeQueries = Effect.gen(function* () {
  const ran: { readonly name: string; readonly sql: string }[] = [];
  let name = "";
  const noted = (sql: string) => ran.push({ name, sql });

  const database: SyncedTables = {
    read: async (sql) => {
      noted(sql);

      return [];
    },
    write: async () => {},
    writeOver: async (held, statements) => {
      for (const { sql } of [...held, ...statements]) {
        if (!sql.startsWith("INSERT")) noted(sql);
      }

      return held.map(() => []);
    },
  };

  const engine = sqliteQueryEngine(database);

  const store = sqliteRowStore({
    database,
    bus: invalidationBus(),
    kinds: {
      turn: {},
      message: {},
      plan: {},
      agent: {},
      manager_thread: {},
      transcript_head: {},
      inbox_thread: {},
      inbox_message: {},
      task_record: {},
      comment_thread: {},
      page: {},
      revision: {},
    },
    hostColumns: {
      turn: () => ({}),
      message: () => ({}),
      plan: () => ({}),
      agent: () => ({}),
      manager_thread: () => ({}),
      transcript_head: () => ({}),
      inbox_thread: () => ({}),
      inbox_message: () => ({ words: "" }),
      task_record: () => ({}),
      comment_thread: () => ({}),
      page: () => ({}),
      revision: () => ({}),
    },
  });

  const kinds = Object.values(ENTITY_KIND);

  const read = Effect.fnUntraced(function* (scope: ViewportScope, named: string) {
    name = named;
    yield* engine.viewport({ ...scope, limit: 50 });
    yield* engine.viewport({ ...scope, limit: 50, after: { at: 1, id: "a" } });
    yield* engine.count(scope);
  });

  for (const kind of VIEWPORT_KINDS) {
    for (const [by, where] of Object.entries(VIEWPORTS[kind])) {
      yield* read({ kind, where }, `${kind}.${by}`);
    }
  }

  for (const scope of ACROSS_WORKSPACES) {
    yield* read(scope, `${scope.kind}.${scope.where.by}.across`);
  }

  const { turn, message: said } = VIEWPORTS;
  name = "turn.replaced";
  yield* store.replaceScope({
    scope: { kind: ENTITY_KIND.TURN, where: turn.transcript },
    rows: [],
    takenAt: 1n,
  });

  for (const where of [said.chat, said.thread, said.item]) {
    name = `message.${where.by}.replaced`;
    yield* store.replaceScope({
      scope: { kind: ENTITY_KIND.MESSAGE, where },
      rows: [SENT],
      takenAt: 1n,
    });
  }

  for (const kind of kinds) {
    name = `${kind}.keys`;
    yield* store.getByKeys(kind, ["a", "b"]);
    yield* store.commit([{ kind, upserts: [], deletes: ["a", "b"], takenAt: 1n }]);
  }

  name = "search.indexed";
  yield* engine.threadsSaying(["build", "ship"]);
  name = SHORT_SEARCH;
  yield* engine.threadsSaying(["ci", "ship"]);

  name = "cursor";
  yield* store.getCursor({ read: "turns", workspace: "w1" });

  return ran;
});

const MATCHED_BY_WORDS = /^SCAN inbox_messages_fts VIRTUAL TABLE INDEX \d+:M\d+$/;

const isSlow = (step: string) =>
  (step.includes("SCAN") && !MATCHED_BY_WORDS.test(step)) || step.includes("USE TEMP B-TREE");

describe("query plans", () => {
  const plansOf = (read: SyncedTables["read"]) =>
    Effect.gen(function* () {
      const written = Object.entries(QUERIES).flatMap(([family, queries]) =>
        Object.entries(queries).map(([name, sql]) => ({ name: `${family}.${name}`, sql })),
      );

      const stored = yield* storeQueries;

      return yield* Effect.promise(async () => {
        const plans: { readonly name: string; readonly steps: readonly string[] }[] = [];

        for (const { name, sql } of [...written, ...stored]) {
          const steps = await read(`EXPLAIN QUERY PLAN ${sql}`);
          plans.push({ name, steps: steps.map(({ detail }) => String(detail)) });
        }

        return plans;
      });
    });

  it.effect("every query but a short search searches an index, and none sorts", () =>
    Effect.gen(function* () {
      const { account } = yield* opened;
      const plans = yield* plansOf(account.read);

      expect(plans.filter(({ steps }) => steps.length === 0 || steps.some(isSlow))).toEqual([
        {
          name: SHORT_SEARCH,
          steps: ["SCAN inbox_messages USING INDEX idx_inbox_messages_thread"],
        },
      ]);
    }),
  );

  it.effect("a workspace's pinned tasks are read without walking its settled ones", () =>
    Effect.gen(function* () {
      const { account } = yield* opened;

      const read = (yield* plansOf(account.read)).filter(
        ({ name }) => name === "plan.open_or_pinned",
      );

      expect(read.length).toBeGreaterThan(0);
      expect(read.filter(({ steps }) => !steps.join("\n").includes("idx_tasks_ws_pinned"))).toEqual(
        [],
      );
    }),
  );

  it.effect("every index the schema makes serves a query", () =>
    Effect.gen(function* () {
      const { account } = yield* opened;
      const steps = (yield* plansOf(account.read)).flatMap((plan) => plan.steps).join("\n");

      const indexes = yield* Effect.promise(() =>
        account.read("SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%'"),
      );

      expect(indexes.length).toBeGreaterThan(0);
      expect(indexes.filter(({ name }) => !new RegExp(`\\b${name}\\b`).test(steps))).toEqual([]);
    }),
  );

  it.effect("the gate refuses a full scan, a sort, and a word index read without a match", () =>
    Effect.gen(function* () {
      const { account } = yield* opened;

      const slow = yield* Effect.promise(() =>
        Promise.all(
          [
            "SELECT payload FROM tasks",
            "SELECT payload FROM tasks WHERE workspace_id = ? ORDER BY number",
            "SELECT rowid FROM inbox_messages_fts",
          ].map(async (sql) =>
            (await account.read(`EXPLAIN QUERY PLAN ${sql}`)).some(({ detail }) =>
              isSlow(String(detail)),
            ),
          ),
        ),
      );

      expect(slow).toEqual([true, true, true]);
    }),
  );
});
