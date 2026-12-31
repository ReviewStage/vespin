import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { readAgentRepositories } from "@repo/database/models/agent-repositories";
import { agentSandboxHeld, WORK_BEATS } from "@repo/database/models/agent-sandbox-holds";
import { recordAgentSandboxOpen } from "@repo/database/models/agent-sandboxes";
import { adoptedSessionSandbox } from "@repo/database/models/agent-session-sandboxes";
import {
  readRunActions,
  setRunActions,
} from "@repo/database/models/workspace-sandbox-script-store";
import { agentTable } from "@repo/database/schemas/agent";
import { conversations } from "@repo/database/schemas/storage";
import {
  getTestDB,
  openAccount,
  openAgentOnOwnTask,
  openWorkspace,
  registerRepositories,
  workspaceDb,
} from "@repo/database/testing";
import { AGENT_KIND } from "@repo/features/agent-wire";
import type { RunActionOutputAnswer } from "@repo/features/terminal-wire";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { MEMORY_PROVIDER, memorySandbox } from "@repo/sandbox/testing";
import { eq } from "drizzle-orm";
import { Clock, Duration, Effect, Layer, Result } from "effect";
import { TestClock } from "effect/testing";
import { HOSTED_REFUSAL } from "../http/http-effect.js";
import { LOCAL_AGENT_ENVIRONMENT } from "../testing/local-agent.js";
import { ranRunAction, runActionOutput } from "./run-actions.js";
import { AgentSandbox } from "./terminal/agent-sandbox.js";

const outputOf = (running: boolean) =>
  Layer.mock(AgentSandbox)({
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
          ).pipe(Effect.provide(Layer.merge(outputOf(running), sandboxes.layer)));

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

  it.effect(
    "an agent with no repository runs any of the workspace's actions in its repository's folder, and a Manager with none is refused",
    () =>
      Effect.gen(function* () {
        const { userId, agentId, sandboxName } = yield* openedRunningSandbox;
        const sandboxes = memorySandbox();
        sandboxes.stand({ name: sandboxName });

        const db = yield* Database;
        const asked = yield* memberDb(userId);

        const [row] = yield* db
          .update(agentTable)
          .set({ repository: null, cwd: "/workspace" })
          .where(eq(agentTable.id, agentId))
          .returning({ workspaceId: agentTable.organizationId });

        if (row === undefined) return yield* Effect.die("the agent just written is gone");

        yield* registerRepositories("acme/web");
        yield* setRunActions(
          yield* workspaceDb(userId, row.workspaceId, WORKSPACE_ROLE.OWNER),
          "acme/web",
          [{ label: "Dev server", command: "pnpm dev" }],
          new Date(yield* Clock.currentTimeMillis),
        );
        const [action] = yield* readRunActions(row.workspaceId, "acme/web");

        if (action === undefined) return yield* Effect.die("the action just written is gone");

        const ran: (readonly [string, string])[] = [];

        const sandbox = Layer.mock(AgentSandbox)({
          run: (_sessionId, { actionId, command, cwd }) => {
            ran.push([actionId, cwd]);

            return Effect.succeed(
              Result.succeed({ id: "shell-1", title: "Dev server", command, cwd, running: true }),
            );
          },
        });

        expect(yield* readAgentRepositories(userId, agentId)).toEqual([]);

        const pressed = ranRunAction(asked, agentId, action.id).pipe(
          Effect.provide(Layer.mergeAll(sandbox, sandboxes.layer, LOCAL_AGENT_ENVIRONMENT)),
          Effect.result,
        );

        const first = yield* pressed;

        yield* db
          .update(agentTable)
          .set({ kind: AGENT_KIND.MANAGER })
          .where(eq(agentTable.id, agentId));

        const asManager = yield* pressed;

        expect([Result.isSuccess(first), asManager, ran]).toEqual([
          true,
          Result.fail(HOSTED_REFUSAL.NOT_FOUND),
          [[action.id, "/workspace/acme/web"]],
        ]);
      }),
  );
});
