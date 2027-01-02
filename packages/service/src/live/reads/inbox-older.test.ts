import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { createAgent } from "@repo/database/models/agent-store";
import { READ_STATE_TARGET } from "@repo/database/read-state-vocabulary";
import { inboxItem } from "@repo/database/schemas/inbox";
import { task as taskTable } from "@repo/database/schemas/task";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import {
  fakeWorkspaceSeams,
  getTestDB,
  joinWorkspace,
  openAccount,
  openWorkspace,
  planOf,
  startTask,
} from "@repo/database/testing";
import {
  CLIENT_HEADER,
  CLIENT_PLATFORM,
  clientHeaders,
  HOSTED_API_VERSION,
} from "@repo/features/client-identity";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { INBOX_ITEMS_READ, INBOX_OLDER_READ } from "@repo/features/inbox-live";
import { INBOX_STATUS } from "@repo/features/inbox-wire";
import {
  ACCOUNT_INBOX_ITEMS,
  INBOX_RECENT,
  LIVE_POLL,
  LIVE_USER_QUERY,
} from "@repo/features/live-wire";
import { eq, inArray } from "drizzle-orm";
import { Clock, Effect, Layer, Option, Result, Schema, Tracer } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { HOSTED_HTTP_STATUS } from "../../http/http.js";
import {
  accountSettledFrom,
  type InboxAgent,
  markInboxItemRead,
  postInboxThread,
  remindInboxItem,
} from "../../inbox/inbox-store.js";
import { hostedAnswer } from "../../testing/hosted-route.js";
import { liveProcedures } from "../live-procedures.js";
import { inboxItemsRead } from "./inbox-items.js";

const NOW = Date.parse("2026-10-15T09:00:00Z");

const DAY = 24 * 60 * 60 * 1000;

const openAgent = (userId: string) =>
  Effect.gen(function* () {
    const task = yield* startTask(userId, {
      name: "Teammate invitations",
      repository: "acme/relay",
      githubAccess: GITHUB_ACCESS.APP,
    });

    const agentId = yield* startAgentOn(userId, { taskId: task.id });
    const agent: InboxAgent = { userId, taskId: task.id, agentId };

    return { agent, workspaceId: task.workspaceId };
  });

const startAgentOn = (
  userId: string,
  place: { readonly taskId: string } | { readonly taskId: null; readonly workspaceId: string },
) =>
  Effect.map(
    createAgent(userId, {
      ...place,
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      repository: "acme/relay",
      githubAccess: GITHUB_ACCESS.APP,
      descriptionSnapshot: null,
      prompt: "Watch the release.",
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
    }),
    (started) => Option.getOrThrow(started).agent.id,
  );

const postAll = (agent: InboxAgent, keys: readonly string[]) =>
  Effect.forEach(keys, (key) =>
    Effect.map(
      postInboxThread(agent, { key, title: `Merged ${key}`, body: "It is on main." }),
      (posted) => Result.getOrThrow(posted).id,
    ),
  );

const settleAt = (ids: readonly string[], at: Date) =>
  Effect.gen(function* () {
    const db = yield* Database;

    yield* db
      .update(inboxItem)
      .set({ status: INBOX_STATUS.CLOSED, updatedAt: at, settledAt: at })
      .where(inArray(inboxItem.id, [...ids]));
  });

const askRead = (
  path: string,
  bearer: string,
  build: Readonly<Record<string, string>>,
  status: number = HOSTED_HTTP_STATUS.OK,
) =>
  Effect.gen(function* () {
    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
    );

    const procedures = liveProcedures({
      resolveUserId: () => Effect.succeed(Option.some(bearer)),
      workspaces: yield* fakeWorkspaceSeams,
    });

    const url = new URL(path, "https://app.test");
    url.searchParams.set(LIVE_USER_QUERY, bearer);
    url.searchParams.set(LIVE_POLL.QUERY, LIVE_POLL.ON);

    const response = yield* hostedAnswer(
      { live: procedures },
      services,
      new Request(url, { headers: { authorization: `Bearer ${bearer}`, ...build } }),
    );

    assert.equal(response.status, status);

    return JSON.parse(yield* Effect.promise(() => response.text()));
  });

// SAFETY: a part's rows are the read's own rows, each keyed by its `id` or, a file's, `attachmentId`.
const idsOf = (part: { readonly rows?: readonly unknown[] }) =>
  (part.rows ?? []).map((row) => (row as { readonly id: string }).id);

