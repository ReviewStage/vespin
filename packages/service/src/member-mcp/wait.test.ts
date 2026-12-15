import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { createTask } from "@repo/database/models/task-store";
import { getTestDB, openTaskAgent, openWorkspace } from "@repo/database/testing";
import { Effect, Fiber, Option } from "effect";
import { TestClock } from "effect/testing";
import { AGENT_CALLER } from "../agents/agent-tools.js";
import { modelCatalogOf } from "../providers/model-catalog.js";
import { openGithubUser } from "../testing/github-app-fake.js";
import { AGENT_WAIT_OUTCOME, runWaitForAgent, waitCursorBefore } from "./wait.js";

it.layer(getTestDB())("wait_for_agent", (it) => {
  it.effect(
    "a cursor taken before a send holds past the turn that stood when it was taken, where a wait with none answers that turn as ended",
    () =>
      Effect.gen(function* () {
        const userId = yield* openGithubUser();
        const workspaceId = yield* openWorkspace(userId);
        const task = yield* createTask(userId, { organizationId: workspaceId, name: "Seats" });
        const agentId = yield* openTaskAgent(userId, workspaceId, task.id);

        const call = {
          caller: { kind: AGENT_CALLER.MEMBER, userId, workspaceId, clientId: randomUUID() },
        };

        const cursor = Option.getOrThrow(yield* waitCursorBefore(call, agentId));
        const unnamed = yield* runWaitForAgent(call, { agentId });
        const held = yield* Effect.forkChild(runWaitForAgent(call, { agentId, cursor }));
        const waited = yield* TestClock.adjust("10 seconds").pipe(
          Effect.andThen(Effect.sync(() => held.pollUnsafe() !== undefined)),
          Effect.repeat({ until: (done) => done }),
          Effect.andThen(Fiber.join(held)),
        );

        expect(unnamed).toMatchObject({ outcome: AGENT_WAIT_OUTCOME.ENDED });
        expect(waited).toMatchObject({ outcome: AGENT_WAIT_OUTCOME.STILL_WORKING, cursor });
      }).pipe(Effect.provide(modelCatalogOf([]))),
  );
});
