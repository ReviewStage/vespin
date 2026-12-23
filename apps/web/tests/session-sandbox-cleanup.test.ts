import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { standingSessionsOf } from "@repo/database/models/recorded-session";
import { user } from "@repo/database/schemas/auth";
import { conversations } from "@repo/database/schemas/storage";
import { CONVERSATION_KIND, type ConversationKind } from "@repo/database/storage-vocabulary";
import { getTestDB } from "@repo/database/testing";
import { Effect } from "effect";

const openUser = Effect.gen(function* () {
  const db = yield* Database;
  const userId = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });

  return userId;
});

const openConversation = (
  userId: string,
  options: {
    readonly kind: ConversationKind;
    readonly sessionId?: string;
    readonly parentConversationId?: string;
  },
) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [row] = yield* db
      .insert(conversations)
      .values({
        userId,
        kind: options.kind,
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
        const userId = yield* openUser;
        const other = yield* openUser;
        const agent = mintSession();

        const child = mintSession();

        const agentConversation = yield* openConversation(userId, {
          kind: CONVERSATION_KIND.AGENT,
          sessionId: agent,
        });

        yield* openConversation(userId, {
          kind: CONVERSATION_KIND.CHILD,
          parentConversationId: agentConversation,
          sessionId: child,
        });
        yield* openConversation(userId, { kind: CONVERSATION_KIND.AGENT });
        yield* openConversation(other, { kind: CONVERSATION_KIND.AGENT, sessionId: mintSession() });

        const all = yield* standingSessionsOf(userId);
        assert.deepEqual(
          [...all].sort((a, b) => a.sessionId.localeCompare(b.sessionId)),
          [
            { sessionId: agent, kind: CONVERSATION_KIND.AGENT },
            { sessionId: child, kind: CONVERSATION_KIND.CHILD },
          ].sort((a, b) => a.sessionId.localeCompare(b.sessionId)),
        );
        assert.deepEqual(yield* standingSessionsOf(userId, [agentConversation]), [
          { sessionId: agent, kind: CONVERSATION_KIND.AGENT },
        ]);
        assert.deepEqual(yield* standingSessionsOf(other, [agentConversation]), []);
      }),
  );
});
