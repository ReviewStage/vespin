import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { writeAccountPreferences } from "@repo/database/models/account-store";
import { createAgent, readAgent, updateAgentBranch } from "@repo/database/models/agent-store";
import { registerDevice } from "@repo/database/models/device-store";
import { agentTable } from "@repo/database/schemas/agent";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import {
  createTask,
  DEVICE_LAYOUT,
  getTestDB,
  openedPullRequest,
  startTask,
} from "@repo/database/testing";
import { HOSTED_API_ERROR } from "@repo/features";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  AGENT_BOUNDS,
  AGENT_MACHINE,
  agentAnswerSchema,
  CHECK_SUMMARY,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { RUN_STATUS } from "@repo/features/turn-run";
import type { WireBoundaryInput } from "@repo/wire";
import { TOOL_PART_STATE, toolPartType } from "@repo/wire/ui-messages";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { afterEach, expect, vi } from "vitest";
import { MESSAGE_ROLE } from "../core.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { endedAt } from "../testing/agent-turns.js";
import {
  AGENT_STARTS,
  type fakeAgentSessions,
  openedParts,
  openTask,
  PUBLISHED,
  RELAY_FULL_NAME,
  readAnswer,
  refusal,
  request,
  SOL,
  startAs,
  text,
  transcriptRow,
} from "../testing/agents-app-support.js";
import type { RepositoryScript } from "../testing/github-app-fake.js";

