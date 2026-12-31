import { NodeFileSystem } from "@effect/platform-node";
import { it } from "@effect/vitest";
import type { PoolKindRows } from "@repo/host/pool-rows";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import {
  EVERY_SCOPE,
  INVALIDATION_SOURCE,
  type InvalidationBus,
  invalidationBus,
} from "@repo/sync";
import { inboxBadgeStore } from "@repo/sync/inbox-badge-store";
import {
  ENTITY_KIND,
  type EntityKind,
  type EntityRows,
  INBOX_MESSAGE_VIEWPORT,
  INBOX_SEARCH_SCOPE_ID,
  INBOX_THREAD_VIEWPORT,
  MESSAGE_VIEWPORT,
  type MessageColumns,
  PLAN_VIEWPORT,
  rowScopeId,
  TURN_VIEWPORT,
  UNSEQUENCED,
  type ViewportScope,
  viewportScopeId,
} from "@repo/sync/store-contract";
import {
  type ContractRows,
  contractWordsOf,
  storeContract,
} from "@repo/sync/testing/store-contract";
import { Effect } from "effect";
import { expect, expectTypeOf } from "vitest";
import { openAccountSqlite } from "./account-sqlite.js";
import { protectedOpen } from "./file-protection.js";
import { nodeOpenDatabaseAsync } from "./node-sqlite-stand-in.js";
import { sqliteQueryEngine, sqliteRowStore } from "./sqlite-row-store.js";

const KINDS: Readonly<Record<EntityKind, { readonly name: string }>> = {
  turn: { name: "turn" },
  message: { name: "message" },
  plan: { name: "plan" },
  agent: { name: "agent" },
  manager_thread: { name: "manager_thread" },
  transcript_head: { name: "transcript_head" },
  inbox_thread: { name: "inbox_thread" },
  inbox_message: { name: "inbox_message" },
};

const opened = Effect.gen(function* () {
  const root = yield* temporaryDirectoryScoped().pipe(Effect.provide(NodeFileSystem.layer));

  const database = yield* Effect.acquireRelease(
    Effect.promise(() =>
      openAccountSqlite(
        nodeOpenDatabaseAsync,
        protectedOpen(
          (paths) => paths.length,
          (work) => work(),
        ),
        `${root}/account.sqlite`,
      ),
    ),
    (account) => Effect.promise(account.close),
  );

  const heard: Parameters<InvalidationBus["emit"]>[0][] = [];

  const store = sqliteRowStore<ContractRows>({
    database,
    bus: { emit: (event) => heard.push(event) },
    kinds: KINDS,
    hostColumns: {
      turn: () => ({}),
      message: () => ({}),
      plan: ({ createdAt }) => ({ updated_at: createdAt }),
      agent: () => ({ kind: "coder" }),
      manager_thread: () => ({}),
      transcript_head: () => ({}),
      inbox_thread: () => ({}),
      inbox_message: (row) => ({ words: contractWordsOf(row) }),
    },
  });

  return { database, heard, store, engine: sqliteQueryEngine<ContractRows>(database) };
});

storeContract("account.sqlite", opened);

const turn = (id: string, text = "said") => ({ id, agentId: "a1", call: "own", seq: 1, text });

const message = (id: string, change: Partial<MessageColumns> = {}): MessageColumns => ({
  id,
  agentId: "a1",
  itemId: null,
  threadRoot: null,
  topLevel: true,
  seq: 1,
  clientKey: null,
  pinnedAt: null,
  ...change,
});

const chat = (agentId: string) =>
  viewportScopeId({ kind: ENTITY_KIND.MESSAGE, where: { by: MESSAGE_VIEWPORT.CHAT, agentId } });

const thread = (root: string) =>
  viewportScopeId({
    kind: ENTITY_KIND.MESSAGE,
    where: { by: MESSAGE_VIEWPORT.THREAD, agentId: "a1", root },
  });