const pageOf = (answer: typeof INBOX_OLDER_READ.answer.Type) => ({
  stamps: idsOf(answer.queries.stamps).toSorted(),
  items: idsOf(answer.queries.items).toSorted(),
  // SAFETY: a messages part's rows are the read's own rows, each naming its item.
  threads: [
    ...new Set(
      (answer.queries.messages.rows ?? []).map(
        (row) => (row as { readonly itemId: string }).itemId,
      ),
    ),
  ].toSorted(),
  tasks: idsOf(answer.queries.tasks).toSorted(),
  agents: idsOf(answer.queries.agents).toSorted(),
  next: answer.next,
});

const statementsOf = <A, E, R>(read: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const spans: Tracer.NativeSpan[] = [];

    const tracer = Tracer.make({
      span(options) {
        const span = new Tracer.NativeSpan(options);
        spans.push(span);

        return span;
      },
    });

    yield* read.pipe(Effect.withTracer(tracer));

    return spans.flatMap((span) => span.attributes.get("db.query.text") ?? []).map(String);
  });

const sortsBeforeChecks = (statements: readonly string[]) =>
  Effect.gen(function* () {
    const [statement, ...others] = statements;
    assert.ok(statement !== undefined);
    assert.deepEqual(others, []);
    const plan = yield* planOf(statement);

    const [checks, sort] = ["Subquery Scan on inbox_item", "Sort Key"].map((node) =>
      plan.indexOf(node),
    );

    assert.ok(checks !== undefined && sort !== undefined);
    assert.ok(checks >= 0 && checks < sort, plan);
  });

