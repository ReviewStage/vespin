import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import { conversations } from "../../schemas/storage.js";
import { CONVERSATION_KIND } from "../../storage-vocabulary.js";
import { getTestDB, openAccount } from "../../testing/index.js";
import { standingSessionsOf } from "../recorded-session.js";

const openConversation = (
  userId: string,
  options: {
    readonly parentConversationId?: string;
    readonly sessionId?: string;
  },
) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [row] = yield* db
      .insert(conversations)
      .values({
        userId,
        kind:
          options.parentConversationId === undefined
            ? CONVERSATION_KIND.AGENT
            : CONVERSATION_KIND.CHILD,
        parentConversationId: options.parentConversationId ?? null,
        runtimeSessionId: options.sessionId ?? null,
      })
      .returning({ id: conversations.id });

    assert.ok(row);

    return row.id;
  });

const mintSession = () => `wrun_${randomUUID()}`;

it.layer(getTestDB())("the standing sessions read", (it) => {
  it.effect(
    "the standing sessions read names the account's standing conversations' sessions by kind, the ones asked for where it is asked, and none of another account's",
    () =>
      Effect.gen(function* () {
        const userId = yield* openAccount;
        const other = yield* openAccount;
        const first = mintSession();
        const second = mintSession();

        const firstConversation = yield* openConversation(userId, { sessionId: first });

        yield* openConversation(userId, { sessionId: second });
        yield* openConversation(userId, { parentConversationId: firstConversation });
        yield* openConversation(other, { sessionId: mintSession() });

        const all = yield* standingSessionsOf(userId);
        assert.deepEqual(
          [...all].sort((a, b) => a.sessionId.localeCompare(b.sessionId)),
          [
            { sessionId: first, kind: CONVERSATION_KIND.AGENT },
            { sessionId: second, kind: CONVERSATION_KIND.AGENT },
          ].sort((a, b) => a.sessionId.localeCompare(b.sessionId)),
        );
        assert.deepEqual(yield* standingSessionsOf(userId, [firstConversation]), [
          { sessionId: first, kind: CONVERSATION_KIND.AGENT },
        ]);
        assert.deepEqual(yield* standingSessionsOf(other, [firstConversation]), []);
      }),
  );
});