it.effect("a write wakes the scopes its rows stood in and the ones they stand in now, alone", () =>
  Effect.gen(function* () {
    const { heard, store } = yield* opened;

    const wrote = (upserts: readonly MessageColumns[], deletes: readonly string[] = []) =>
      Effect.map(store.commit([{ kind: ENTITY_KIND.MESSAGE, upserts, deletes }]), () =>
        heard.splice(0),
      );

    const woken = (keys: readonly string[], ...scopes: readonly string[]) => [
      {
        kind: KINDS.message,
        scopes: new Set([...keys.map(rowScopeId), ...scopes]),
        keys,
        source: INVALIDATION_SOURCE.SYNC,
      },
    ];

    expect(yield* wrote([message("m1"), message("m2", { agentId: "a2" })])).toEqual(
      woken(["m1", "m2"], chat("a1"), chat("a2")),
    );
    expect(yield* wrote([message("m1", { threadRoot: "r1", topLevel: false })])).toEqual(
      woken(["m1"], chat("a1"), thread("r1")),
    );
    expect(yield* wrote([], ["m1", "m9"])).toEqual(woken(["m1"], thread("r1")));
    expect(yield* wrote([], ["m9"])).toEqual([]);
  }),
);

it.effect("a sent reply that lands as an ask's answer wakes the thread it was sent in", () =>
  Effect.gen(function* () {
    const { heard, store } = yield* opened;
    const kind = ENTITY_KIND.MESSAGE;
    const reply = { clientKey: "k1", threadRoot: "r1", topLevel: false };
    yield* store.commit([
      { kind, upserts: [message("k1", { ...reply, seq: UNSEQUENCED })], deletes: [] },
    ]);
    heard.length = 0;
    yield* store.commit([
      { kind, upserts: [message("m1", { ...reply, itemId: "i1" })], deletes: [] },
    ]);

    const item = viewportScopeId({ kind, where: { by: MESSAGE_VIEWPORT.ITEM, itemId: "i1" } });

    expect(heard).toEqual([
      {
        kind: KINDS.message,
        scopes: new Set([rowScopeId("k1"), rowScopeId("m1"), thread("r1"), item]),
        keys: expect.arrayContaining(["k1", "m1"]),
        source: INVALIDATION_SOURCE.SYNC,
      },
    ]);
  }),
);

it.effect("a scope replaced wakes the other scopes of the rows it lost", () =>
  Effect.gen(function* () {
    const { heard, store } = yield* opened;
    yield* store.commit([
      { kind: ENTITY_KIND.MESSAGE, upserts: [message("m1", { threadRoot: "r1" })], deletes: [] },
    ]);
    heard.length = 0;
    yield* store.replaceScope({
      scope: { kind: ENTITY_KIND.MESSAGE, where: { by: MESSAGE_VIEWPORT.CHAT, agentId: "a1" } },
      rows: [message("m2")],
    });

    expect(heard).toEqual([
      {
        kind: KINDS.message,
        scopes: new Set([rowScopeId("m1"), rowScopeId("m2"), chat("a1"), thread("r1")]),
        keys: expect.arrayContaining(["m1", "m2"]),
        source: INVALIDATION_SOURCE.SYNC,
      },
    ]);
  }),
);

it.effect("a plan that settles wakes the open plans it left, and a reset wakes every scope", () =>
  Effect.gen(function* () {
    const { heard, store } = yield* opened;

    const plan = { id: "p1", workspaceId: "w1", status: "todo", createdAt: 1 };

    const open = viewportScopeId({
      kind: ENTITY_KIND.PLAN,
      where: { by: PLAN_VIEWPORT.OPEN, workspaceId: "w1" },
    });

    yield* store.commit([{ kind: ENTITY_KIND.PLAN, upserts: [plan], deletes: [] }]);
    heard.length = 0;
    yield* store.commit([
      { kind: ENTITY_KIND.PLAN, upserts: [{ ...plan, status: "done" }], deletes: [] },
    ]);
    expect(heard.splice(0).map(({ scopes }) => scopes)).toEqual([
      new Set([rowScopeId("p1"), open]),
    ]);

    yield* store.reset;
    expect(heard.map(({ kind, scopes }) => ({ kind, scopes }))).toEqual(
      Object.values(KINDS).map((kind) => ({ kind, scopes: EVERY_SCOPE })),
    );
  }),
);

