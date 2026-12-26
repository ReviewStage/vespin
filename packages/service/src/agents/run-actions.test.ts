import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { agentSandboxHeld, WORK_BEATS } from "@repo/database/models/agent-sandbox-holds";
import { recordAgentSandboxOpen } from "@repo/database/models/agent-sandboxes";
import { adoptedSessionSandbox } from "@repo/database/models/agent-session-sandboxes";
import { agentTable } from "@repo/database/schemas/agent";
import { conversations } from "@repo/database/schemas/storage";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "@repo/database/testing";
import type { RunActionOutputAnswer } from "@repo/features/terminal-wire";
import { MEMORY_PROVIDER, memorySandbox } from "@repo/sandbox/testing";
import { eq } from "drizzle-orm";
import { Clock, Duration, Effect, Layer, Result } from "effect";
import { TestClock } from "effect/testing";
import { runActionOutput } from "./run-actions.js";
import { AgentSandbox, type AgentSandboxService } from "./terminal/agent-sandbox.js";

const unused = () => Effect.die("the output test reaches only output");

const outputOf = (running: boolean): AgentSandboxService => ({
  terminals: unused,
  listeningPorts: unused,
  share: unused,
  unshare: unused,
  preview: unused,
  revivePreview: unused,
  shared: unused,
  start: unused,
  rename: unused,
  kill: unused,
  run: unused,
  stop: unused,
  resume: unused,
  attach: unused,
  open: unused,
  setCredential: unused,
  output: () =>
    Effect.succeed(
      Result.succeed<RunActionOutputAnswer>({
        run: "run-1",
        data: "",
        at: 0,
        next: 0,
        more: false,
        running,
      }),
    ),
});

const openedRunningSandbox = Effect.gen(function* () {
  const db = yield* Database;
  const userId = yield* openAccount;
  const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));
  const sessionId = randomUUID();
  const sandboxName = `agent-sandbox-${sessionId}`;
  const at = new Date(yield* Clock.currentTimeMillis);

  yield* adoptedSessionSandbox(
    { sessionId, agentId, recordedAt: at },
    { provider: MEMORY_PROVIDER, namespace: "", instanceId: sandboxName },
  );

  const [row] = yield* db
    .select({ conversationId: agentTable.conversationId })
    .from(agentTable)
    .where(eq(agentTable.id, agentId));

  if (row === undefined) return yield* Effect.die("the agent just written is gone");

  yield* db
    .update(conversations)
    .set({ runtimeSessionId: sessionId })
    .where(eq(conversations.id, row.conversationId));
  yield* recordAgentSandboxOpen(agentId, { sandboxName, at, writtenBefore: at });

  return { userId, agentId, sandboxName };
});

it.layer(getTestDB())("a run action's output", (it) => {
  it.effect(
    "polling a running action's output holds its sandbox up, and lets go once it ends",
    () =>
      Effect.gen(function* () {
        const { userId, agentId, sandboxName } = yield* openedRunningSandbox;
        const sandboxes = memorySandbox();
        sandboxes.stand({ name: sandboxName });

        const polled = (running: boolean) =>
          Effect.flatMap(memberDb(userId), (db) =>
            runActionOutput(db, agentId, "dev", undefined),
          ).pipe(
            Effect.provide(
              Layer.merge(Layer.succeed(AgentSandbox, outputOf(running)), sandboxes.layer),
            ),
          );

        const held = Effect.flatMap(Clock.currentTimeMillis, (now) =>
          agentSandboxHeld(sandboxName, new Date(now), WORK_BEATS),
        );

        yield* polled(true);
        const whileRunning = yield* held;
        yield* TestClock.adjust(Duration.minutes(1));
        yield* polled(true);
        yield* TestClock.adjust(Duration.minutes(1));
        const afterMinutesOfPolling = yield* held;
        yield* polled(false);

        expect({ whileRunning, afterMinutesOfPolling, ended: yield* held }).toEqual({
          whileRunning: true,
          afterMinutesOfPolling: true,
          ended: false,
        });
      }),
  );
});
