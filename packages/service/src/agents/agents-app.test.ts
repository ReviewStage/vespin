import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { createAgent, readAgent, updateAgentBranch } from "@repo/database/models/agent-store";
import { createTask, saveDescriptionText } from "@repo/database/models/task-store";
import { agentTable } from "@repo/database/schemas/agent";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { getTestDB, openedPullRequest, startTask } from "@repo/database/testing";
import { HOSTED_API_ERROR } from "@repo/features";
import { REPLAY_STEP_KIND, REPLAY_VALUE_FORM } from "@repo/features/agent-replay";
import {
  agentAnswerSchema,
  agentListAnswerSchema,
  CHECK_SUMMARY,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import type { WireBoundaryInput } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { afterEach, vi } from "vitest";
import { MESSAGE_ROLE } from "../core.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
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
  TASK_AGENTS,
  text,
  transcriptRow,
} from "../testing/agents-app-support.js";
import type { RepositoryScript } from "../testing/github-app-fake.js";

/**
 * The coding-agent routes, answered by the group the way a function answers
 * them, over a real dialect: a Start is one agent whose harness session opens
 * with the description as its first message, a retry under the same key is that
 * agent and opens nothing again, the list reads each agent's status from its
 * newest turn, the transcript answers the conversation's rows past a cursor,
 * and a Stop is the harness's cancel of the turn under way and the row's stamp. The harness
 * is a fake at the client's boundary, GitHub a script, the catalog fixed,
 * and the store PGlite. Synthetic accounts, bearers, tasks, and words
 * throughout.
 */

it.layer(getTestDB())("starting an agent from another", (it) => {
  /** A source agent on the owner's plan, on a choice and servers of its own, with a transcript of two turns, a branch, and a pull request, its GitHub answering as given. */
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
    "a continue is handed the description as it stands now and every step after the source's brief, its reasoning left out, on the source's choice and servers, and names where it came from",
    () =>
      Effect.gen(function* () {
        const { owner, task, ask, agentSessions, source } = yield* sourceAgent;
        yield* saveDescriptionText(owner, task.id, "## Goal\n\nInvite by link.\n");

        const started = readAnswer(
          agentAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
          yield* ask(
            startAs(owner, task.id, { idempotencyKey: randomUUID(), from: { agentId: source.id } }),
          ),
        ).agent;

        const { text: handed, parts } = openedParts(agentSessions);

        assert.deepEqual(started.from, { agentId: source.id, steps: 5, totalSteps: 5 });
        assert.deepEqual(
          [started.model, started.effort, started.disabledServers],
          [SOL, "low", [INTEGRATION_PROVIDER.LINEAR]],
        );
        assert.equal(parts.brief, "# Teammate invitations\n\n## Goal\n\nInvite by link.\n");
        assert.deepEqual(
          parts.replay?.steps.map((step) => [step.kind, step.summary]),
          [
            [REPLAY_STEP_KIND.LINE, "The developer: Use the mailer."],
            [REPLAY_STEP_KIND.SAID, "Said: On it."],
            [REPLAY_STEP_KIND.TOOL, "Ran: pnpm test"],
            [REPLAY_STEP_KIND.LINE, "The developer: Also add tests."],
            [REPLAY_STEP_KIND.SAID, "Said: Done."],
          ],
        );
        assert.match(parts.replay?.steps[2]?.words ?? "", /Result: ok/u);
        // A call names the tool it called, and a line when it was sent, which the replay card draws them by.
        assert.deepEqual(
          [
            parts.replay?.steps[2]?.tool,
            parts.replay?.steps[2]?.inputForm,
            parts.replay?.steps[2]?.outputForm,
          ],
          ["bash", REPLAY_VALUE_FORM.JSON, REPLAY_VALUE_FORM.TEXT],
        );
        assert.ok(
          parts.replay?.steps
            .filter((step) => step.kind === REPLAY_STEP_KIND.LINE)
            .every((step) => Number.isSafeInteger(step.at)),
        );
        assert.match(parts.replay?.preamble ?? "", /You continue the work/u);
        assert.ok(parts.replay?.preamble.includes(PUBLISHED.branch));
        assert.match(
          parts.replay?.preamble ?? "",
          /what it had not pushed could not be copied from its sandbox/u,
          "a source that never opened a sandbox is taken up from the branch it pushed",
        );
        assert.ok(parts.replay?.preamble.includes(`/pull/${PUBLISHED.number}`));
        assert.doesNotMatch(handed, /A thought of its own/u);
        const stored = Option.getOrThrow(yield* readAgent(owner, started.id));
        assert.equal(
          stored.descriptionSnapshot,
          handed,
          "the agent keeps the first message it was handed",
        );

        const listed = readAnswer(
          agentListAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(request(TASK_AGENTS, owner, { id: task.id })),
        );

        const fromOf = new Map(listed.agents.map((agent) => [agent.id, agent.from]));
        assert.deepEqual(
          [fromOf.has(source.id), fromOf.get(source.id), fromOf.get(started.id)],
          [true, undefined, { agentId: source.id, steps: 5, totalSteps: 5 }],
        );
      }),
  );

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
        yield* transcriptRow(source, 4, MESSAGE_ROLE.ASSISTANT, [text("Fixed the clock read.")]);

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
          "Said: Fixed the clock read.",
        ]);
        assert.equal(
          stored.prompt,
          openedParts(agentSessions).text,
          "it keeps the message it was handed",
        );
        assert.deepEqual(continued.from, { agentId: source.id, steps: 3, totalSteps: 3 });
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

        // A source on a task in no repository is continued on that task, in none.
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

        // The same path from an agent on a task starts on that task, as the task's own Start would.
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

        // A retry is answered with the agent its key made though the source is gone since.
        yield* Database.use((db) => db.delete(agentTable).where(eq(agentTable.id, source.id)));

        const retried = readAnswer(
          agentAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* startFromAs(owner, source.id, continueBody),
        ).agent;

        assert.equal(retried.id, continued.id);
      }),
  );
});
