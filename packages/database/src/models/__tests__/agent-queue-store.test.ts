import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { HOSTED_API_ERROR } from "@repo/features";
import { QUEUE_PAUSE } from "@repo/features/agent-queue-wire";
import { Effect, Option } from "effect";
import { SqlClient } from "effect/sql";
import { expect } from "vitest";
import { Database } from "../../core/query.js";
import { queuedMessage } from "../../schemas/agent-queue.js";
import { MESSAGE_SENDER } from "../../storage-vocabulary.js";
import { getTestDB, openAccount, openManagerAgent, openWorkspace } from "../../testing/index.js";
import {
  agentQueueNow,
  claimQueuedMessage,
  claimQueueHead,
  pauseAgentQueue,
  queueAgentMessage,
  readAgentQueue,
  refuseQueuedMessage,
  resumeAgentQueue,
  takeQueuedMessage,
} from "../agent-queue-store.js";

const openQueue = Effect.gen(function* () {
  const owner = yield* openAccount;
  const { id: agentId } = yield* openManagerAgent(owner, yield* openWorkspace(owner));

  return { owner, agentId };
});

const standingOf = (agentId: string) =>
  Effect.map(agentQueueNow(agentId), ({ messages, paused, revision }) => ({
    waiting: messages.length,
    paused,
    revision,
  }));

it.layer(getTestDB())("an agent's queue", (it) => {
  it.effect("reads and claims a line saved without its optional fields", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const agent = yield* openManagerAgent(owner, yield* openWorkspace(owner));
      const db = yield* Database;
      const id = randomUUID();
      const line = { sender: { kind: MESSAGE_SENDER.AUTOMATION, name: "Nightly" } };
      yield* db
        .insert(queuedMessage)
        .values({ id, agentId: agent.id, userId: owner, position: 0, text: "Run it.", line });

      const read = Option.getOrThrow(yield* readAgentQueue(owner, agent.id));
      const claimed = Option.flatten(yield* claimQueuedMessage(owner, agent.id, id));

      expect(read.messages).toMatchObject([{ id, attachments: [], line }]);
      expect(Option.getOrThrow(claimed)).toMatchObject({ id, attachments: [], line });
    }),
  );

  it.effect("moves its revision on each change, and holds a pause until resumed or emptied", () =>
    Effect.gen(function* () {
      const { owner, agentId } = yield* openQueue;
      const { agentId: other } = yield* openQueue;
      const id = randomUUID();

      yield* pauseAgentQueue(agentId, QUEUE_PAUSE.STOPPED);
      expect(yield* standingOf(agentId)).toEqual({ waiting: 0, paused: undefined, revision: 0 });

      yield* queueAgentMessage(owner, agentId, { id, text: "Next" });
      expect(yield* standingOf(agentId)).toEqual({ waiting: 1, paused: undefined, revision: 1 });

      const head = Option.getOrThrow(yield* claimQueueHead(agentId));
      yield* refuseQueuedMessage(agentId, head, HOSTED_API_ERROR.QUOTA_EXHAUSTED);
      const refused = { because: QUEUE_PAUSE.REFUSED, refusal: HOSTED_API_ERROR.QUOTA_EXHAUSTED };
      expect(yield* standingOf(agentId)).toEqual({ waiting: 1, paused: refused, revision: 3 });
      expect(Option.isNone(yield* claimQueueHead(agentId))).toBe(true);

      yield* pauseAgentQueue(agentId, QUEUE_PAUSE.STOPPED);
      expect(yield* standingOf(agentId)).toEqual({ waiting: 1, paused: refused, revision: 3 });

      expect(yield* resumeAgentQueue(owner, agentId)).toEqual(Option.some(true));
      expect(yield* resumeAgentQueue(owner, agentId)).toEqual(Option.some(false));
      expect(yield* standingOf(agentId)).toEqual({ waiting: 1, paused: undefined, revision: 4 });

      yield* pauseAgentQueue(agentId, QUEUE_PAUSE.STOPPED);
      yield* takeQueuedMessage(owner, agentId, id);
      expect(yield* standingOf(agentId)).toEqual({ waiting: 0, paused: undefined, revision: 6 });

      expect(yield* standingOf(other)).toEqual({ waiting: 0, paused: undefined, revision: 0 });
    }),
  );

  it.effect("stays equal to the undeclared agent_queue row, whichever release wrote", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const { owner, agentId } = yield* openQueue;

      const undeclared = Effect.map(
        sql`select revision, paused_because, paused_refusal from agent_queue where agent_id = ${agentId}`,
        ([row]) => row,
      );

      yield* queueAgentMessage(owner, agentId, { id: randomUUID(), text: "Next" });
      yield* pauseAgentQueue(agentId, QUEUE_PAUSE.STOPPED);
      expect(yield* undeclared).toEqual({
        revision: 2,
        paused_because: QUEUE_PAUSE.STOPPED,
        paused_refusal: null,
      });

      yield* sql`update agent_queue set paused_because = null, paused_refusal = null where agent_id = ${agentId}`;
      yield* sql`insert into agent_queue (agent_id, revision) values (${agentId}, 1) on conflict (agent_id) do update set revision = agent_queue.revision + 1`;
      expect(yield* standingOf(agentId)).toEqual({ waiting: 1, paused: undefined, revision: 3 });
    }),
  );
});