it.layer(getTestDB())("starting an agent from another", (it) => {
  const sourceAgentOn = (
    github?: RepositoryScript,
    agentSessions?: ReturnType<typeof fakeAgentSessions>,
  ) =>
    Effect.gen(function* () {
      const opened = yield* openTask({
        ...(github === undefined ? undefined : { github }),
        ...(agentSessions === undefined ? undefined : { agentSessions }),
      });

      const source = readAnswer(
        agentAnswerSchema,
        HOSTED_HTTP_STATUS.CREATED,
        yield* opened.ask(
          startAs(opened.owner, opened.task.id, {
            idempotencyKey: randomUUID(),
            model: SOL,
            effort: "low",
            disabledServers: [INTEGRATION_PROVIDER.LINEAR],
          }),
        ),
      ).agent;

      const stored = Option.getOrThrow(yield* readAgent(opened.owner, source.id));
      yield* transcriptRow(stored, 2, MESSAGE_ROLE.USER, [text("Use the mailer.")]);

      const firstTurn = yield* transcriptRow(stored, 3, MESSAGE_ROLE.ASSISTANT, [
        { type: "reasoning", text: "A thought of its own.", state: "done" },
        text("On it."),
        {
          type: "tool-bash",
          toolCallId: "call-1",
          state: "output-available",
          input: { command: "pnpm test" },
          output: "ok",
        },
      ]);

      const laterLine = yield* transcriptRow(stored, 4, MESSAGE_ROLE.USER, [
        text("Also add tests."),
      ]);

      yield* transcriptRow(stored, 5, MESSAGE_ROLE.ASSISTANT, [text("Done.")]);
      yield* updateAgentBranch(opened.owner, source.id, PUBLISHED.branch);
      yield* openedPullRequest(
        opened.owner,
        source.id,
        {
          number: PUBLISHED.number,
          title: "Expire teammate invitations",
          url: `https://github.com/${RELAY_FULL_NAME}/pull/${PUBLISHED.number}`,
          state: PULL_REQUEST_STATE.OPEN,
          checks: CHECK_SUMMARY.NONE,
          additions: 4,
          deletions: 1,
          changedFiles: 1,
        },
        stored.repository ?? RELAY_FULL_NAME,
        PUBLISHED.branch,
      );

      return { ...opened, source, stored, firstTurn, laterLine };
    });

  const sourceAgent = sourceAgentOn();

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.effect(
    "a source on another plan, or one the account does not reach, is refused as naming nothing, and a prompt beside a source as invalid",
    () =>
      Effect.gen(function* () {
        const { owner, other, task, ask, agentSessions, source } = yield* sourceAgent;
        const elsewhere = yield* startTask(owner, { name: "Billing", repository: RELAY_FULL_NAME });

        const away = Option.getOrThrow(
          yield* createAgent(owner, {
            taskId: elsewhere.id,
            descriptionSnapshot: "# Billing",
            prompt: null,
            idempotencyKey: randomUUID(),
            model: SOL,
            effort: "low",
            repository: RELAY_FULL_NAME,
            runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          }),
        ).agent;

        const opened = agentSessions.opened.length;

        assert.deepEqual(
          yield* ask(
            startAs(owner, task.id, { idempotencyKey: randomUUID(), from: { agentId: away.id } }),
          ),
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
        assert.deepEqual(
          yield* ask(
            startAs(other, task.id, { idempotencyKey: randomUUID(), from: { agentId: source.id } }),
          ),
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
        assert.deepEqual(
          yield* ask(
            startAs(owner, task.id, {
              idempotencyKey: randomUUID(),
              task: "Do it again.",
              from: { agentId: source.id },
            }),
          ),
          refusal(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.INVALID_REQUEST),
        );
        assert.equal(agentSessions.opened.length, opened);
      }),
  );

  it.effect(
    "a Start keyed by an agent handed a prompt continues it on its task on the task's repository and forks it at one of its messages there, a retry answering the agent it made, even once the source is gone; a body naming another source, an account outside the workspace, and another task's Start naming it start nothing; a source on a task in no repository is continued in none; and one keyed by an agent handed the description starts on that task",
    () =>
      Effect.gen(function* () {
        const { owner, other, task, ask, agentSessions } = yield* openTask();
        const BRIEF = "Sweep the flaky tests.";

        const sweep = yield* createTask(owner, {
          organizationId: task.workspaceId,
          name: "Flaky tests",
          repository: RELAY_FULL_NAME,
        });

        const made = yield* createAgent(owner, {
          taskId: sweep.id,
          descriptionSnapshot: null,
          prompt: BRIEF,
          idempotencyKey: randomUUID(),
          model: SOL,
          effort: "low",
          repository: RELAY_FULL_NAME,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        const source = Option.getOrThrow(made).agent;
        yield* transcriptRow(source, 1, MESSAGE_ROLE.USER, [text(BRIEF)]);

        const firstTurn = yield* transcriptRow(source, 2, MESSAGE_ROLE.ASSISTANT, [
          text("Fixed the shared temp dir."),
        ]);

        yield* transcriptRow(source, 3, MESSAGE_ROLE.USER, [text("Now the clock.")]);
        const command = `echo \\\n${"go ".repeat(5_000)}`;

        yield* transcriptRow(source, 4, MESSAGE_ROLE.ASSISTANT, [
          {
            type: toolPartType(AGENT_TOOL.BASH),
            toolCallId: "call-transfer",
            state: TOOL_PART_STATE.OUTPUT_AVAILABLE,
            input: { command },
            output: { exitCode: 0 },
          },
          text("Fixed the clock read."),
        ]);

        yield* endedAt(source, RUN_STATUS.FAILED, Date.now());

        const startFromAs = (bearer: string, agentId: string, body: WireBoundaryInput) =>
          ask(request(AGENT_STARTS, bearer, { method: "POST", id: agentId, body }));

        const replayed = () =>
          (openedParts(agentSessions).parts.replay?.steps ?? []).map((step) => step.summary);

        const key = randomUUID();
        const continueBody = { idempotencyKey: key, from: { agentId: source.id } };

        const continued = readAnswer(
          agentAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
          yield* startFromAs(owner, source.id, continueBody),
        ).agent;

        const stored = Option.getOrThrow(yield* readAgent(owner, continued.id));
        assert.deepEqual(
          [stored.taskId, stored.organizationId, stored.repository, stored.descriptionSnapshot],
          [sweep.id, task.workspaceId, RELAY_FULL_NAME, null],
        );
        assert.equal(openedParts(agentSessions).parts.brief, BRIEF);
        assert.deepEqual(replayed(), [
          "Said: Fixed the shared temp dir.",
          "The developer: Now the clock.",
          `Ran: echo \\ ${"go ".repeat(5_000).slice(0, 152)}…`,
          "Said: Fixed the clock read.",
        ]);
        const input = openedParts(agentSessions).parts.replay?.steps[2]?.input ?? "";
        expect(input.length).toBeLessThanOrEqual(AGENT_BOUNDS.MAX_PART_CHARS);
        expect(JSON.parse(input).command).toMatch(
          /^echo \\\n(?:go )+.*…\[\d+ characters omitted\]….*(?:go )+$/u,
        );
        assert.equal(
          stored.prompt,
          openedParts(agentSessions).text,
          "it keeps the message it was handed",
        );
        assert.deepEqual(continued.from, { agentId: source.id, steps: 4, totalSteps: 4 });
        const archived = Option.getOrThrow(yield* readAgent(owner, source.id));
        assert.ok(archived.archivedAt !== null, "the agent it continued is archived");
        const opened = agentSessions.opened.length;

        const again = readAnswer(
          agentAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* startFromAs(owner, source.id, continueBody),
        ).agent;

        assert.equal(again.id, continued.id);
        assert.equal(agentSessions.opened.length, opened, "a retry opens no session");
        assert.deepEqual(
          yield* startFromAs(owner, source.id, {
            idempotencyKey: key,
            from: { agentId: source.id, messageId: firstTurn },
          }),
          refusal(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.INVALID_REQUEST),
          "a key reused for another Start is refused, never answered with the first's agent",
        );
        assert.deepEqual(
          yield* startFromAs(owner, source.id, { ...continueBody, model: SOL }),
          refusal(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.INVALID_REQUEST),
          "a retry naming a model without its effort is refused as the first would be",
        );

        const forked = readAnswer(
          agentAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
          yield* startFromAs(owner, source.id, {
            idempotencyKey: randomUUID(),
            from: { agentId: source.id, messageId: firstTurn },
          }),
        ).agent;

        assert.equal(forked.taskId, sweep.id);
        assert.deepEqual(replayed(), ["Said: Fixed the shared temp dir."]);

        const before = agentSessions.opened.length;
        assert.deepEqual(
          yield* startFromAs(owner, continued.id, {
            idempotencyKey: randomUUID(),
            from: { agentId: source.id },
          }),
          refusal(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.INVALID_REQUEST),
        );
        assert.deepEqual(
          yield* startFromAs(other, source.id, {
            idempotencyKey: randomUUID(),
            from: { agentId: source.id },
          }),
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
        assert.deepEqual(
          yield* ask(
            startAs(owner, task.id, { idempotencyKey: randomUUID(), from: { agentId: source.id } }),
          ),
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
          "a task's Start refuses a source on another task rather than starting afresh",
        );
        assert.equal(agentSessions.opened.length, before);

        const bareTask = yield* createTask(owner, { organizationId: task.workspaceId });

        const bare = yield* createAgent(owner, {
          taskId: bareTask.id,
          descriptionSnapshot: null,
          prompt: "Talk the release through.",
          idempotencyKey: randomUUID(),
          model: SOL,
          effort: "low",
          repository: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        const bareId = Option.getOrThrow(bare).agent.id;

        const fromBare = readAnswer(
          agentAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
          yield* startFromAs(owner, bareId, {
            idempotencyKey: randomUUID(),
            from: { agentId: bareId },
          }),
        ).agent;

        const bareStored = Option.getOrThrow(yield* readAgent(owner, fromBare.id));
        assert.deepEqual(
          [bareStored.taskId, bareStored.organizationId, bareStored.repository],
          [bareTask.id, task.workspaceId, null],
        );

        const onTask = readAnswer(
          agentAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
          yield* ask(startAs(owner, task.id, { idempotencyKey: randomUUID() })),
        ).agent;

        const fromTask = readAnswer(
          agentAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
          yield* startFromAs(owner, onTask.id, {
            idempotencyKey: randomUUID(),
            from: { agentId: onTask.id },
          }),
        ).agent;

        assert.equal(fromTask.taskId, task.id);
        assert.equal(Option.getOrThrow(yield* readAgent(owner, fromTask.id)).taskId, task.id);

        yield* Database.use((db) => db.delete(agentTable).where(eq(agentTable.id, source.id)));

        const retried = readAnswer(
          agentAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* startFromAs(owner, source.id, continueBody),
        ).agent;

        assert.equal(retried.id, continued.id);
      }),
  );

  it.effect(
    "a source that ran in a device's folder is left unarchived, so its folder stays on the device",
    () =>
      Effect.gen(function* () {
        const { owner, task, ask } = yield* openTask();
        const deviceId = randomUUID();
        yield* registerDevice(owner, { id: deviceId, name: "Studio", ...DEVICE_LAYOUT });

        const made = yield* createAgent(owner, {
          taskId: task.id,
          descriptionSnapshot: null,
          prompt: "Sweep the flaky tests.",
          idempotencyKey: randomUUID(),
          model: SOL,
          effort: "low",
          repository: RELAY_FULL_NAME,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          machine: AGENT_MACHINE.DEVICE,
          deviceId,
        });

        const source = Option.getOrThrow(made).agent;
        yield* endedAt(source, RUN_STATUS.FAILED, Date.now());

        readAnswer(
          agentAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
          yield* ask(
            startAs(owner, task.id, {
              idempotencyKey: randomUUID(),
              from: { agentId: source.id },
              runsOn: { machine: AGENT_MACHINE.VERCEL },
            }),
          ),
        );

        expect(Option.getOrThrow(yield* readAgent(owner, source.id)).archivedAt).toBeNull();
      }),
  );
});

it.layer(getTestDB())("a new agent's servers", (it) => {
  it.effect("a member's stored new-agent servers pick no longer turns any server off", () =>
    Effect.gen(function* () {
      const { owner, task, ask } = yield* openTask();
      yield* writeAccountPreferences(yield* memberDb(owner), {
        newAgentServersOff: JSON.stringify([INTEGRATION_PROVIDER.LINEAR]),
      });

      const started = readAnswer(
        agentAnswerSchema,
        HOSTED_HTTP_STATUS.CREATED,
        yield* ask(
          startAs(owner, task.id, { idempotencyKey: randomUUID(), model: SOL, effort: "low" }),
        ),
      ).agent;

      expect(Option.getOrThrow(yield* readAgent(owner, started.id)).disabledServers).toEqual([]);
    }),
  );
});
