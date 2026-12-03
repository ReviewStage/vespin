import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { createAgent } from "@repo/database/models/agent-store";
import { claimRuntimeSession } from "@repo/database/models/recorded-session";
import { createTask } from "@repo/database/models/task-store";
import { SettledTurnListener } from "@repo/database/models/writer";
import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { getTestDB, openWorkspace } from "@repo/database/testing";
import { AGENT_PAYER } from "@repo/features/agent-wire";
import { RUN_STATUS } from "@repo/features/turn-run";
import { memorySandbox } from "@repo/sandbox/testing";
import { eq } from "drizzle-orm";
import { Effect, Layer, Option } from "effect";
import { connectAgentApiKeys } from "../../testing/agent-credentials.js";
import { endedAt } from "../../testing/agent-turns.js";
import { githubReaching } from "../../testing/github-app-fake.js";
import { recordingSessions } from "../../testing/recording-sessions.js";
import { reportToStarter } from "./starter-report.js";

/** What every case runs over: the store, and sandboxes kept in memory. */
const SUITE = Layer.merge(getTestDB(), memorySandbox().layer);

/**
 * A started agent's failed turn handed to its starter as the store writer
 * settles it, where the starter, which takes a turn only when a message
 * reaches it, would otherwise wait on a report the agent could not send;
 * a turn completed or stopped hands nothing, since the agent messages its
 * starter itself.
 * Over a real dialect, the agents' sessions a recording fake, the writer told
 * to hand each settled turn here as the deployment's listener does.
 * Synthetic accounts and agents.
 */

const T0 = new Date("2026-10-28T12:00:00Z").getTime();

const REPORT = "Opened the pull request; the checks are green and auto-merge is armed.";

/** A member of a fresh workspace, their orchestrating agent with its session recorded, and an agent it started, both on Claude Code. */
const openStarted = () =>
  Effect.gen(function* () {
    const db = yield* Database;
    const member = `user-${randomUUID()}`;
    yield* db.insert(user).values({ id: member, name: "Test User", email: `${member}@app.test` });
    yield* connectAgentApiKeys(member);
    const organizationId = yield* openWorkspace(member);
    const task = yield* createTask(member, { organizationId });
    const start = { taskId: task.id, descriptionSnapshot: null, repository: null };

    const choice = {
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
      payer: AGENT_PAYER.API_KEY,
    };

    const starter = Option.getOrThrow(
      yield* createAgent(member, {
        ...start,
        prompt: "Orchestrate the rollout.",
        idempotencyKey: randomUUID(),
        ...choice,
      }),
    ).agent;

    const agent = Option.getOrThrow(
      yield* createAgent(member, {
        ...start,
        prompt: "Record the starter.",
        title: "Record the starter",
        idempotencyKey: randomUUID(),
        startedByAgentId: starter.id,
        ...choice,
      }),
    ).agent;

    const sessionId = `wrun_${randomUUID()}`;
    yield* claimRuntimeSession(
      { userId: member, conversationId: starter.conversationId },
      sessionId,
      new Date(T0 - 60_000),
    );

    return { member, starter, agent, sessionId };
  });

/** The writer told to hand each turn it settles to the agent's starter over the sessions given, as the deployment's listener does. */
const reporting = (agentSessions: ReturnType<typeof recordingSessions>) =>
  Layer.succeed(SettledTurnListener, {
    heard: (turn) =>
      reportToStarter(agentSessions.sessionsFor, turn).pipe(
        Effect.provide(Layer.merge(githubReaching([]).layer, memorySandbox().layer)),
      ),
  });

it.layer(SUITE)("a started agent's final message handed to its starter", (it) => {
  it.effect("nothing is handed to a starter that stands in another workspace", () =>
    Effect.gen(function* () {
      const agentSessions = recordingSessions();
      const { member, starter, agent } = yield* openStarted();
      const elsewhere = yield* openWorkspace(member);
      const db = yield* Database;
      yield* db
        .update(agentTable)
        .set({ organizationId: elsewhere })
        .where(eq(agentTable.id, starter.id));

      yield* endedAt(agent, RUN_STATUS.FAILED, T0, REPORT).pipe(
        Effect.provide(reporting(agentSessions)),
      );

      assert.deepEqual(agentSessions.sent, []);
    }),
  );
});
