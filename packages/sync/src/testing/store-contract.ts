import { it } from "@effect/vitest";
import { Effect, type Scope } from "effect";
import { describe, expect } from "vitest";
import { mergeViewportOverlay, type StandingWrite } from "../merge-viewport-overlay.js";
import {
  AGENT_VIEWPORT,
  type AgentColumns,
  COMMENT_THREAD_VIEWPORT,
  type CommentThreadColumns,
  ENTITY_KIND,
  type EntityRows,
  type EntityWriteBatch,
  INBOX_MESSAGE_VIEWPORT,
  INBOX_THREAD_VIEWPORT,
  type InboxMessageColumns,
  type InboxThreadColumns,
  MANAGER_THREAD_VIEWPORT,
  MESSAGE_VIEWPORT,
  type MessageColumns,
  PAGE_VIEWPORT,
  type PageColumns,
  PLAN_VIEWPORT,
  type PlanColumns,
  type QueryEngine,
  type RowStore,
  TURN_VIEWPORT,
  type TurnColumns,
  UNSEQUENCED,
  type ViewportCursor,
  type ViewportKind,
  type ViewportQuery,
  type ViewportResult,
  viewportPredicate,
  viewportSort,
} from "../store-contract.js";

type ContractTurn = TurnColumns & { readonly text: string };

type ContractInboxMessage = InboxMessageColumns & { readonly text: string };

export interface ContractRows extends EntityRows {
  readonly turn: ContractTurn;
  readonly inbox_message: ContractInboxMessage;
}

export function contractWordsOf({ text }: ContractInboxMessage): string {
  return text.toLowerCase();
}

export interface StoreSubject {
  readonly store: RowStore<ContractRows, unknown>;
  readonly engine: QueryEngine<ContractRows, unknown>;
}

const TRANSCRIPT = {
  kind: ENTITY_KIND.TURN,
  where: { by: TURN_VIEWPORT.TRANSCRIPT, agentId: "a1", call: "own" },
} as const;

const PAGE = { ...TRANSCRIPT, limit: 3 };

const CURSOR = { read: "turns", workspace: "w1", value: "7" };

function turn(seq: number, change: Partial<ContractTurn> = {}): ContractTurn {
  return { id: `t${seq}`, agentId: "a1", call: "own", seq, text: "said", ...change };
}

function message(id: string, change: Partial<MessageColumns>): MessageColumns {
  return {
    id,
    agentId: "a1",
    itemId: null,
    chatId: null,
    threadRoot: null,
    topLevel: true,
    seq: 1,
    clientKey: null,
    pinnedAt: null,
    ...change,
  };
}

function plan(id: string, change: Partial<PlanColumns>): PlanColumns {
  return { id, workspaceId: "w1", status: "todo", createdAt: 1, updatedAt: 1, ...change };
}

function agent(id: string, change: Partial<AgentColumns>): AgentColumns {
  return {
    id,
    workspaceId: "w1",
    taskId: null,
    archivedAt: null,
    createdAt: 1,
    starterId: "u1",
    ...change,
  };
}

function commentThread(id: string, change: Partial<CommentThreadColumns>): CommentThreadColumns {
  return { id, taskId: "p1", createdAt: 1, ...change };
}

function page(id: string, change: Partial<PageColumns>): PageColumns {
  return { id, at: 1, ...change };
}

function inboxThread(id: string, change: Partial<InboxThreadColumns>): InboxThreadColumns {
  return { id, agentId: "a1", taskId: null, status: "closed", updatedAt: 1, ...change };
}

function inboxMessage(
  id: string,
  text: string,
  change: Partial<InboxMessageColumns> = {},
): ContractInboxMessage {
  return { id, threadId: "i1", createdAt: 1, text, ...change };
}

const idsOf = (rows: readonly { readonly id: string }[]) => rows.map((row) => row.id);

const upserted = (
  upserts: readonly ContractTurn[],
  takenAt?: bigint,
): EntityWriteBatch<ContractRows> => ({
  kind: ENTITY_KIND.TURN,
  upserts,
  deletes: [],
  takenAt,
});

const deleted = (deletes: readonly string[], takenAt?: bigint): EntityWriteBatch<ContractRows> => ({
  kind: ENTITY_KIND.TURN,
  upserts: [],
  deletes,
  takenAt,
});

const pagesOf = <Kind extends ViewportKind>(
  engine: StoreSubject["engine"],
  query: ViewportQuery<Kind>,
) =>
  Effect.gen(function* () {
    const pages: (readonly string[])[] = [];
    let after: ViewportCursor | undefined;

    do {
      const page = yield* engine.viewport({ ...query, after });
      pages.push(idsOf(page.rows));
      after = page.nextCursor;
    } while (after !== undefined);

    return pages;
  });

