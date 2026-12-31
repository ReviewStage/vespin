import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { pinManagerChat } from "@repo/database/models/manager-chat-pins";
import { inboxMessageSync } from "@repo/database/sync/tables";
import { getTestDB, openWorkspace } from "@repo/database/testing";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { MANAGER_THREADS_CLAIMS } from "@repo/features/manager-threads-live";
import { Effect, Option } from "effect";
import { SqlClient } from "effect/sql";
import { syncMovedOf } from "../../sync/live-query.js";
import { mostLoopsOf } from "../../testing/live-statement.js";
import {
  askKeyedBy,
  at,
  messageRowOf,
  openAccount,
  openManager,
  pinnedOf,
  say,
} from "../../testing/manager-threads-rig.js";
import { managerChatPinsRead, managerThreadRowsRead } from "./manager-threads.js";

it.layer(getTestDB())("the Manager chat threads a member is in, among 2,000 messages", (it) => {
  it.effect(
    "lists every reply since an open ask in a pinned thread, looking at none of the Manager's unpinned messages one by one",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount("Someone");
        const workspace = yield* openWorkspace(owner);
        const agentId = yield* openManager(owner, workspace);
        const sql = yield* SqlClient.SqlClient;
        const thread = yield* say(owner, agentId, "Cut the release?", 0);
        yield* say(owner, agentId, "Before the ask", 1, thread);
        const asked = yield* say(owner, agentId, "Ship it?", 2, thread);

        for (const minutes of [3, 4, 5, 6, 7])
          yield* say(owner, agentId, `Reply ${minutes}`, minutes, thread);

        yield* askKeyedBy(owner, workspace, agentId, asked, owner);

        yield* pinManagerChat(owner, {
          agentId,
          messageId: thread,
          by: MANAGER_CHAT_AUTHOR.PERSON,
          pinned: true,
          now: at(20),
        });

        const unpinned = 2000;

        yield* sql.unsafe(
          `insert into inbox_message (author, user_id, author_name, text, agent_id, chat_id, thread_root, client_key, created_at)
           select 'member', $1, 'Someone', 'Unpinned', $2::uuid, 'unpinned-' || n, case when n >= 20 then 'unpinned-' || (n % 20) end, 'unpinned-' || n, now()
           from generate_series(0, $3::int - 1) as n order by n`,
          [owner, agentId, unpinned],
        );
        yield* sql.unsafe("analyze inbox_message, inbox_item, manager_chat_pin");

        const [pinned] = yield* pinnedOf(owner, agentId);

        assert.deepEqual(
          [...(pinned?.askedEarlier ?? []), ...(pinned?.replies ?? [])].map((reply) => reply.text),
          ["Ship it?", "Reply 3", "Reply 4", "Reply 5", "Reply 6", "Reply 7"],
        );

        const { messages } = Option.getOrThrow(
          managerChatPinsRead.statements({ userId: owner, id: agentId }),
        );

        const loops = yield* mostLoopsOf(messages);

        assert.ok(
          loops < 100,
          `one step of the read ran ${loops} times for a thread of 8 messages`,
        );
      }),
  );

  it.effect("a reply is answered without reading each of the member's other threads", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount("Dean Stratakos");
      const workspace = yield* openWorkspace(owner);
      const manager = yield* openManager(owner, workspace);
      const sql = yield* SqlClient.SqlClient;
      const root = yield* say(owner, manager, "Ship the fix?", 0);
      const reply = yield* say(owner, manager, "Yes", 1, root);
      const others = 2000;

      yield* sql.unsafe(
        `insert into inbox_message (author, user_id, author_name, text, agent_id, chat_id, thread_root, client_key, created_at)
         select 'member', $1, 'Someone', 'Other', $2::uuid, 'other-' || n, case when n % 2 = 1 then 'other-' || (n - 1) end, 'other-' || n, now()
         from generate_series(0, $3::int - 1) as n order by n`,
        [owner, manager, others],
      );
      yield* sql.unsafe("analyze inbox_message");

      const moved = syncMovedOf([
        {
          table: inboxMessageSync.name,
          key: [{ id: (yield* messageRowOf(manager, reply)) ?? "" }],
          topics: [],
          reached: true,
        },
      ]);

      const statements = Option.getOrThrow(
        managerThreadRowsRead.delta?.statements(
          { userId: owner, before: "", claims: MANAGER_THREADS_CLAIMS.PINS },
          moved,
        ) ?? Option.none(),
      );

      for (const [part, statement] of Object.entries(statements)) {
        const loops = yield* mostLoopsOf(statement);

        assert.ok(loops < 100, `one step of the ${part} ran ${loops} times for one reply`);
      }
    }),
  );
});
