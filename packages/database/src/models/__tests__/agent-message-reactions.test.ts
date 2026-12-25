import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { MESSAGE_CHANNEL, MESSAGE_ROLE } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { messages } from "../../schemas/storage.js";
import { MESSAGE_SENDER } from "../../storage-vocabulary.js";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "../../testing/index.js";
import {
  newestAgentLineFrom,
  reactAgentMessage,
  readAgentMessageReactions,
} from "../agent-message-reactions.js";

const REACTED_AT = new Date("2026-12-09T12:00:00Z");

const conversationOf = (agentId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [row] = yield* db
      .select({ conversationId: agentTable.conversationId })
      .from(agentTable)
      .where(eq(agentTable.id, agentId));

    return row?.conversationId ?? (yield* Effect.die("the agent is gone"));
  });

const heardFrom = (
  target: { readonly userId: string; readonly conversationId: string },
  senderAgentId: string,
  seq: number,
  withdrawnAt: Date | null = null,
) =>
  Effect.gen(function* () {
    const clientId = randomUUID();

    yield* Database.use((db) =>
      db.insert(messages).values({
        ...target,
        seq,
        clientId,
        role: MESSAGE_ROLE.USER,
        parts: [{ type: "text", text: "Opened the pull request." }],
        metadata: { channel: MESSAGE_CHANNEL.AGENT_MESSAGE },
        placedAt: REACTED_AT,
        sender: MESSAGE_SENDER.AGENT,
        senderName: "Worker",
        senderAgentId,
        withdrawnAt,
      }),
    );

    return clientId;
  });

const thumbsUp = (senderAgentId: string, lineId: string, reactorAgentId: string) => ({
  senderAgentId,
  lineId,
  reactorAgentId,
  kind: "thumbsup",
  emoji: "👍",
  reacted: true,
  now: REACTED_AT,
});

it.layer(getTestDB())("reactions on an agent's message", (it) => {
  it.effect("land on the newest line the sender sent, read only by the workspace", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const outsider = yield* openAccount;
      const workspaceId = yield* openWorkspace(owner);
      const worker = yield* openAgentOnOwnTask(owner, workspaceId);
      const manager = yield* openAgentOnOwnTask(owner, workspaceId);
      const target = { userId: owner, conversationId: yield* conversationOf(manager) };

      yield* heardFrom(target, worker, 1);
      const newest = yield* heardFrom(target, worker, 2);
      yield* heardFrom(target, manager, 3);
      yield* heardFrom(target, worker, 4, REACTED_AT);

      const line = yield* newestAgentLineFrom({ ...target, senderAgentId: worker });

      expect(line).toEqual(Option.some(newest));

      yield* reactAgentMessage(thumbsUp(worker, newest, manager));
      yield* reactAgentMessage(thumbsUp(worker, newest, manager));

      const read = yield* readAgentMessageReactions(owner, worker);

      expect(read.map((each) => [each.lineId, each.emoji, each.reactorAgentId])).toEqual([
        [newest, "👍", manager],
      ]);
      expect(yield* readAgentMessageReactions(owner, manager)).toEqual(read);
      expect(yield* readAgentMessageReactions(outsider, worker)).toEqual([]);
      expect(yield* readAgentMessageReactions(outsider, manager)).toEqual([]);
    }),
  );

  it.effect("name no reactor its reader cannot see", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const stranger = yield* openAccount;
      const workspaceId = yield* openWorkspace(owner);
      const worker = yield* openAgentOnOwnTask(owner, workspaceId);
      const hidden = yield* openAgentOnOwnTask(stranger, yield* openWorkspace(stranger));
      const target = { userId: stranger, conversationId: yield* conversationOf(hidden) };
      const line = yield* heardFrom(target, worker, 1);

      yield* reactAgentMessage(thumbsUp(worker, line, hidden));

      expect(yield* readAgentMessageReactions(owner, worker)).toEqual([]);
    }),
  );

  it.effect("come off when taken back", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const workspaceId = yield* openWorkspace(owner);
      const worker = yield* openAgentOnOwnTask(owner, workspaceId);
      const manager = yield* openAgentOnOwnTask(owner, workspaceId);
      const target = { userId: owner, conversationId: yield* conversationOf(manager) };
      const line = yield* heardFrom(target, worker, 1);

      yield* reactAgentMessage(thumbsUp(worker, line, manager));
      yield* reactAgentMessage({ ...thumbsUp(worker, line, manager), reacted: false });

      expect(yield* readAgentMessageReactions(owner, worker)).toEqual([]);
    }),
  );

  it.effect("find no line from an agent that never messaged", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const workspaceId = yield* openWorkspace(owner);
      const worker = yield* openAgentOnOwnTask(owner, workspaceId);
      const manager = yield* openAgentOnOwnTask(owner, workspaceId);
      const target = { userId: owner, conversationId: yield* conversationOf(manager) };

      expect(yield* newestAgentLineFrom({ ...target, senderAgentId: worker })).toEqual(
        Option.none(),
      );
    }),
  );
});
