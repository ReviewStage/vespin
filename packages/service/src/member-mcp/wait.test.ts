import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { readAgent } from "@repo/database/models/agent-store";
import { createTask } from "@repo/database/models/task-store";
import { inboxItem } from "@repo/database/schemas/inbox";
import { getTestDB, openInboxItem, openTaskAgent, openWorkspace } from "@repo/database/testing";
import { INBOX_STATUS } from "@repo/features/inbox-wire";
import { RUN_STATUS } from "@repo/features/turn-run";
import { eq } from "drizzle-orm";
import { Clock, Effect, Fiber, Option, Schema } from "effect";
import { TestClock } from "effect/testing";
import { AGENT_CALLER } from "../agents/agent-tools.js";
import { modelCatalogOf } from "../providers/model-catalog.js";
import { endedAt } from "../testing/agent-turns.js";
import { openGithubUser } from "../testing/github-app-fake.js";
import { AGENT_WAIT_OUTCOME, runWaitForAgent, waitCursorBefore } from "./wait.js";

const decodeWait = Schema.decodeUnknownSync(
  Schema.Struct({
    outcome: Schema.String,
    cursor: Schema.String,
    asks: Schema.Array(Schema.Struct({ threadId: Schema.String })),
  }),
);

const untilJoined = <A, E>(held: Fiber.Fiber<A, E>) =>
  TestClock.adjust("10 seconds").pipe(
    Effect.andThen(Effect.sync(() => held.pollUnsafe() !== undefined)),
    Effect.repeat({ until: (done) => done }),
    Effect.andThen(Fiber.join(held)),
  );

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
        const waited = yield* untilJoined(held);

        expect(unnamed).toMatchObject({ outcome: AGENT_WAIT_OUTCOME.ENDED });
        expect(waited).toMatchObject({ outcome: AGENT_WAIT_OUTCOME.STILL_WORKING, cursor });
      }).pipe(Effect.provide(modelCatalogOf([]))),
  );

  it.effect(
    "a wait answers asked only for an ask its cursor has not seen, never for one settled among those it saw",
    () =>
      Effect.gen(function* () {
        const userId = yield* openGithubUser();
        const workspaceId = yield* openWorkspace(userId);
        const task = yield* createTask(userId, { organizationId: workspaceId, name: "Seats" });
        const agentId = yield* openTaskAgent(userId, workspaceId, task.id);
        const first = yield* openInboxItem(userId, workspaceId, task.id, agentId, true);
        const second = yield* openInboxItem(userId, workspaceId, task.id, agentId, true);

        const call = {
          caller: { kind: AGENT_CALLER.MEMBER, userId, workspaceId, clientId: randomUUID() },
        };

        const seen = yield* runWaitForAgent(call, { agentId });
        const { cursor } = decodeWait(seen);

        yield* Effect.flatMap(Database, (db) =>
          db
            .update(inboxItem)
            .set({ status: INBOX_STATUS.CLOSED, openAskMessageId: null })
            .where(eq(inboxItem.id, first)),
        );

        const held = yield* Effect.forkChild(runWaitForAgent(call, { agentId, cursor }));
        const settled = yield* untilJoined(held);
        const third = yield* openInboxItem(userId, workspaceId, task.id, agentId, true);
        const asked = yield* runWaitForAgent(call, { agentId, cursor });

        expect(decodeWait(seen)).toMatchObject({ outcome: AGENT_WAIT_OUTCOME.ASKED });
        expect(
          decodeWait(seen)
            .asks.map((ask) => ask.threadId)
            .toSorted(),
        ).toEqual([first, second].toSorted());
        expect(decodeWait(settled)).toMatchObject({ outcome: AGENT_WAIT_OUTCOME.STILL_WORKING });
        expect(decodeWait(settled).asks.map((ask) => ask.threadId)).toEqual([second]);
        expect(decodeWait(asked)).toMatchObject({ outcome: AGENT_WAIT_OUTCOME.ASKED });
        expect(
          decodeWait(asked)
            .asks.map((ask) => ask.threadId)
            .toSorted(),
        ).toEqual([second, third].toSorted());
      }).pipe(Effect.provide(modelCatalogOf([]))),
  );

  it.effect("latest redacts a credential in what the agent last said", () =>
    Effect.gen(function* () {
      const userId = yield* openGithubUser();
      const workspaceId = yield* openWorkspace(userId);
      const task = yield* createTask(userId, { organizationId: workspaceId, name: "Seats" });
      const agentId = yield* openTaskAgent(userId, workspaceId, task.id);
      const agent = Option.getOrThrow(yield* readAgent(userId, agentId));
      const jwt = `eyJ${"a".repeat(20)}.${"b".repeat(20)}.${"c".repeat(20)}`;
      const github = `ghp_${"f".repeat(36)}`;

      const call = {
        caller: { kind: AGENT_CALLER.MEMBER, userId, workspaceId, clientId: randomUUID() },
      };

      yield* endedAt(
        agent,
        RUN_STATUS.SUCCEEDED,
        yield* Clock.currentTimeMillis,
        `Pushed with ${github} after curl -H "Authorization: Bearer ${jwt}" passed.`,
      );

      expect(yield* runWaitForAgent(call, { agentId })).toMatchObject({
        latest: 'Said: Pushed with [redacted] after curl -H "Authorization: [redacted] passed.',
      });
    }).pipe(Effect.provide(modelCatalogOf([]))),
  );

  it.effect(
    "a second turn that ends as the first did, with no new reply, still answers ended",
    () =>
      Effect.gen(function* () {
        const userId = yield* openGithubUser();
        const workspaceId = yield* openWorkspace(userId);
        const task = yield* createTask(userId, { organizationId: workspaceId, name: "Seats" });
        const agentId = yield* openTaskAgent(userId, workspaceId, task.id);
        const agent = Option.getOrThrow(yield* readAgent(userId, agentId));

        const call = {
          caller: { kind: AGENT_CALLER.MEMBER, userId, workspaceId, clientId: randomUUID() },
        };

        yield* endedAt(agent, RUN_STATUS.SUCCEEDED, yield* Clock.currentTimeMillis);
        const first = decodeWait(yield* runWaitForAgent(call, { agentId }));
        yield* TestClock.adjust("1 second");
        yield* endedAt(agent, RUN_STATUS.SUCCEEDED, yield* Clock.currentTimeMillis);
        const second = yield* runWaitForAgent(call, { agentId, cursor: first.cursor });

        expect(first.outcome).toBe(AGENT_WAIT_OUTCOME.ENDED);
        expect(decodeWait(second).outcome).toBe(AGENT_WAIT_OUTCOME.ENDED);
      }).pipe(Effect.provide(modelCatalogOf([]))),
  );
});
