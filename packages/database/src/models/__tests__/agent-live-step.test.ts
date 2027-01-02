import { expect, it } from "@effect/vitest";
import { Effect, Option } from "effect";
import { Redis, RedisFailure } from "../../core/redis.js";
import { memberDb } from "../../core/scoped-db.js";
import type { StoredAgentStep } from "../../schemas/agent.js";
import {
  createTask,
  getTestDB,
  joinWorkspace,
  openAccount,
  openTaskAgent,
  openWorkspace,
} from "../../testing/index.js";
import {
  keepAgentLiveStep,
  readAgentContext,
  recordAgentLiveStep,
  recordAgentStep,
} from "../agent-store.js";

const stepAt = (at: number): StoredAgentStep => ({
  inputTokens: at * 1_000,
  outputTokens: 10,
  systemPromptTokens: 1,
  toolDefinitionTokens: 2,
  briefTokens: 3,
  at,
});

const lastStepOf = (userId: string, agentId: string) =>
  Effect.map(readAgentContext(userId, agentId), (context) =>
    Option.map(context, ({ lastStep }) => lastStep),
  );

const openAgentIn = (userId: string, organizationId: string) =>
  Effect.gen(function* () {
    const { id } = yield* createTask(userId, { name: "Live step", organizationId });

    return { id: yield* openTaskAgent(userId, organizationId, id), userId };
  });

const keep = (userId: string, agentId: string) =>
  Effect.flatMap(memberDb(userId), (db) => keepAgentLiveStep(db, agentId));

const emptied = Effect.flatMap(Redis, ({ use }) => use((client) => client.flushdb()));

it.layer(getTestDB())("an agent's live step", (it) => {
  it.effect("reads to its workspace's members alone, and no other account's write reaches it", () =>
    Effect.gen(function* () {
      const starter = yield* openAccount;
      const teammate = yield* openAccount;
      const stranger = yield* openAccount;
      const workspace = yield* openWorkspace(starter);
      yield* joinWorkspace(workspace, teammate);
      const agent = yield* openAgentIn(starter, workspace);

      yield* recordAgentLiveStep(agent, stepAt(1));
      yield* recordAgentLiveStep({ ...agent, userId: stranger }, stepAt(2));
      yield* keep(stranger, agent.id);

      expect(yield* lastStepOf(starter, agent.id)).toEqual(Option.some(stepAt(1)));
      expect(yield* lastStepOf(teammate, agent.id)).toEqual(Option.some(stepAt(1)));
      expect(yield* lastStepOf(stranger, agent.id)).toEqual(Option.none());
      yield* emptied;
      expect(yield* lastStepOf(starter, agent.id)).toEqual(Option.some(null));
    }),
  );

  it.effect("outlives Redis once kept, and an older one never replaces the row's", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      const agent = yield* openAgentIn(userId, yield* openWorkspace(userId));

      yield* recordAgentLiveStep(agent, stepAt(1));
      yield* recordAgentStep(userId, agent.id, stepAt(2));
      yield* keep(userId, agent.id);
      expect(yield* lastStepOf(userId, agent.id)).toEqual(Option.some(stepAt(2)));

      yield* recordAgentLiveStep(agent, stepAt(3));
      yield* keep(userId, agent.id);
      yield* emptied;
      expect(yield* lastStepOf(userId, agent.id)).toEqual(Option.some(stepAt(3)));
    }),
  );

  it.effect("reads as the row's while Redis is down", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      const agent = yield* openAgentIn(userId, yield* openWorkspace(userId));
      const redis = yield* Redis;
      yield* recordAgentStep(userId, agent.id, stepAt(1));
      yield* recordAgentLiveStep(agent, stepAt(2));

      const read = yield* lastStepOf(userId, agent.id).pipe(
        Effect.provideService(Redis, {
          ...redis,
          use: () => Effect.fail(new RedisFailure({ reason: "TimeoutError" })),
        }),
      );

      expect(read).toEqual(Option.some(stepAt(1)));
    }),
  );
});
