import { createHash, randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { INBOX_MESSAGE_AUTHOR, INBOX_STATUS } from "@repo/features/inbox-wire";
import { and, eq, sql } from "drizzle-orm";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { inboxItem } from "../../schemas/inbox.js";
import { inboxMessage } from "../../schemas/inbox-message.js";
import { syncLog } from "../../schemas/sync-log.js";
import {
  getTestDB,
  migrationStatements,
  openAccount,
  openManagerAgent,
  openWorkspace,
} from "../../testing/index.js";

const MIGRATION = "20261217191159_inbox_answer_author_backfill";

const BEFORE_SHARING = new Date("2026-10-13T03:14:20.258Z");

const AFTER_SHARING = new Date("2026-10-14T20:22:03.258Z");

const runBackfill = Effect.gen(function* () {
  const client = yield* SqlClient.SqlClient;
  const statements = yield* migrationStatements(MIGRATION);

  yield* Effect.forEach(statements, (statement) => client.unsafe(statement));
});

function backfilledAnswerId(itemId: string): string {
  const hex = createHash("md5").update(`${itemId}:answer`).digest("hex");

  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const closedAnswer = (
  scope: { readonly owner: string; readonly organizationId: string; readonly agentId: string },
  answered: { readonly at: Date; readonly id: (itemId: string) => string },
) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [item] = yield* db
      .insert(inboxItem)
      .values({
        userId: scope.owner,
        taskId: null,
        organizationId: scope.organizationId,
        agentId: scope.agentId,
        key: randomUUID(),
        revision: 2,
        version: 5,
        title: "Which region?",
        needsReply: false,
        status: INBOX_STATUS.CLOSED,
        closedReason: "The deploy moved on.",
        postedAt: new Date(answered.at.getTime() - 60_000),
        settledAt: answered.at,
        updatedAt: answered.at,
      })
      .returning({ id: inboxItem.id });

    if (item === undefined) return yield* Effect.die("the item was not written");
    const id = answered.id(item.id);

    yield* db.insert(inboxMessage).values({
      id,
      itemId: item.id,
      author: INBOX_MESSAGE_AUTHOR.MEMBER,
      userId: null,
      text: "iad1",
      createdAt: answered.at,
    });

    return id;
  });

const authorOf = (messageId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [row] = yield* db
      .select({ userId: inboxMessage.userId })
      .from(inboxMessage)
      .where(eq(inboxMessage.id, messageId));

    const logged = yield* db
      .select({ txid: syncLog.txid })
      .from(syncLog)
      .where(
        and(
          eq(syncLog.tableName, "inbox_message"),
          sql`${syncLog.key} @> ${JSON.stringify([{ id: messageId }])}::jsonb`,
        ),
      );

    return { userId: row?.userId, logged: logged.length };
  });

it.layer(getTestDB())("the inbox answer author backfill", (it) => {
  it.effect(
    "names the starter on a backfilled answer written before sharing and logs it for clients to catch up, leaves a later answer and any other message unnamed, and writes nothing on a second run",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const organizationId = yield* openWorkspace(owner);
        const manager = yield* openManagerAgent(owner, organizationId);
        const scope = { owner, organizationId, agentId: manager.id };

        const early = yield* closedAnswer(scope, { at: BEFORE_SHARING, id: backfilledAnswerId });
        const late = yield* closedAnswer(scope, { at: AFTER_SHARING, id: backfilledAnswerId });
        const other = yield* closedAnswer(scope, { at: BEFORE_SHARING, id: () => randomUUID() });

        const messages = [early, late, other];
        const before = yield* Effect.forEach(messages, authorOf);

        yield* runBackfill;
        yield* runBackfill;

        const after = yield* Effect.forEach(messages, authorOf);

        expect(
          after.map(({ userId, logged }, at) => ({
            userId,
            logged: logged - (before[at]?.logged ?? 0),
          })),
        ).toEqual([
          { userId: owner, logged: 1 },
          { userId: null, logged: 0 },
          { userId: null, logged: 0 },
        ]);
      }),
  );
});
