import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Effect, Option } from "effect";
import { expect } from "vitest";
import { Database } from "../../core/query.js";
import { queuedMessage } from "../../schemas/agent-queue.js";
import { MESSAGE_SENDER } from "../../storage-vocabulary.js";
import { getTestDB, openAccount, openManagerAgent, openWorkspace } from "../../testing/index.js";
import { claimQueuedMessage, readAgentQueue } from "../agent-queue-store.js";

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
});
