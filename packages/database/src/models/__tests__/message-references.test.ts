import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { MESSAGE_ROLE, TURN_ORIGIN, TURN_STATUS, type TurnStatus } from "@repo/wire";
import { asc, eq } from "drizzle-orm";
import { Effect, Result } from "effect";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { user } from "../../schemas/auth.js";
import { messages, turns } from "../../schemas/storage.js";
import { MESSAGE_SENDER } from "../../storage-vocabulary.js";
import { getTestDB, openAgentOnOwnTask, openWorkspace } from "../../testing/index.js";
import { rewindConversation } from "../conversation-rewind.js";
import { dropAwaitingNothing } from "../turn-state.js";

const openAgent = Effect.gen(function* () {
  const db = yield* Database;
  const userId = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });
  const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));

  const [agent] = yield* db
    .select({ conversationId: agentTable.conversationId })
    .from(agentTable)
    .where(eq(agentTable.id, agentId));

  if (agent === undefined) return yield* Effect.die("the agent has no row");

  return { agentId, target: { userId, conversationId: agent.conversationId } };
});

type Target = Effect.Success<typeof openAgent>["target"];

const turnAt = (target: Target, status: TurnStatus, at: number) =>
  Effect.gen(function* () {
    const id = randomUUID();
    yield* (yield* Database)
      .insert(turns)
      .values({ id, ...target, origin: TURN_ORIGIN.TYPED, status, queuedAt: new Date(at) });

    return id;
  });

const lineAt = (
  target: Target,
  seq: number,
  words: string,
  columns: Partial<typeof messages.$inferInsert>,
) =>
  Effect.gen(function* () {
    const id = randomUUID();
    const at = new Date(seq * 1_000);
    yield* (yield* Database).insert(messages).values({
      id,
      ...target,
      seq,
      clientId: randomUUID(),
      role: MESSAGE_ROLE.USER,
      parts: [{ type: "text", text: words }],
      placedAt: at,
      createdAt: at,
      ...columns,
    });

    return id;
  });

const linesOf = (target: Target) =>
  Effect.gen(function* () {
    const rows = yield* (yield* Database)
      .select()
      .from(messages)
      .where(eq(messages.conversationId, target.conversationId))
      .orderBy(asc(messages.seq));

    return rows.map((row) => ({
      id: row.id,
      turnId: row.turnId,
      awaitsTurnId: row.awaitsTurnId,
      withdrawn: row.withdrawnAt !== null,
    }));
  });

it.layer(getTestDB())("what a line refers to, once it is deleted", (it) => {
  it.effect("a queued turn dropped withdraws the untaken line still awaiting it", () =>
    Effect.gen(function* () {
      const { target } = yield* openAgent;
      const taking = yield* turnAt(target, TURN_STATUS.RUNNING, 1_000);
      const queued = yield* turnAt(target, TURN_STATUS.QUEUED, 2_000);
      const untaken = yield* lineAt(target, 1, "Run the checks", { awaitsTurnId: queued });

      const taken = yield* lineAt(target, 2, "Run the checks", {
        turnId: taking,
        awaitsTurnId: queued,
      });

      yield* dropAwaitingNothing(target, [queued]);

      expect(yield* linesOf(target)).toEqual([
        { id: untaken, turnId: null, awaitsTurnId: null, withdrawn: true },
        { id: taken, turnId: taking, awaitsTurnId: null, withdrawn: false },
      ]);
    }),
  );

  it.effect("a turn no longer queued is kept, and so is the line awaiting it", () =>
    Effect.gen(function* () {
      const { target } = yield* openAgent;
      const running = yield* turnAt(target, TURN_STATUS.RUNNING, 1_000);
      const untaken = yield* lineAt(target, 1, "Run the checks", { awaitsTurnId: running });
      const taken = yield* lineAt(target, 2, "Run the checks", { turnId: running });

      yield* dropAwaitingNothing(target, [running]);

      expect(yield* linesOf(target)).toEqual([
        { id: untaken, turnId: null, awaitsTurnId: running, withdrawn: false },
        { id: taken, turnId: running, awaitsTurnId: null, withdrawn: false },
      ]);
    }),
  );

  it.effect("a rewind withdraws the earlier line that awaited a turn it cuts", () =>
    Effect.gen(function* () {
      const { target } = yield* openAgent;
      const kept = yield* turnAt(target, TURN_STATUS.SETTLED, 1_000);
      const cut = yield* turnAt(target, TURN_STATUS.SETTLED, 3_000);
      const opening = yield* lineAt(target, 1, "Start", { turnId: kept });
      const untaken = yield* lineAt(target, 2, "Then this", { awaitsTurnId: cut });
      const rewound = yield* lineAt(target, 3, "Go on", { turnId: cut });

      expect(Result.isSuccess(yield* rewindConversation(target, rewound))).toBe(true);

      expect(yield* linesOf(target)).toEqual([
        { id: opening, turnId: kept, awaitsTurnId: null, withdrawn: false },
        { id: untaken, turnId: null, awaitsTurnId: null, withdrawn: true },
      ]);
    }),
  );

  it.effect("a deleted agent leaves its line and its stop standing without its id", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const { target } = yield* openAgent;
      const { agentId: sender } = yield* openAgent;
      const turnId = yield* turnAt(target, TURN_STATUS.RUNNING, 1_000);
      yield* db.update(turns).set({ cancelRequestedBy: sender }).where(eq(turns.id, turnId));

      const line = yield* lineAt(target, 1, "Look at this", {
        turnId,
        sender: MESSAGE_SENDER.AGENT,
        senderName: "Reporter",
        senderAgentId: sender,
      });

      yield* db.delete(agentTable).where(eq(agentTable.id, sender));

      expect(
        yield* db
          .select({
            id: messages.id,
            sender: messages.sender,
            senderName: messages.senderName,
            senderAgentId: messages.senderAgentId,
            cancelRequestedBy: turns.cancelRequestedBy,
          })
          .from(messages)
          .innerJoin(turns, eq(turns.id, messages.turnId))
          .where(eq(messages.conversationId, target.conversationId)),
      ).toEqual([
        {
          id: line,
          sender: MESSAGE_SENDER.AGENT,
          senderName: "Reporter",
          senderAgentId: null,
          cancelRequestedBy: null,
        },
      ]);
    }),
  );
});
