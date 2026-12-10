import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { BOOT_FAILURE, BOOT_STEP } from "@repo/features/agent-boot";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import { getTestDB, openAgentOnOwnTask, openWorkspace } from "../../testing/index.js";
import {
  agentBootOf,
  agentBootStepped,
  beginAgentBoot,
  failAgentBoot,
  rebootAgent,
} from "../agent-boot-store.js";

const BEGUN = new Date("2026-12-09T18:00:00Z");

const after = (ms: number) => new Date(BEGUN.getTime() + ms);

const bootingAgent = Effect.gen(function* () {
  const db = yield* Database;
  const owner = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: owner, name: "Test User", email: `${owner}@app.test` });
  const agentId = yield* openAgentOnOwnTask(owner, yield* openWorkspace(owner));
  yield* beginAgentBoot(agentId, BEGUN, undefined);

  return agentId;
});

const stepOf = (agentId: string) =>
  Effect.map(agentBootOf(agentId), (boot) => Option.getOrUndefined(boot)?.step);

it.layer(getTestDB())("an agent's boot step", (it) => {
  it.effect("a failed boot keeps its last step, and its retry starts with none", () =>
    Effect.gen(function* () {
      const agentId = yield* bootingAgent;
      yield* agentBootStepped(agentId, BOOT_STEP.REPOSITORY);
      yield* failAgentBoot(agentId, BOOT_FAILURE.CHECKOUT_FAILED, after(1_000));

      yield* agentBootStepped(agentId, BOOT_STEP.AGENT);
      assert.equal(yield* stepOf(agentId), BOOT_STEP.REPOSITORY);

      yield* rebootAgent(agentId, after(2_000));
      assert.equal(yield* stepOf(agentId), undefined);
    }),
  );
});
