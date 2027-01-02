import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { readSyncWindow, syncStanding } from "@repo/database/models/sync-log";
import { READ_STATE_TARGET, type ReadStateTargetKind } from "@repo/database/read-state-vocabulary";
import { SyncListener } from "@repo/database/sync/listener";
import { getTestDB, openAccount, openWorkspace } from "@repo/database/testing";
import { MANAGER_THREADS_CLAIMS } from "@repo/features/manager-threads-live";
import { Effect, Option } from "effect";
import { SqlClient } from "effect/sql";
import type { LiveTopics } from "../../sync/live-query.js";
import { changesSent, wakes } from "../../testing/sync-wakes.js";
import { accountInboxRead } from "./account-inbox.js";
import { inboxItemsRead } from "./inbox-items.js";
import { inboxOlderRead } from "./inbox-older.js";
import { inboxSearchRead } from "./inbox-search.js";
import { inboxThreadRead } from "./inbox-thread.js";
import { managerChatTopics } from "./manager-chat.js";
import { managerThreadRowsRead, managerThreadsRead } from "./manager-threads.js";
import { personPageRead } from "./person-page.js";
import { taskInboxRead } from "./scope-inbox.js";
import { sidebarRead } from "./sidebar.js";
import { taskCommentsRead } from "./task-comments.js";
import { taskPageRead } from "./task-page.js";
import { taskRelationsRead, taskRowsRead } from "./task-rows.js";
import { taskSearchRead } from "./task-search.js";
import { tasksRead } from "./tasks.js";

const TASK_READS = ["personPage", "taskPage", "taskRelations", "taskRows", "taskSearch", "tasks"];
const INBOX_READS = ["inbox", "inboxItems", "inboxThread", "taskInbox"];
const INBOX_HOLDER_READS = ["inboxOlder", "inboxSearch"];
const THREAD_READS = ["managerChat", "managerThreadRows", "managerThreads"];

const WOKEN: Record<ReadStateTargetKind, readonly string[]> = {
  [READ_STATE_TARGET.TASK]: [...TASK_READS, ...INBOX_HOLDER_READS],
  [READ_STATE_TARGET.AGENT]: [...TASK_READS, ...INBOX_HOLDER_READS],
  [READ_STATE_TARGET.INBOX_ITEM]: [...INBOX_READS, ...INBOX_HOLDER_READS],
  [READ_STATE_TARGET.MANAGER_CHAT_THREAD]: [...THREAD_READS, ...INBOX_READS, ...INBOX_HOLDER_READS],
  [READ_STATE_TARGET.COMMENT_THREAD]: ["taskComments"],
};

const KINDS = Object.values(READ_STATE_TARGET);

const named = (topics: LiveTopics) => (Effect.isEffect(topics) ? topics : Effect.succeed(topics));

const mark = (userId: string, kind: ReadStateTargetKind) =>
  Effect.flatMap(
    SqlClient.SqlClient,
    (sql) =>
      sql`insert into read_state (user_id, target_kind, target_id) values (${userId}, ${kind}, ${randomUUID()})`,
  );

it.layer(getTestDB())("a member's read mark", (it) => {
  it.effect("wakes the reads that show it, and no other of theirs", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      const workspaceId = yield* openWorkspace(userId);
      const id = randomUUID();
      const claims = MANAGER_THREADS_CLAIMS.PINS;
      const settled = { settledFrom: "0", settledSince: "0" };
      const paged = { before: "", pageKeys: "[]" };

      const watched = {
        inbox: accountInboxRead.topics({
          userId,
          liveSince: "0",
          outside: "",
          outsideCarried: "",
          repositoryless: "",
        }),
        inboxItems: inboxItemsRead.topics({
          userId,
          since: "0",
          threads: "",
          threadsPaged: "",
          ...settled,
        }),
        inboxOlder: inboxOlderRead.topics({
          userId,
          workspaceId,
          pageNext: "",
          ...settled,
          ...paged,
        }),
        inboxSearch: inboxSearchRead.topics({ userId, query: "base", found: "[]" }),
        inboxThread: inboxThreadRead.topics({ userId, id, pageOlder: "", ...paged }),
        managerChat: managerChatTopics({ userId, id }, Option.none()),
        managerThreadRows: managerThreadRowsRead.topics({ userId, before: "", claims }),
        managerThreads: managerThreadsRead.topics({ userId, before: "", claims }),
        personPage: personPageRead.topics({ userId, workspaceId, personId: userId }),
        sidebar: sidebarRead.topics({ userId }),
        taskComments: taskCommentsRead.topics({ userId, id, page: "", media: "" }),
        taskInbox: taskInboxRead.topics({ userId, id }),
        taskPage: taskPageRead.topics({ userId, workspaceId, beforeAt: "", beforeId: "" }),
        taskRelations: taskRelationsRead.topics({ userId, id }),
        taskRows: taskRowsRead.topics({ userId, id }),
        taskSearch: taskSearchRead.topics({ userId, query: "base" }),
        tasks: tasksRead.topics({ userId, liveSince: "0" }),
      } satisfies Record<string, LiveTopics>;

      for (const kind of KINDS) {
        const listening = yield* (yield* SyncListener).listen;
        yield* mark(userId, kind);
        const sent = yield* changesSent(listening);
        const woken: string[] = [];

        for (const [read, topics] of Object.entries(watched)) {
          if (wakes(sent, yield* named(topics))) woken.push(read);
        }

        assert.deepEqual(woken, [...WOKEN[kind]].toSorted(), kind);
      }
    }),
  );

  it.effect("is in the changes an Inbox delta answers from, whichever mark an item reads", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;

      const params = {
        userId,
        since: "0",
        threads: "",
        threadsPaged: "",
        settledFrom: "0",
        settledSince: "0",
      };

      const topics = yield* named(inboxItemsRead.delta?.reach?.(params) ?? []);
      const { settled: past } = yield* syncStanding();

      for (const kind of KINDS) yield* mark(userId, kind);
      const { settled } = yield* syncStanding();

      const { rows } = yield* readSyncWindow({
        past,
        settled,
        tables: inboxItemsRead.reads.map(({ name }) => name),
        anyTopic: [],
        topics,
      });

      assert.deepEqual(rows.flatMap(({ key }) => key.map((each) => each.target_kind)).toSorted(), [
        READ_STATE_TARGET.INBOX_ITEM,
        READ_STATE_TARGET.MANAGER_CHAT_THREAD,
      ]);
    }),
  );
});