it.effect("an Inbox thread that stops needing attention wakes the badge, which counts again", () =>
  Effect.gen(function* () {
    const { heard, store, engine } = yield* opened;
    const kind = ENTITY_KIND.INBOX_THREAD;
    const row = { id: "i1", agentId: "a1", taskId: "p1", status: "answered", updatedAt: 1 };
    yield* store.commit([{ kind, upserts: [{ ...row, unread: true }], deletes: [] }]);
    const bus = invalidationBus();

    const badge = yield* inboxBadgeStore({
      engine,
      invalidations: bus,
      inboxThread: KINDS.inbox_thread,
      onFailure: Effect.die,
    });

    const told = () =>
      Effect.callback<number | undefined>((resume) => {
        const stop = badge.subscribe(() => resume(Effect.succeed(badge.read())));

        return Effect.sync(stop);
      });

    expect(badge.read() ?? (yield* told())).toBe(1);
    heard.length = 0;
    yield* store.commit([{ kind, upserts: [{ ...row, unread: false }], deletes: [] }]);

    const scope = (where: ViewportScope<typeof kind>["where"]) => viewportScopeId({ kind, where });

    expect(heard.map(({ scopes }) => scopes)).toEqual([
      new Set([
        rowScopeId("i1"),
        scope({ by: INBOX_THREAD_VIEWPORT.ATTENTION }),
        scope({ by: INBOX_THREAD_VIEWPORT.WHOLE }),
        scope({ by: INBOX_THREAD_VIEWPORT.AGENT, agentId: "a1" }),
        scope({ by: INBOX_THREAD_VIEWPORT.TASK, taskId: "p1" }),
      ]),
    ]);

    for (const event of heard.splice(0)) bus.emit(event);
    expect(yield* told()).toBe(0);

    yield* store.commit([{ kind, upserts: [{ ...row, updatedAt: 2 }], deletes: [] }]);
    expect(heard[0]?.scopes).not.toContain(scope({ by: INBOX_THREAD_VIEWPORT.ATTENTION }));
  }),
);

it.effect("an Inbox message written wakes its thread and the search", () =>
  Effect.gen(function* () {
    const { heard, store } = yield* opened;
    const kind = ENTITY_KIND.INBOX_MESSAGE;
    const row = { id: "m1", threadId: "i1", createdAt: 1, text: "said" };
    yield* store.commit([{ kind, upserts: [row], deletes: [] }]);
    const thread = { by: INBOX_MESSAGE_VIEWPORT.THREAD, threadId: "i1" } as const;

    expect(heard.map(({ scopes }) => scopes)).toEqual([
      new Set([rowScopeId("m1"), viewportScopeId({ kind, where: thread }), INBOX_SEARCH_SCOPE_ID]),
    ]);
  }),
);

it("takes the Inbox rows the host holds", () => {
  expectTypeOf<PoolKindRows["inboxThread"]>().toExtend<EntityRows["inbox_thread"]>();
  expectTypeOf<PoolKindRows["inboxMessage"]>().toExtend<EntityRows["inbox_message"]>();
});

it.effect("marks past 2^53 stay apart, for an upsert and a delete", () =>
  Effect.gen(function* () {
    const { store } = yield* opened;
    const older = 2n ** 53n;
    const newer = older + 1n;
    const kind = ENTITY_KIND.TURN;
    yield* store.commit([{ kind, upserts: [turn("t1", "newer")], deletes: [], takenAt: newer }]);
    yield* store.commit([{ kind, upserts: [turn("t1", "older")], deletes: [], takenAt: older }]);
    yield* store.commit([{ kind, upserts: [], deletes: ["t1"], takenAt: older }]);
    expect(yield* store.getByKeys(kind, ["t1"])).toEqual(new Map([["t1", turn("t1", "newer")]]));
  }),
);

it.effect(
  "a commit lands in the background, and one that fails keeps nothing and wakes no one",
  () =>
    Effect.gen(function* () {
      const { database, heard, store, engine } = yield* opened;
      const kind = ENTITY_KIND.TURN;
      yield* Effect.promise(database.park);
      yield* store.commit([{ kind, upserts: [turn("t1")], deletes: [] }]);
      yield* Effect.promise(database.resume);
      expect(heard.splice(0)).toHaveLength(1);

      const failed = yield* Effect.flip(
        store.commit([
          { kind, upserts: [turn("t2"), { ...turn("t3"), seq: Number.NaN }], deletes: [] },
        ]),
      );

      const page = yield* engine.viewport({
        kind,
        where: { by: TURN_VIEWPORT.TRANSCRIPT, agentId: "a1", call: "own" },
        limit: 5,
      });

      expect({ tag: failed._tag, heard, rows: page.rows }).toEqual({
        tag: "AccountSqliteFailed",
        heard: [],
        rows: [turn("t1")],
      });
    }),
);