const overlaid = (
  page: ViewportResult<ContractTurn>,
  writes: readonly StandingWrite<ContractTurn>[],
  query: ViewportQuery<typeof ENTITY_KIND.TURN> = PAGE,
) => mergeViewportOverlay(page, writes, viewportPredicate(query), viewportSort(query.kind));

const made = (row: ContractTurn): StandingWrite<ContractTurn> => ({
  key: row.id,
  draw: (held) => held ?? row,
});

const changed = (
  key: string,
  change: Partial<ContractTurn>,
  base?: ContractTurn,
): StandingWrite<ContractTurn> => ({
  key,
  draw: (held) => {
    const row = held ?? base;

    return row === undefined ? undefined : { ...row, ...change };
  },
});

const removed = (key: string): StandingWrite<ContractTurn> => ({ key, draw: () => undefined });

export function storeContract<SubjectFailure>(
  backend: string,
  subject: Effect.Effect<StoreSubject, SubjectFailure, Scope.Scope>,
): void {
  const verify = (
    name: string,
    check: (subject: StoreSubject) => Effect.Effect<void, unknown, Scope.Scope>,
  ) => it.effect(name, () => Effect.scoped(Effect.flatMap(subject, check)));

  describe(`row store: ${backend}`, () => {
    verify("reads back the rows asked for by key, leaving out the keys it does not hold", (kept) =>
      Effect.gen(function* () {
        yield* kept.store.commit([upserted([turn(1), turn(2)])]);

        expect(yield* kept.store.getByKeys(ENTITY_KIND.TURN, ["t2", "t9"])).toEqual(
          new Map([["t2", turn(2)]]),
        );

        expect(yield* kept.store.getByKeys(ENTITY_KIND.MESSAGE, ["t2"])).toEqual(new Map());
      }),
    );

    verify("keeps a row over an answer taken before it, and takes one as new or newer", (kept) =>
      Effect.gen(function* () {
        const textAfter = (text: string, takenAt?: bigint) =>
          Effect.gen(function* () {
            yield* kept.store.commit([upserted([turn(1, { text })], takenAt)]);
            const held = yield* kept.store.getByKeys(ENTITY_KIND.TURN, ["t1"]);

            return held.get("t1")?.text;
          });

        expect(yield* textAfter("first", 5n)).toBe("first");
        expect(yield* textAfter("stale", 4n)).toBe("first");
        expect(yield* textAfter("as new", 5n)).toBe("as new");
        expect(yield* textAfter("untimed")).toBe("untimed");
        expect(yield* textAfter("stale again", 4n)).toBe("untimed");
        expect(yield* textAfter("newer", 6n)).toBe("newer");
      }),
    );

    verify("deletes the rows gone, except one taken after the answer naming it", (kept) =>
      Effect.gen(function* () {
        yield* kept.store.commit([upserted([turn(1)], 5n), upserted([turn(2), turn(3)], 7n)]);
        yield* kept.store.commit([deleted(["t1", "t2", "t9"], 6n)]);
        expect(idsOf((yield* kept.engine.viewport(PAGE)).rows)).toEqual(["t3", "t2"]);

        yield* kept.store.commit([deleted(["t2"])]);
        expect(idsOf((yield* kept.engine.viewport(PAGE)).rows)).toEqual(["t3"]);
      }),
    );

    verify(
      "deletes a row one batch both upserts and deletes, and applies batches in order",
      (kept) =>
        Effect.gen(function* () {
          yield* kept.store.commit([{ ...upserted([turn(1), turn(2)]), deletes: ["t1"] }]);
          expect(idsOf((yield* kept.engine.viewport(PAGE)).rows)).toEqual(["t2"]);

          yield* kept.store.commit([deleted(["t2"]), upserted([turn(2, { text: "again" })])]);
          expect((yield* kept.engine.viewport(PAGE)).rows).toEqual([turn(2, { text: "again" })]);
        }),
    );

    verify("replaces the rows of one scope, leaving other scopes and newer rows", (kept) =>
      Effect.gen(function* () {
        const elsewhere = turn(9, { agentId: "a2" });
        yield* kept.store.commit([
          upserted([turn(1), turn(2), elsewhere], 5n),
          upserted([turn(3)], 7n),
        ]);
        yield* kept.store.replaceScope({
          scope: TRANSCRIPT,
          rows: [turn(2, { text: "replaced" }), turn(4)],
          takenAt: 6n,
          cursor: CURSOR,
        });

        expect((yield* kept.engine.viewport(PAGE)).rows).toEqual([
          turn(4),
          turn(3),
          turn(2, { text: "replaced" }),
        ]);
        expect((yield* kept.store.getByKeys(ENTITY_KIND.TURN, ["t9"])).get("t9")).toEqual(
          elsewhere,
        );
        expect(yield* kept.store.getCursor(CURSOR)).toBe("7");
      }),
    );

    verify("drops a sent message once the message it lands as is held, and no other", (kept) =>
      Effect.gen(function* () {
        const { store } = kept;
        const kind = ENTITY_KIND.MESSAGE;

        const sent = (id: string, change: Partial<MessageColumns> = {}) =>
          message(id, { seq: UNSEQUENCED, clientKey: id, threadRoot: "r1", ...change });

        const landed = (clientKey: string, change: Partial<MessageColumns> = {}) =>
          message(`${clientKey}-landed`, { seq: 5, clientKey, threadRoot: "r1", ...change });

        const wrote = (...upserts: readonly MessageColumns[]) =>
          store.commit([{ kind, upserts, deletes: [] }]);

        const heldOf = (...keys: readonly string[]) =>
          Effect.map(store.getByKeys(kind, keys), (rows) => [...rows.keys()].sort());

        yield* wrote(sent("reply"), sent("in-item", { itemId: "i1" }), sent("other-agent"));
        yield* wrote(sent("unkeyed", { clientKey: null }), sent("waiting"));
        yield* wrote(
          landed("reply", { itemId: "i1" }),
          landed("in-item", { itemId: "i2" }),
          landed("other-agent", { agentId: "a2" }),
          landed("unkeyed", { clientKey: null }),
        );

        expect(yield* heldOf("reply", "in-item", "other-agent", "unkeyed", "waiting")).toEqual([
          "in-item",
          "other-agent",
          "unkeyed",
          "waiting",
        ]);

        yield* wrote(landed("in-item", { itemId: "i1" }));
        expect(yield* heldOf("in-item", "in-item-landed")).toEqual(["in-item-landed"]);

        yield* wrote(sent("reply"));
        expect(yield* heldOf("reply", "reply-landed")).toEqual(["reply-landed"]);

        yield* wrote(sent("same-id"));
        yield* wrote({ ...sent("same-id"), seq: 6 });
        expect(yield* heldOf("same-id")).toEqual(["same-id"]);
      }),
    );

    verify("replaces a scope's messages, leaving the sent ones that have not landed", (kept) =>
      Effect.gen(function* () {
        const { store, engine } = kept;
        const kind = ENTITY_KIND.MESSAGE;
        const scope = { kind, where: { by: MESSAGE_VIEWPORT.CHAT, agentId: "a1" } } as const;
        const sent = (id: string) => message(id, { seq: UNSEQUENCED, clientKey: id });
        yield* store.commit([
          { kind, upserts: [message("gone", {}), sent("landing"), sent("waiting")], deletes: [] },
        ]);
        yield* store.replaceScope({
          scope,
          rows: [message("landed", { seq: 2, clientKey: "landing" })],
        });

        expect(idsOf((yield* engine.viewport({ ...scope, limit: 5 })).rows)).toEqual([
          "waiting",
          "landed",
        ]);
      }),
    );

    verify("keeps a transcript's head by its agent", (kept) =>
      Effect.gen(function* () {
        const kind = ENTITY_KIND.TRANSCRIPT_HEAD;
        yield* kept.store.commit([{ kind, upserts: [{ id: "a1" }, { id: "a2" }], deletes: [] }]);
        yield* kept.store.commit([{ kind, upserts: [], deletes: ["a2"] }]);

        expect(yield* kept.store.getByKeys(kind, ["a1", "a2"])).toEqual(
          new Map([["a1", { id: "a1" }]]),
        );
      }),
    );

    verify("keeps a task's record and its revisions by the task's id", (kept) =>
      Effect.gen(function* () {
        for (const kind of [ENTITY_KIND.TASK_RECORD, ENTITY_KIND.REVISION] as const) {
          yield* kept.store.commit([{ kind, upserts: [{ id: "p1" }, { id: "p2" }], deletes: [] }]);
          yield* kept.store.commit([{ kind, upserts: [], deletes: ["p2"] }]);

          expect(yield* kept.store.getByKeys(kind, ["p1", "p2"])).toEqual(
            new Map([["p1", { id: "p1" }]]),
          );
        }
      }),
    );

    verify("empties a scope whose whole answer holds no row", (kept) =>
      Effect.gen(function* () {
        yield* kept.store.commit([upserted([turn(1)], 5n)]);
        yield* kept.store.replaceScope({ scope: TRANSCRIPT, rows: [], takenAt: 6n });

        expect(yield* kept.engine.viewport(PAGE)).toEqual({
          rows: [],
          hasMore: false,
          nextCursor: undefined,
        });
      }),
    );

    verify("keeps a cursor by its read and workspace, and resets rows and cursors", (kept) =>
      Effect.gen(function* () {
        yield* kept.store.commit([{ ...upserted([turn(1)], 5n), cursor: CURSOR }]);
        yield* kept.store.commit([
          { ...upserted([]), cursor: { ...CURSOR, workspace: undefined, value: "8" } },
        ]);
        expect(yield* kept.store.getCursor(CURSOR)).toBe("7");
        expect(yield* kept.store.getCursor({ ...CURSOR, workspace: undefined })).toBe("8");
        expect(yield* kept.store.getCursor({ ...CURSOR, workspace: "w2" })).toBeUndefined();

        yield* kept.store.reset;
        expect(yield* kept.store.getCursor(CURSOR)).toBeUndefined();
        expect(yield* kept.store.getByKeys(ENTITY_KIND.TURN, ["t1"])).toEqual(new Map());

        yield* kept.store.commit([upserted([turn(1)], 1n)]);
        expect(idsOf((yield* kept.engine.viewport(PAGE)).rows)).toEqual(["t1"]);
      }),
    );
  });

  describe(`query engine: ${backend}`, () => {
    verify("pages through rows, those placed alike among them, once each and in order", (kept) =>
      Effect.gen(function* () {
        const alike = ["b", "d", "a", "c"].map((id) => turn(5, { id }));
        yield* kept.store.commit([upserted([turn(1), ...alike, turn(6)])]);

        expect(yield* pagesOf(kept.engine, { ...PAGE, limit: 2 })).toEqual([
          ["t6", "d"],
          ["c", "b"],
          ["a", "t1"],
        ]);
      }),
    );

    verify("keeps the next page as it was when rows land or leave above it", (kept) =>
      Effect.gen(function* () {
        yield* kept.store.commit([upserted([1, 2, 3, 4, 5].map((seq) => turn(seq)))]);
        const first = yield* kept.engine.viewport({ ...PAGE, limit: 2 });
        expect(first).toEqual({
          rows: [turn(5), turn(4)],
          hasMore: true,
          nextCursor: { at: 4, id: "t4" },
        });

        yield* kept.store.commit([{ ...upserted([turn(6), turn(7)]), deletes: ["t4"] }]);
        const next = yield* kept.engine.viewport({ ...PAGE, limit: 2, after: first.nextCursor });
        expect(idsOf(next.rows)).toEqual(["t3", "t2"]);
      }),
    );

    verify("draws a chat, a thread, and an item each from its own messages", (kept) =>
      Effect.gen(function* () {
        const { store, engine } = kept;
        yield* store.commit([
          {
            kind: ENTITY_KIND.MESSAGE,
            upserts: [
              message("top", { seq: 1 }),
              message("reply", { seq: 2, threadRoot: "r1", topLevel: false }),
              message("broadcast", { seq: 3, threadRoot: "r1" }),
              message("other-thread", { seq: 4, threadRoot: "r2", topLevel: false }),
              message("item", { seq: 5, agentId: null, itemId: "i1", topLevel: false }),
              message("other-agent", { seq: 6, agentId: "a2", threadRoot: "r1" }),
            ],
            deletes: [],
          },
        ]);

        const pages = (where: ViewportQuery<typeof ENTITY_KIND.MESSAGE>["where"]) =>
          pagesOf(engine, { kind: ENTITY_KIND.MESSAGE, where, limit: 10 });

        expect(yield* pages({ by: MESSAGE_VIEWPORT.CHAT, agentId: "a1" })).toEqual([
          ["broadcast", "top"],
        ]);
        expect(yield* pages({ by: MESSAGE_VIEWPORT.THREAD, agentId: "a1", root: "r1" })).toEqual([
          ["broadcast", "reply"],
        ]);
        expect(yield* pages({ by: MESSAGE_VIEWPORT.ITEM, itemId: "i1" })).toEqual([["item"]]);
      }),
    );

    verify("draws a thread's root, an agent's asks, and the unsent Inbox replies", (kept) =>
      Effect.gen(function* () {
        const { store, engine } = kept;
        const kind = ENTITY_KIND.MESSAGE;
        const asked = { itemId: "i1", item: { agentId: "a1" } };
        const unsent = { seq: UNSEQUENCED, agentId: null };
        yield* store.commit([
          {
            kind,
            upserts: [
              message("root", { seq: 1, chatId: "r1" }),
              message("reply", { seq: 2, chatId: "c2", threadRoot: "r1" }),
              message("other-agent", { seq: 3, agentId: "a2", chatId: "r1" }),
              message("ask", { ...asked, seq: 4, agentId: null }),
              message("other-ask", { ...asked, seq: 5, item: { agentId: "a2" } }),
              message("unsent", { ...unsent, itemId: "i1" }),
              message("unsent-too", { ...unsent, itemId: "i2" }),
              message("unsent-chat", { ...unsent, agentId: "a1" }),
            ],
            deletes: [],
          },
        ]);

        const pages = (where: ViewportQuery<typeof kind>["where"]) =>
          pagesOf(engine, { kind, where, limit: 1 });

        expect(yield* pages({ by: MESSAGE_VIEWPORT.ROOT, agentId: "a1", root: "r1" })).toEqual([
          ["root"],
        ]);
        expect(yield* pages({ by: MESSAGE_VIEWPORT.ASKED, agentId: "a1" })).toEqual([["ask"]]);
        expect(yield* pages({ by: MESSAGE_VIEWPORT.UNSENT })).toEqual([["unsent-too"], ["unsent"]]);
      }),
    );

    verify("draws an agent's pinned messages, replies too, newest first", (kept) =>
      Effect.gen(function* () {
        const { store, engine } = kept;
        const kind = ENTITY_KIND.MESSAGE;
        yield* store.commit([
          {
            kind,
            upserts: [
              message("pinned", { seq: 1, pinnedAt: 9 }),
              message("reply", { seq: 2, pinnedAt: 8, threadRoot: "r1", topLevel: false }),
              message("unpinned", { seq: 3 }),
              message("elsewhere", { seq: 4, pinnedAt: 7, agentId: "a2" }),
            ],
            deletes: [],
          },
        ]);

        const where = { by: MESSAGE_VIEWPORT.PINNED, agentId: "a1" } as const;
        expect(yield* pagesOf(engine, { kind, where, limit: 1 })).toEqual([["reply"], ["pinned"]]);
      }),
    );

    verify("draws every manager thread and one agent's, the latest written first", (kept) =>
      Effect.gen(function* () {
        const { store, engine } = kept;
        const kind = ENTITY_KIND.MANAGER_THREAD;
        yield* store.commit([
          {
            kind,
            upserts: [
              { id: "old", agentId: "a1", latestSeq: 1 },
              { id: "new", agentId: "a1", latestSeq: 3 },
              { id: "elsewhere", agentId: "a2", latestSeq: 2 },
            ],
            deletes: [],
          },
        ]);

        const pages = (where: ViewportQuery<typeof kind>["where"]) =>
          pagesOf(engine, { kind, where, limit: 2 });

        expect(yield* pages({ by: MANAGER_THREAD_VIEWPORT.WHOLE })).toEqual([
          ["new", "elsewhere"],
          ["old"],
        ]);
        expect(yield* pages({ by: MANAGER_THREAD_VIEWPORT.AGENT, agentId: "a1" })).toEqual([
          ["new", "old"],
        ]);
      }),
    );

    verify(
      "draws and counts the Inbox threads needing attention, all, an agent's, a task's",
      (kept) =>
        Effect.gen(function* () {
          const { store, engine } = kept;
          const kind = ENTITY_KIND.INBOX_THREAD;
          yield* store.commit([
            {
              kind,
              upserts: [
                inboxThread("open", { updatedAt: 1, status: "open" }),
                inboxThread("unread", { updatedAt: 2, unread: true, taskId: "p1" }),
                inboxThread("remind", { updatedAt: 3, remindAt: 9, agentId: "a2" }),
                inboxThread("read", { updatedAt: 4, unread: false, taskId: "p1" }),
                inboxThread("answered", { updatedAt: 5, status: "answered", agentId: "a2" }),
              ],
              deletes: [],
            },
          ]);

          const drawn = (where: ViewportQuery<typeof kind>["where"]) =>
            Effect.all([pagesOf(engine, { kind, where, limit: 2 }), engine.count({ kind, where })]);

          expect(yield* drawn({ by: INBOX_THREAD_VIEWPORT.ATTENTION })).toEqual([
            [["remind", "unread"], ["open"]],
            3,
          ]);
          expect(yield* drawn({ by: INBOX_THREAD_VIEWPORT.WHOLE })).toEqual([
            [["answered", "read"], ["remind", "unread"], ["open"]],
            5,
          ]);
          expect(yield* drawn({ by: INBOX_THREAD_VIEWPORT.AGENT, agentId: "a2" })).toEqual([
            [["answered", "remind"]],
            2,
          ]);
          expect(yield* drawn({ by: INBOX_THREAD_VIEWPORT.TASK, taskId: "p1" })).toEqual([
            [["read", "unread"]],
            2,
          ]);
        }),
    );

    verify("pages an Inbox thread's messages from the newest back", (kept) =>
      Effect.gen(function* () {
        const { store, engine } = kept;
        const kind = ENTITY_KIND.INBOX_MESSAGE;
        yield* store.commit([
          {
            kind,
            upserts: [
              inboxMessage("m1", "first", { createdAt: 1 }),
              inboxMessage("m2", "alike", { createdAt: 2 }),
              inboxMessage("m3", "alike", { createdAt: 2 }),
              inboxMessage("m4", "elsewhere", { createdAt: 3, threadId: "i2" }),
            ],
            deletes: [],
          },
        ]);

        const where = { by: INBOX_MESSAGE_VIEWPORT.THREAD, threadId: "i1" } as const;
        expect(yield* pagesOf(engine, { kind, where, limit: 2 })).toEqual([["m3", "m2"], ["m1"]]);
      }),
    );

    verify("finds the threads saying any token, of any length, and which each says", (kept) =>
      Effect.gen(function* () {
        const { store, engine } = kept;
        const kind = ENTITY_KIND.INBOX_MESSAGE;
        const saying = (...tokens: readonly string[]) => engine.threadsSaying(tokens);
        yield* store.commit([
          {
            kind,
            upserts: [
              inboxMessage("m1", "Ship the build"),
              inboxMessage("m2", 'Then "tag" v2', { createdAt: 2 }),
              inboxMessage("m3", "Hold: 100% of CI 🚀🎉 is_red", { threadId: "i2" }),
              inboxMessage("m4", "日本語", { threadId: "i3" }),
            ],
            deletes: [],
          },
        ]);

        expect(yield* saying("build", "tag", "gone")).toEqual(new Map([["i1", ["build", "tag"]]]));
        expect(yield* saying("uil", "hold")).toEqual(
          new Map([
            ["i1", ["uil"]],
            ["i2", ["hold"]],
          ]),
        );
        expect(yield* saying("v2")).toEqual(new Map([["i1", ["v2"]]]));
        expect(yield* saying("v", "ship", "ci")).toEqual(
          new Map([
            ["i1", ["v", "ship"]],
            ["i2", ["ci"]],
          ]),
        );
        expect(yield* saying("🚀🎉")).toEqual(new Map([["i2", ["🚀🎉"]]]));
        expect(yield* saying("日本")).toEqual(new Map([["i3", ["日本"]]]));
        expect(yield* saying('"tag')).toEqual(new Map([["i1", ['"tag']]]));
        expect(yield* saying("100%", "s_r")).toEqual(new Map([["i2", ["100%", "s_r"]]]));
        expect(yield* saying("the or", "h*d")).toEqual(new Map());
        expect(yield* saying()).toEqual(new Map());

        yield* store.commit([{ kind, upserts: [inboxMessage("m1", "Hold it")], deletes: ["m3"] }]);
        expect(yield* saying("build")).toEqual(new Map());
        expect(yield* saying("hold")).toEqual(new Map([["i1", ["hold"]]]));
      }),
    );

    verify("draws a workspace's open plans and a plan's children, newest first", (kept) =>
      Effect.gen(function* () {
        const { store, engine } = kept;
        yield* store.commit([
          {
            kind: ENTITY_KIND.PLAN,
            upserts: [
              plan("todo", { createdAt: 1, parentTaskId: null }),
              plan("working", { createdAt: 2, status: "in-progress", parentTaskId: "p1" }),
              plan("done", { createdAt: 3, status: "done", parentTaskId: "p1" }),
              plan("canceled", { createdAt: 4, status: "canceled" }),
              plan("elsewhere", { createdAt: 5, workspaceId: "w2" }),
            ],
            deletes: [],
          },
        ]);

        const pages = (where: ViewportQuery<typeof ENTITY_KIND.PLAN>["where"]) =>
          pagesOf(engine, { kind: ENTITY_KIND.PLAN, where, limit: 1 });

        expect(yield* pages({ by: PLAN_VIEWPORT.OPEN, workspaceId: "w1" })).toEqual([
          ["working"],
          ["todo"],
        ]);
        expect(yield* pages({ by: PLAN_VIEWPORT.CHILDREN, parentTaskId: "p1" })).toEqual([
          ["done"],
          ["working"],
        ]);
      }),
    );

    verify(
      "draws a workspace's pinned plans, settled ones too, which its open plans leave out",
      (kept) =>
        Effect.gen(function* () {
          const { store, engine } = kept;
          yield* store.commit([
            {
              kind: ENTITY_KIND.PLAN,
              upserts: [
                plan("pinned", { createdAt: 1, pinnedAt: 9 }),
                plan("pinned-done", { createdAt: 2, pinnedAt: 8, status: "done" }),
                plan("unpinned", { createdAt: 3, pinnedAt: null }),
                plan("elsewhere", { createdAt: 4, pinnedAt: 7, workspaceId: "w2" }),
              ],
              deletes: [],
            },
          ]);

          const pages = (where: ViewportQuery<typeof ENTITY_KIND.PLAN>["where"]) =>
            pagesOf(engine, { kind: ENTITY_KIND.PLAN, where, limit: 1 });

          expect(yield* pages({ by: PLAN_VIEWPORT.PINNED, workspaceId: "w1" })).toEqual([
            ["pinned-done"],
            ["pinned"],
          ]);
          expect(yield* pages({ by: PLAN_VIEWPORT.OPEN, workspaceId: "w1" })).toEqual([
            ["unpinned"],
            ["pinned"],
          ]);
        }),
    );

    verify("draws a workspace's unarchived agents and a task's agents, oldest first", (kept) =>
      Effect.gen(function* () {
        const { store, engine } = kept;
        yield* store.commit([
          {
            kind: ENTITY_KIND.AGENT,
            upserts: [
              agent("b", { createdAt: 2, taskId: "p1" }),
              agent("a", { createdAt: 2 }),
              agent("archived", { createdAt: 1, archivedAt: 9, taskId: "p1" }),
              agent("elsewhere", { workspaceId: "w2" }),
            ],
            deletes: [],
          },
        ]);

        const pages = (where: ViewportQuery<typeof ENTITY_KIND.AGENT>["where"]) =>
          pagesOf(engine, { kind: ENTITY_KIND.AGENT, where, limit: 1 });

        expect(yield* pages({ by: AGENT_VIEWPORT.WORKSPACE, workspaceId: "w1" })).toEqual([
          ["a"],
          ["b"],
        ]);
        expect(yield* pages({ by: AGENT_VIEWPORT.TASK, taskId: "p1" })).toEqual([
          ["archived"],
          ["b"],
        ]);
      }),
    );

    verify("pages plans two ways into a viewport once each, and counts them once", (kept) =>
      Effect.gen(function* () {
        const { store, engine } = kept;
        const kind = ENTITY_KIND.PLAN;
        yield* store.commit([
          {
            kind,
            upserts: [
              plan("owned", { createdAt: 1, ownerId: "u1", assigneeId: null }),
              plan("assigned", { createdAt: 2, ownerId: "u2", assigneeId: "u1" }),
              plan("both", { createdAt: 3, ownerId: "u1", assigneeId: "u1", workspaceId: "w2" }),
              plan("given", { createdAt: 4, ownerId: "u1", assigneeId: "u2" }),
              plan("neither", { createdAt: 5, ownerId: "u2" }),
            ],
            deletes: [],
          },
        ]);

        const drawn = (workspaceId: string | undefined) => {
          const where = { by: PLAN_VIEWPORT.PERSON, userId: "u1", workspaceId } as const;

          return Effect.all([
            pagesOf(engine, { kind, where, limit: 2 }),
            engine.count({ kind, where }),
          ]);
        };

        expect(yield* drawn(undefined)).toEqual([
          [
            ["given", "both"],
            ["assigned", "owned"],
          ],
          4,
        ]);
        expect(yield* drawn("w1")).toEqual([[["given", "assigned"], ["owned"]], 3]);
      }),
    );

    verify("draws the agents working for a member as each agent moves", (kept) =>
      Effect.gen(function* () {
        const { store, engine } = kept;
        const kind = ENTITY_KIND.AGENT;

        const wrote = (row: AgentColumns, takenAt?: bigint) =>
          store.commit([{ kind, upserts: [row], deletes: [], takenAt }]);

        const workingFor = (userId: string) => {
          const where = { by: AGENT_VIEWPORT.WORKING_FOR, userId, workspaceId: "w1" } as const;

          return Effect.map(pagesOf(engine, { kind, where, limit: 1 }), (pages) => pages.flat());
        };

        yield* wrote(agent("started", { createdAt: 3 }), 5n);
        yield* wrote(agent("shared", { createdAt: 2, worksFor: ["u2", "u1", "u2"] }), 5n);
        yield* wrote(agent("no-one", { worksFor: [] }), 5n);
        yield* wrote(agent("elsewhere", { workspaceId: "w2" }), 5n);
        expect(yield* workingFor("u1")).toEqual(["shared", "started"]);
        expect(yield* workingFor("u2")).toEqual(["shared"]);

        yield* wrote(agent("shared", { createdAt: 2, worksFor: ["u3"] }), 4n);
        expect(yield* workingFor("u3")).toEqual([]);

        yield* wrote(agent("shared", { createdAt: 2, worksFor: ["u3"] }), 6n);
        expect(yield* workingFor("u2")).toEqual([]);
        expect(yield* workingFor("u3")).toEqual(["shared"]);

        yield* wrote(agent("shared", { worksFor: ["u3"], archivedAt: 9 }), 7n);
        expect(yield* workingFor("u3")).toEqual([]);

        yield* store.commit([{ kind, upserts: [], deletes: ["started"] }]);
        expect(yield* workingFor("u1")).toEqual([]);

        yield* wrote(agent("again", {}));
        yield* store.reset;
        expect(yield* workingFor("u1")).toEqual([]);
      }),
    );

    verify("draws a task's comments apart from its pages', oldest first", (kept) =>
      Effect.gen(function* () {
        const { store, engine } = kept;
        const kind = ENTITY_KIND.COMMENT_THREAD;
        yield* store.commit([
          {
            kind,
            upserts: [
              commentThread("later", { createdAt: 2 }),
              commentThread("first", { createdAt: 1 }),
              commentThread("on-page", { createdAt: 3, page: { id: "g1" } }),
              commentThread("agent-page", { createdAt: 4, page: { id: "g1" }, taskId: null }),
              commentThread("elsewhere", { taskId: "p2" }),
            ],
            deletes: [],
          },
        ]);

        const pages = (where: ViewportQuery<typeof kind>["where"]) =>
          pagesOf(engine, { kind, where, limit: 1 });

        expect(yield* pages({ by: COMMENT_THREAD_VIEWPORT.TASK, taskId: "p1" })).toEqual([
          ["first"],
          ["later"],
        ]);
        expect(yield* pages({ by: COMMENT_THREAD_VIEWPORT.PAGE, pageId: "g1" })).toEqual([
          ["on-page"],
          ["agent-page"],
        ]);
      }),
    );

    verify("draws a task's pages and an agent's, the latest shown first", (kept) =>
      Effect.gen(function* () {
        const { store, engine } = kept;
        const kind = ENTITY_KIND.PAGE;
        yield* store.commit([
          {
            kind,
            upserts: [
              page("old", { at: 1, taskId: "p1" }),
              page("new", { at: 2, taskId: "p1" }),
              page("agent", { at: 3, agentId: "a1" }),
            ],
            deletes: [],
          },
        ]);

        const pages = (where: ViewportQuery<typeof kind>["where"]) =>
          pagesOf(engine, { kind, where, limit: 1 });

        expect(yield* pages({ by: PAGE_VIEWPORT.TASK, taskId: "p1" })).toEqual([["new"], ["old"]]);
        expect(yield* pages({ by: PAGE_VIEWPORT.AGENT, agentId: "a1" })).toEqual([["agent"]]);
      }),
    );
  });

  describe(`viewport overlay: ${backend}`, () => {
    const paged = ({ store, engine }: StoreSubject, seqs: readonly number[]) =>
      Effect.gen(function* () {
        yield* store.commit([upserted(seqs.map((seq) => turn(seq)))]);

        return yield* engine.viewport(PAGE);
      });

    verify("lays inserts, updates, and deletes in order, and rolls back to the rows read", (kept) =>
      Effect.gen(function* () {
        const page = yield* paged(kept, [1, 2, 3]);

        expect(
          overlaid(page, [
            made(turn(4)),
            changed("t4", { text: "edited" }),
            changed("t2", { text: "moved" }),
            removed("t3"),
          ]),
        ).toEqual([turn(4, { text: "edited" }), turn(2, { text: "moved" }), turn(1)]);
        expect(overlaid(page, [])).toBe(page.rows);
      }),
    );

    verify("draws a landed insert once, and hands back the rows read when nothing moved", (kept) =>
      Effect.gen(function* () {
        const page = yield* paged(kept, [1, 2]);

        expect(overlaid(page, [made(turn(2, { text: "sent" })), removed("t9")])).toBe(page.rows);
      }),
    );

    verify("moves a row in or out of the viewport as a write changes what it matches", (kept) =>
      Effect.gen(function* () {
        const page = yield* paged(kept, [1, 2]);
        const elsewhere = turn(3, { agentId: "a2" });

        expect(
          idsOf(
            overlaid(page, [
              changed("t1", { agentId: "a2" }),
              changed("t3", { agentId: "a1" }, elsewhere),
              made(turn(5, { agentId: "a2" })),
            ]),
          ),
        ).toEqual(["t3", "t2"]);
      }),
    );

    verify("draws no row past the last one read while more are left to read", (kept) =>
      Effect.gen(function* () {
        const page = yield* paged(kept, [2, 3, 4, 5]);
        expect(idsOf(page.rows)).toEqual(["t5", "t4", "t3"]);

        expect(
          idsOf(overlaid(page, [removed("t5"), made(turn(1)), changed("t4", { seq: 0 })])),
        ).toEqual(["t3"]);
      }),
    );

    verify("draws a row past the last one of a full page that ends the viewport", (kept) =>
      Effect.gen(function* () {
        const page = yield* paged(kept, [3, 4, 5]);

        expect(idsOf(overlaid(page, [made(turn(1))]))).toEqual(["t5", "t4", "t3", "t1"]);
      }),
    );

    verify("draws every row once across pages with rows laid on each", (kept) =>
      Effect.gen(function* () {
        const first = yield* paged(kept, [1, 2, 3, 4, 5]);
        const later = { ...PAGE, after: first.nextCursor };
        const second = yield* kept.engine.viewport(later);

        const moved = yield* kept.store.getByKeys(ENTITY_KIND.TURN, ["t4"]);

        const writes = [
          made(turn(6)),
          made(turn(0)),
          removed("t3"),
          changed("t4", { seq: 1.5 }, moved.get("t4")),
        ];

        expect(idsOf(overlaid(first, writes))).toEqual(["t6", "t5"]);
        expect(idsOf(overlaid(second, writes, later))).toEqual(["t2", "t4", "t1", "t0"]);
      }),
    );
  });
}
