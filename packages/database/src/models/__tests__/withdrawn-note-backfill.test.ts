import { expect, it } from "@effect/vitest";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
} from "@repo/features/inbox-wire";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { inboxItem } from "../../schemas/inbox.js";
import { inboxMessage } from "../../schemas/inbox-message.js";
import {
  getTestDB,
  migrationStatements,
  openAccount,
  openManagerAgent,
  openWorkspace,
} from "../../testing/index.js";

const MIGRATION = "20261217173832_withdrawn_note_backfill";

const WITHDRAWN_AT = new Date("2026-12-17T14:18:00.123Z");

const runBackfill = Effect.gen(function* () {
  const client = yield* SqlClient.SqlClient;
  const statements = yield* migrationStatements(MIGRATION);

  yield* Effect.forEach(statements, (statement) => client.unsafe(statement));
});

const withdrawnAsk = (
  scope: { readonly owner: string; readonly organizationId: string; readonly agentId: string },
  chatId: string,
  notes: readonly string[],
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
        key: chatId,
        revision: 1,
        version: 5,
        title: "Merge #4362?",
        needsReply: false,
        status: INBOX_STATUS.CLOSED,
        postedAt: new Date(WITHDRAWN_AT.getTime() - 60_000),
        settledAt: WITHDRAWN_AT,
        updatedAt: WITHDRAWN_AT,
      })
      .returning({ id: inboxItem.id });

    if (item === undefined) return yield* Effect.die("the ask was not written");

    const [asked] = yield* db
      .insert(inboxMessage)
      .values({
        agentId: scope.agentId,
        itemId: item.id,
        chatId,
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        authorName: "Dinner Manager",
        text: "Merge #4362 once #4327 lands?",
        ask: {
          type: INBOX_ASK.DECIDE,
          options: [{ label: "Merge" }, { label: "Hold" }],
          status: INBOX_ASK_STATUS.WITHDRAWN,
          withdrawnReason: "Bhairav merged #4362 himself.",
          withdrawnAt: WITHDRAWN_AT.getTime(),
        },
        createdAt: new Date(WITHDRAWN_AT.getTime() - 60_000),
      })
      .returning({ id: inboxMessage.id });

    if (asked === undefined) return yield* Effect.die("the ask's message was not written");

    const written = yield* Effect.forEach(notes, (noteChat) =>
      db
        .insert(inboxMessage)
        .values({
          agentId: scope.agentId,
          itemId: item.id,
          chatId: noteChat,
          threadRoot: chatId,
          author: INBOX_MESSAGE_AUTHOR.AGENT,
          authorName: "Dinner Manager",
          text: "Bhairav merged #4362 himself.",
          createdAt: WITHDRAWN_AT,
        })
        .returning({ id: inboxMessage.id, chatId: inboxMessage.chatId }),
    );

    return { askedId: asked.id, notes: written.flat() };
  });

const noteOf = (askedId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [row] = yield* db
      .select({ ask: inboxMessage.ask })
      .from(inboxMessage)
      .where(eq(inboxMessage.id, askedId));

    return row?.ask?.withdrawnNote;
  });

it.layer(getTestDB())("the withdrawn note backfill", (it) => {
  it.effect(
    "names the one reason row a withdraw wrote, leaves an ask whose instant holds two rows as it stands, and writes nothing on a second run",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const organizationId = yield* openWorkspace(owner);
        const manager = yield* openManagerAgent(owner, organizationId);
        const scope = { owner, organizationId, agentId: manager.id };

        const one = yield* withdrawnAsk(scope, "a1a1a1a1", ["b1b1b1b1"]);
        const two = yield* withdrawnAsk(scope, "a2a2a2a2", ["b2b2b2b2", "b3b3b3b3"]);

        yield* runBackfill;
        yield* runBackfill;

        const [note] = one.notes;

        expect([yield* noteOf(one.askedId), yield* noteOf(two.askedId)]).toEqual([
          { id: note?.id, chatId: note?.chatId },
          undefined,
        ]);
      }),
  );
});
