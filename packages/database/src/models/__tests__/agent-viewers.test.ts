import { randomUUID } from "node:crypto";
import { describe, expect, it } from "@effect/vitest";
import { AGENT_VIEWING } from "@repo/features/agent-viewers-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { eq } from "drizzle-orm";
import { Duration, Effect, Option } from "effect";
import { TestClock } from "effect/testing";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { agentViewer } from "../../schemas/agent-viewer.js";
import { task } from "../../schemas/task.js";
import { CONVERSATION_RUNTIME } from "../../storage-vocabulary.js";
import {
  createTask,
  getTestDB,
  joinWorkspace,
  openAccount,
  openWorkspace,
} from "../../testing/index.js";
import { createAgent } from "../agent-store.js";
import { viewAgent } from "../agent-viewers.js";

const openTask = Effect.gen(function* () {
  const [starter, teammate, outsider] = [
    yield* openAccount,
    yield* openAccount,
    yield* openAccount,
  ];

  const workspace = yield* openWorkspace(starter);
  yield* joinWorkspace(workspace, teammate);
  yield* openWorkspace(outsider);

  const { id: taskId } = yield* createTask(starter, {
    organizationId: workspace,
    name: "Checkout",
  });

  const startAgent = Effect.suspend(() =>
    Effect.map(
      createAgent(starter, {
        taskId,
        descriptionSnapshot: "# Checkout",
        prompt: null,
        idempotencyKey: randomUUID(),
        model: "anthropic/claude-opus-5.5",
        effort: "high",
        repository: "acme/shop",
        runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
      }),
      (started) => Option.getOrThrow(started).agent.id,
    ),
  );

  const agentId = yield* startAgent;
  const otherId = yield* startAgent;

  return { starter, teammate, outsider, taskId, agentId, otherId };
});

const keptAgentsOf = (userId: string) =>
  Database.use((db) =>
    db
      .select({ agentId: agentViewer.agentId })
      .from(agentViewer)
      .where(eq(agentViewer.userId, userId)),
  ).pipe(Effect.map((rows) => rows.map((row) => row.agentId)));

const viewersOf = (userId: string, agentId: string) =>
  Effect.map(
    Effect.flatMap(memberDb(userId), (db) => viewAgent(db, agentId)),
    Option.map((viewers) => viewers.map((v) => v.userId)),
  );

it.layer(getTestDB())("the members viewing an agent", (it) => {
  describe("viewAgent", () => {
    it.effect("answers the others who viewed it within the window, never the reader", () =>
      Effect.gen(function* () {
        const { starter, teammate, agentId } = yield* openTask;

        expect(yield* viewersOf(starter, agentId)).toEqual(Option.some([]));
        expect(yield* viewersOf(teammate, agentId)).toEqual(Option.some([starter]));
        expect(yield* viewersOf(starter, agentId)).toEqual(Option.some([teammate]));

        yield* TestClock.adjust(Duration.millis(AGENT_VIEWING.WINDOW_MS + 1));

        expect(yield* viewersOf(starter, agentId)).toEqual(Option.some([]));
        expect(yield* viewersOf(teammate, agentId)).toEqual(Option.some([starter]));
      }),
    );

    it.effect("is refused to an account outside the agent's workspace, which no one sees", () =>
      Effect.gen(function* () {
        const { starter, outsider, agentId } = yield* openTask;

        expect(yield* viewersOf(outsider, agentId)).toEqual(Option.none());
        expect(yield* viewersOf(starter, agentId)).toEqual(Option.some([]));
      }),
    );

    it.effect("is refused to a teammate who cannot open the agent's task, who is not seen", () =>
      Effect.gen(function* () {
        const { starter, teammate, taskId, agentId } = yield* openTask;
        yield* Database.use((db) =>
          db.update(task).set({ githubAccess: GITHUB_ACCESS.TOKEN }).where(eq(task.id, taskId)),
        );

        expect(yield* viewersOf(teammate, agentId)).toEqual(Option.none());
        expect(yield* viewersOf(starter, agentId)).toEqual(Option.some([]));
      }),
    );

    it.effect("stops answering a viewer who lost the agent's task within the window", () =>
      Effect.gen(function* () {
        const { starter, teammate, taskId, agentId } = yield* openTask;
        expect(yield* viewersOf(teammate, agentId)).toEqual(Option.some([]));

        yield* Database.use((db) =>
          db.update(task).set({ githubAccess: GITHUB_ACCESS.TOKEN }).where(eq(task.id, taskId)),
        );

        expect(yield* viewersOf(starter, agentId)).toEqual(Option.some([]));
      }),
    );

    it.effect("lets go of the reader's lapsed viewing of another agent when it views one", () =>
      Effect.gen(function* () {
        const { starter, agentId, otherId } = yield* openTask;
        yield* viewAgent(yield* memberDb(starter), agentId);
        yield* TestClock.adjust(Duration.millis(AGENT_VIEWING.WINDOW_MS + 1));
        yield* viewAgent(yield* memberDb(starter), otherId);

        expect(yield* keptAgentsOf(starter)).toEqual([otherId]);
      }),
    );
  });
});
