import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import { Database } from "@repo/database/core/query";
import { listPendingApprovals, recordApprovalAsked } from "@repo/database/models/agent-approvals";
import { readAgent } from "@repo/database/models/agent-store";
import { agentTable } from "@repo/database/schemas/agent";
import { conversations } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { getTestDB } from "@repo/database/testing";
import { HOSTED_API_ERROR } from "@repo/features";
import {
  AGENT_PERMISSION_MODE,
  APPROVAL_ANSWER,
  APPROVAL_STATUS,
  approvalAnswerAnswerSchema,
  CONNECTION_CHOICE,
  PERMISSION_MODE_APPLIES,
  TOOL_ALWAYS_SERVED,
} from "@repo/features/agent-approval-wire";
import { AGENT_KIND, agentAnswerSchema } from "@repo/features/agent-wire";
import { CLIENT_HEADER } from "@repo/features/client-identity";
import { NO_EFFORT } from "@repo/features/models-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { eq } from "drizzle-orm";
import { Clock, Effect, Layer, Option } from "effect";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import {
  AGENT,
  fakeAgentSessions,
  messagedAgent,
  openTask,
  readAnswer,
  refusal,
  request,
  startAs,
} from "../testing/agents-app-support.js";
import { launchModeOn } from "./coder-host/permission-mode.js";

const SUITE = Layer.merge(getTestDB(), memorySandbox().layer);

const approvalPath = (approvalId: string) => `/api/agents/{id}/approvals/${approvalId}`;

const asked = (
  started: Effect.Success<ReturnType<typeof messagedAgent>>,
  requestId: string,
  connection?: string,
  choices?: readonly string[],
) =>
  Effect.gen(function* () {
    yield* recordApprovalAsked({
      conversationId: started.target.conversationId,
      turnId: started.turnId,
      requestId,
      toolUseId: `toolu_${requestId}`,
      subagentId: null,
      toolName: "Bash",
      title: "Run git push --force?",
      description: null,
      input: { command: "git push --force" },
      commandPrefix: null,
      ...(connection === undefined ? undefined : { connection }),
      ...(choices === undefined ? undefined : { choices }),
      at: new Date(yield* Clock.currentTimeMillis),
    });
    const pending = yield* listPendingApprovals(started.owner, started.agent.id);
    const ask = pending.find((each) => each.requestId === requestId);
    assert.ok(ask !== undefined);

    return ask.id;
  });