it.layer(getTestDB())("the account's older inbox items", (it) => {
  it.effect(
    "read none of a teammate's item the account may not see, nor of another workspace's",
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(NOW);
        const owner = yield* openAccount;
        const teammate = yield* openAccount;
        const outsider = yield* openAccount;
        const now = yield* Clock.currentTimeMillis;
        const longAgo = new Date(now - 2 * DAY);

        const shared = yield* openAgent(owner);
        yield* joinWorkspace(shared.workspaceId, teammate);
        const [sharedItem] = yield* postAll(shared.agent, ["shared"]);
        assert.ok(sharedItem !== undefined);

        const hidden = yield* openAgent(owner);
        const [hiddenItem] = yield* postAll(hidden.agent, ["hidden"]);
        assert.ok(hiddenItem !== undefined);
        const db = yield* Database;
        yield* db
          .update(taskTable)
          .set({ githubAccess: GITHUB_ACCESS.TOKEN })
          .where(eq(taskTable.id, hidden.agent.taskId ?? ""));

        const elsewhere = yield* openAgent(outsider);
        const [elsewhereItem] = yield* postAll(elsewhere.agent, ["elsewhere"]);
        assert.ok(elsewhereItem !== undefined);
        yield* settleAt([sharedItem, hiddenItem, elsewhereItem], longAgo);
        yield* markInboxItemRead(yield* memberDb(owner), sharedItem);
        yield* markInboxItemRead(yield* memberDb(owner), hiddenItem);
        yield* markInboxItemRead(yield* memberDb(outsider), elsewhereItem);

        const held = `${INBOX_OLDER_READ.path}?${INBOX_RECENT.SETTLED_FROM}=${now - DAY}`;

        const read = (userId: string) =>
          Effect.map(askRead(held, userId, {}), (body) =>
            pageOf(Schema.decodeUnknownSync(INBOX_OLDER_READ.answer)(body)),
          );

        const owned = yield* read(owner);
        assert.deepEqual(owned.stamps, [sharedItem, hiddenItem].toSorted());
        assert.deepEqual(owned.tasks, [shared.agent.taskId, hidden.agent.taskId].toSorted());
        assert.deepEqual(
          yield* read(teammate),
          {
            stamps: [sharedItem],
            items: [sharedItem],
            threads: [sharedItem],
            tasks: [shared.agent.taskId],
            agents: [shared.agent.agentId],
            next: undefined,
          },
          "a teammate reads the shared item and its holders alone",
        );
        assert.deepEqual(
          yield* read(outsider),
          {
            stamps: [elsewhereItem],
            items: [elsewhereItem],
            threads: [elsewhereItem],
            tasks: [elsewhere.agent.taskId],
            agents: [elsewhere.agent.agentId],
            next: undefined,
          },
          "another workspace's account reads its own alone",
        );

        yield* joinWorkspace(elsewhere.workspaceId, owner);

        const readIn = (workspaceId: string) =>
          Effect.map(
            askRead(`${held}&workspaceId=${workspaceId}`, owner, {}),
            (body) => pageOf(Schema.decodeUnknownSync(INBOX_OLDER_READ.answer)(body)).stamps,
          );

        assert.deepEqual(
          [yield* readIn(shared.workspaceId), yield* readIn(elsewhere.workspaceId)],
          [[sharedItem, hiddenItem].toSorted(), [elsewhereItem]],
          "a read named for a workspace pages that workspace's items alone",
        );
      }),
  );

  it.effect(
    "carry a recent client's newest settled items and its unread ones live, page the rest older, and hold the boundary it was handed",
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(NOW);
        const owner = yield* openAccount;
        const teammate = yield* openAccount;
        const now = yield* Clock.currentTimeMillis;
        const { agent, workspaceId } = yield* openAgent(owner);
        yield* joinWorkspace(workspaceId, teammate);
        const [read, unread] = yield* postAll(agent, ["read", "unread"]);
        assert.ok(read !== undefined && unread !== undefined);

        const newest = yield* postAll(
          agent,
          Array.from({ length: INBOX_RECENT.SETTLED_COUNT }, (_, index) => `newer-${index}`),
        );

        yield* settleAt([read, unread], new Date(now - 2 * DAY));
        yield* Effect.forEach(newest, (id, index) =>
          settleAt([id], new Date(now - DAY - index * 60_000)),
        );
        yield* Effect.forEach([read, ...newest], (id) =>
          Effect.flatMap(memberDb(owner), (db) => markInboxItemRead(db, id)),
        );

        const recent = {
          ...clientHeaders({ platform: CLIENT_PLATFORM.DESKTOP, version: "1.0.0" }),
          [CLIENT_HEADER.API_VERSION]: String(HOSTED_API_VERSION),
        };

        const pages = (build: Readonly<Record<string, string>>, reader = owner, held = "") =>
          Effect.gen(function* () {
            const asked = held === "" ? "" : `?${INBOX_RECENT.SETTLED_FROM}=${held}`;

            const live = Schema.decodeUnknownSync(INBOX_ITEMS_READ.answer)(
              yield* askRead(`${INBOX_ITEMS_READ.path}${asked}`, reader, build),
            );

            const pinned =
              live.settledSince === undefined
                ? ""
                : `?${INBOX_RECENT.SETTLED_FROM}=${live.settledSince}`;

            const older = Schema.decodeUnknownSync(INBOX_OLDER_READ.answer)(
              yield* askRead(`${INBOX_OLDER_READ.path}${pinned}`, reader, build),
            );

            return {
              live: idsOf(live.queries.stamps).toSorted(),
              older: idsOf(older.queries.stamps).toSorted(),
              settledFrom: live.settledSince,
            };
          });

        const first = yield* pages(recent);

        assert.deepEqual(
          { live: first.live, older: first.older },
          { live: [...newest, unread].toSorted(), older: [read] },
        );
        assert.deepEqual(
          { ...(yield* pages(recent, teammate)), settledFrom: undefined },
          { live: newest.toSorted(), older: [read, unread].toSorted(), settledFrom: undefined },
          "an item unread by one it does not wait on is paged older",
        );

        const [later] = yield* postAll(agent, ["later"]);
        assert.ok(later !== undefined && first.settledFrom !== undefined);
        yield* settleAt([later], new Date(now));
        yield* markInboxItemRead(yield* memberDb(owner), later);
        const held = yield* pages(recent, owner, String(first.settledFrom));

        assert.deepEqual(
          { live: held.live, older: held.older },
          { live: [...newest, unread, later].toSorted(), older: [read] },
          "an item settling later joins the window it holds and pushes none of it older",
        );

        const fresh = Schema.decodeUnknownSync(INBOX_ITEMS_READ.answer)(
          yield* askRead(
            `${INBOX_ITEMS_READ.path}?${LIVE_POLL.SYNC}=&${LIVE_POLL.PAGE}=`,
            owner,
            recent,
          ),
        );

        assert.notEqual(fresh.settledSince, undefined, "a first page draws the boundary");

        const next = fresh.queries.stamps.sync?.next;
        assert.ok(next !== undefined);

        yield* Effect.forEach(
          [`${INBOX_ITEMS_READ.path}?${LIVE_POLL.SYNC}=${next}`, INBOX_OLDER_READ.path],
          (path) => askRead(path, owner, recent, HOSTED_HTTP_STATUS.BAD_REQUEST),
        );
      }),
  );

  it.effect(
    "count only settled items nothing else carries toward a recent client's newest 25",
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(NOW);
        const owner = yield* openAccount;
        const now = yield* Clock.currentTimeMillis;
        const { agent, workspaceId } = yield* openAgent(owner);

        const [old, oldest, unread, reminded] = yield* postAll(agent, [
          "old",
          "oldest",
          "unread",
          "reminded",
        ]);

        assert.ok(
          old !== undefined &&
            oldest !== undefined &&
            unread !== undefined &&
            reminded !== undefined,
        );

        const newest = yield* postAll(
          agent,
          Array.from({ length: INBOX_RECENT.SETTLED_COUNT - 1 }, (_, index) => `newer-${index}`),
        );

        yield* Effect.forEach(newest, (id, index) =>
          settleAt([id], new Date(now - DAY - index * 60_000)),
        );
        yield* settleAt([unread], new Date(now - 60_000));
        yield* settleAt([old], new Date(now - 3 * DAY));
        yield* settleAt([reminded], new Date(now - 2 * DAY));
        yield* settleAt([oldest], new Date(now - 6 * DAY));
        yield* Effect.forEach([old, oldest, reminded, ...newest], (id) =>
          Effect.flatMap(memberDb(owner), (db) => markInboxItemRead(db, id)),
        );
        yield* remindInboxItem(yield* memberDb(owner), reminded, new Date(now + 30 * DAY));

        const recent = {
          ...clientHeaders({ platform: CLIENT_PLATFORM.DESKTOP, version: "1.0.0" }),
          [CLIENT_HEADER.API_VERSION]: String(HOSTED_API_VERSION),
        };

        const live = Schema.decodeUnknownSync(INBOX_ITEMS_READ.answer)(
          yield* askRead(INBOX_ITEMS_READ.path, owner, recent),
        );

        const older = Schema.decodeUnknownSync(INBOX_OLDER_READ.answer)(
          yield* askRead(
            `${INBOX_OLDER_READ.path}?${INBOX_RECENT.SETTLED_FROM}=${live.settledSince}`,
            owner,
            recent,
          ),
        );

        assert.deepEqual(
          {
            live: idsOf(live.queries.stamps).toSorted(),
            older: idsOf(older.queries.stamps).toSorted(),
          },
          { live: [...newest, unread, reminded, old].toSorted(), older: [oldest] },
        );

        const teammate = yield* openAccount;
        yield* joinWorkspace(workspaceId, teammate);
        const hidden = yield* openAgent(owner);
        const elsewhere = yield* openAgent(yield* openAccount);

        const unseen = [
          ...(yield* postAll(hidden.agent, ["hidden"])),
          ...(yield* postAll(elsewhere.agent, ["elsewhere"])),
        ];

        yield* settleAt(unseen, new Date(now));
        const db = yield* Database;
        yield* db
          .update(taskTable)
          .set({ githubAccess: GITHUB_ACCESS.TOKEN })
          .where(eq(taskTable.id, hidden.agent.taskId ?? ""));

        const seen = Schema.decodeUnknownSync(INBOX_ITEMS_READ.answer)(
          yield* askRead(INBOX_ITEMS_READ.path, teammate, recent),
        );

        assert.equal(
          seen.settledSince,
          now - DAY - (INBOX_RECENT.SETTLED_COUNT - 2) * 60_000,
          "newer items a teammate may not see take none of the 25 places",
        );
      }),
  );

  it.effect(
    "a first page and the next split items of one instant with none lost, repeated, or unseen by a teammate",
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(NOW);
        const owner = yield* openAccount;
        const teammate = yield* openAccount;
        const shared = yield* openAgent(owner);
        yield* joinWorkspace(shared.workspaceId, teammate);
        const hidden = yield* openAgent(owner);
        const elsewhere = yield* openAgent(yield* openAccount);

        const items = yield* postAll(
          shared.agent,
          Array.from({ length: 103 }, (_, index) => `item-${index}`),
        );

        const unseen = [
          ...(yield* postAll(hidden.agent, ["hidden"])),
          ...(yield* postAll(elsewhere.agent, ["elsewhere"])),
        ];

        const db = yield* Database;
        yield* db
          .update(inboxItem)
          .set({ updatedAt: new Date(NOW) })
          .where(inArray(inboxItem.id, items));
        yield* db
          .update(inboxItem)
          .set({ updatedAt: new Date(NOW + DAY) })
          .where(inArray(inboxItem.id, unseen));
        yield* db
          .update(taskTable)
          .set({ githubAccess: GITHUB_ACCESS.TOKEN })
          .where(eq(taskTable.id, hidden.agent.taskId ?? ""));

        const read = (page: string) =>
          Effect.map(
            askRead(
              `${INBOX_ITEMS_READ.path}?${INBOX_RECENT.SETTLED_FROM}=${NOW}&${LIVE_POLL.SYNC}=&${LIVE_POLL.PAGE}=${page}`,
              teammate,
              {},
            ),
            (body) => Schema.decodeUnknownSync(INBOX_ITEMS_READ.answer)(body).queries.stamps,
          );

        const first = yield* read("");
        const next = first.sync?.page;
        assert.ok(next !== undefined);
        const second = yield* read(next);
        const newestFirst = items.toSorted().toReversed();

        assert.deepEqual(idsOf(first).toSorted(), newestFirst.slice(0, 100).toSorted());
        assert.deepEqual(idsOf(second).toSorted(), newestFirst.slice(100).toSorted());
        assert.equal(second.sync?.page, undefined);
      }),
  );

  it.effect("a first page is sorted before each item's access is checked", () =>
    Effect.gen(function* () {
      const reader = yield* openAccount;
      yield* openWorkspace(reader);

      const statements = yield* statementsOf(
        askRead(
          `${INBOX_ITEMS_READ.path}?${INBOX_RECENT.SETTLED_FROM}=0&${LIVE_POLL.SYNC}=&${LIVE_POLL.PAGE}=`,
          reader,
          {},
        ),
      );

      yield* sortsBeforeChecks(statements.filter((statement) => statement.includes('as "o0"')));
    }),
  );

  it.effect("the newest 25 are found by sorting before each item's access is checked", () =>
    Effect.gen(function* () {
      const db = yield* memberDb(yield* openAccount);

      yield* sortsBeforeChecks(yield* statementsOf(accountSettledFrom(db)));
    }),
  );

  it.effect("an account's items asked from an instant that is no number are refused", () =>
    Effect.gen(function* () {
      const reader = yield* openAccount;

      yield* Effect.forEach([ACCOUNT_INBOX_ITEMS.SINCE, INBOX_RECENT.SETTLED_FROM], (param) =>
        askRead(
          `${INBOX_ITEMS_READ.path}?${param}=yesterday`,
          reader,
          {},
          HOSTED_HTTP_STATUS.BAD_REQUEST,
        ),
      );
    }),
  );

  it.effect(
    "an item's thread mark is looked up by its thread, not among all its reader's marks",
    () =>
      Effect.gen(function* () {
        const client = yield* SqlClient.SqlClient;
        const userId = yield* openAccount;

        const { stamps } = Option.getOrThrow(
          inboxItemsRead.statements({
            userId,
            since: "0",
            threads: "",
            settledFrom: "0",
            settledSince: "0",
            threadsPaged: "",
          }),
        );

        const values = stamps.params.map((value) => `'${String(value)}'`).join(", ");

        const plan = yield* client.withTransaction(
          Effect.gen(function* () {
            yield* client`insert into read_state (user_id, target_kind, target_id, scope_id) select ${userId}, ${READ_STATE_TARGET.MANAGER_CHAT_THREAD}, md5((n % 20)::text)::uuid::text, n::text from generate_series(1, 2000) n`;
            yield* client.unsafe("analyze read_state");
            yield* client.unsafe("set local plan_cache_mode = force_generic_plan");
            yield* client.unsafe("set local enable_seqscan = off");
            yield* client.unsafe("set local enable_bitmapscan = off");
            yield* client.unsafe(`prepare item_stamps as ${stamps.sql}`);

            const lines = yield* client.unsafe<{ readonly "QUERY PLAN": string }>(
              `explain (costs off) execute item_stamps(${values})`,
            );

            yield* client.unsafe("deallocate item_stamps");

            return lines.map((line) => line["QUERY PLAN"]);
          }),
        );

        const lookups = plan.flatMap((line, at) =>
          line.includes(" on read_state thread_mark") ? [plan[at + 1] ?? ""] : [],
        );

        assert.ok(lookups.length > 0);

        for (const lookup of lookups) assert.match(lookup, /Index Cond: .*scope_id = /u);
      }),
  );
});