it.layer(SUITE)("an agent's permission mode and its asks", (it) => {
  it.effect(
    "a mode that asks takes on a Claude Code agent from its next turn, and is taken for a Codex agent",
    () =>
      Effect.gen(function* () {
        const started = yield* messagedAgent(fakeAgentSessions(), undefined);
        const { agent, ask, owner } = started;

        const changed = (as: string, permissionMode: string) =>
          ask(request(AGENT, as, { method: "PATCH", id: agent.id, body: { permissionMode } }));

        const taken = readAnswer(
          agentAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* changed(owner, AGENT_PERMISSION_MODE.ASK),
        );

        yield* Database.use((db) =>
          db
            .update(conversations)
            .set({ runtime: CONVERSATION_RUNTIME.CODEX })
            .where(eq(conversations.id, started.target.conversationId)),
        );

        const onCodex = readAnswer(
          agentAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* changed(owner, AGENT_PERMISSION_MODE.AUTO),
        );

        const backToFull = readAnswer(
          agentAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* changed(owner, AGENT_PERMISSION_MODE.FULL_ACCESS),
        );

        assert.equal(taken.agent.permissionMode, AGENT_PERMISSION_MODE.ASK);
        assert.equal(taken.permissionModeApplies, PERMISSION_MODE_APPLIES.NEXT_TURN);
        assert.equal(onCodex.agent.permissionMode, AGENT_PERMISSION_MODE.AUTO);
        assert.equal(backToFull.agent.permissionMode, undefined);
      }),
  );

  it.effect(
    "a Manager stored on a mode that asks still launches in Full access, and a mode an older client sends it is taken as Full access",
    () =>
      Effect.gen(function* () {
        const started = yield* messagedAgent(fakeAgentSessions(), undefined);
        const { agent, ask, owner } = started;

        yield* Database.use((db) =>
          db
            .update(agentTable)
            .set({
              kind: AGENT_KIND.MANAGER,
              taskId: null,
              permissionMode: AGENT_PERMISSION_MODE.ASK,
            })
            .where(eq(agentTable.id, agent.id)),
        );

        const storedAsking = yield* launchModeOn(
          Option.getOrThrow(yield* readAgent(owner, agent.id)),
          { permissionModes: true },
          RUNNER_HARNESS.CLAUDE_CODE,
        );

        const changed = readAnswer(
          agentAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(
            request(AGENT, owner, {
              method: "PATCH",
              id: agent.id,
              body: { permissionMode: AGENT_PERMISSION_MODE.AUTO },
            }),
          ),
        );

        const kept = Option.getOrThrow(yield* readAgent(owner, agent.id)).permissionMode;

        expect([storedAsking, changed.agent.permissionMode, kept]).toEqual([
          undefined,
          undefined,
          AGENT_PERMISSION_MODE.FULL_ACCESS,
        ]);
      }),
  );

  it.effect("a member outside the agent's workspace does not find its ask", () =>
    Effect.gen(function* () {
      const agentSessions = fakeAgentSessions();
      const started = yield* messagedAgent(agentSessions, { running: true });
      const { agent, ask, other, owner } = started;
      const approvalId = yield* asked(started, "request-1");

      const answer = () =>
        ask(
          request(approvalPath(approvalId), other, {
            method: "POST",
            id: agent.id,
            body: { answer: APPROVAL_ANSWER.ALLOW },
          }),
        );

      const outside = yield* answer();

      assert.deepEqual(outside, refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND));
      assert.deepEqual(agentSessions.answered, []);
      assert.equal((yield* listPendingApprovals(owner, agent.id)).length, 1);
    }),
  );

  it.effect(
    "an answer to a connection's confirmation is kept for the waiting call, never written to the runner, and allows it once",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const started = yield* messagedAgent(agentSessions, { running: true });
        const { agent, ask, owner } = started;
        const approvalId = yield* asked(started, "request-gmail", "gmail");

        const answered = readAnswer(
          approvalAnswerAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(
            request(approvalPath(approvalId), owner, {
              method: "POST",
              id: agent.id,
              body: { answer: APPROVAL_ANSWER.ALLOW_FOR_AGENT },
            }),
          ),
        );

        assert.equal(answered.approval.status, APPROVAL_STATUS.ALLOWED);
        assert.deepEqual(agentSessions.answered, []);
      }),
  );

  it.effect(
    "Always allow for a tool Google offered reads as such to a client that knows it, and as Always allowed to an older one",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const started = yield* messagedAgent(agentSessions, { running: true });
        const { agent, ask, owner } = started;

        const approvalId = yield* asked(started, "request-gmail-read", "gmail", [
          CONNECTION_CHOICE.ALLOW_ONCE,
          CONNECTION_CHOICE.ALLOW_TOOL_ALWAYS,
          CONNECTION_CHOICE.DENY_ONCE,
        ]);

        const answering = (answer: string) =>
          request(approvalPath(approvalId), owner, {
            method: "POST",
            id: agent.id,
            body: { answer },
          });

        const answered = readAnswer(
          approvalAnswerAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(answering(APPROVAL_ANSWER.ALLOW_FOR_TOOL)),
        );

        const fromOlder = answering(APPROVAL_ANSWER.ALLOW);
        fromOlder.headers.set(CLIENT_HEADER.CLIENT, "desktop/1.0.0");
        fromOlder.headers.set(
          CLIENT_HEADER.API_VERSION,
          String(TOOL_ALWAYS_SERVED.API_VERSION - 1),
        );
        const older = yield* ask(fromOlder);

        expect([answered.approval.status, older]).toEqual([
          APPROVAL_STATUS.ALLOWED_FOR_TOOL,
          {
            status: HOSTED_HTTP_STATUS.CONFLICT,
            body: {
              error: HOSTED_API_ERROR.APPROVAL_SETTLED,
              approvalStatus: APPROVAL_STATUS.ALLOWED_FOR_AGENT,
            },
          },
        ]);
        assert.deepEqual(agentSessions.answered, []);
      }),
  );

  it.effect(
    "a Start that names Ask for a Cursor agent, whose harness asks nobody, starts it on Auto rather than full access",
    () =>
      Effect.gen(function* () {
        const { ask, owner, task } = yield* openTask();

        const started = readAnswer(
          agentAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
          yield* ask(
            startAs(owner, task.id, {
              idempotencyKey: randomUUID(),
              model: "cursor/composer-2.5",
              effort: NO_EFFORT,
              permissionMode: AGENT_PERMISSION_MODE.ASK,
            }),
          ),
        );

        assert.equal(started.agent.runtime, CONVERSATION_RUNTIME.CURSOR);
        assert.equal(started.agent.permissionMode, AGENT_PERMISSION_MODE.AUTO);
      }),
  );
});
