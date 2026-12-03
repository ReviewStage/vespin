import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { readAgent } from "@repo/database/models/agent-store";
import { createTask } from "@repo/database/models/task-store";
import { setWorkspaceAppRepositoryChecked } from "@repo/database/models/workspace-unchecked-app-repository-store";
import { managerChatMessage } from "@repo/database/schemas/manager-chat-message";
import { messages } from "@repo/database/schemas/storage";
import { getTestDB, joinWorkspace, openWorkspace } from "@repo/database/testing";
import { AGENT_KIND, AGENT_MACHINE } from "@repo/features/agent-wire";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import type { ManagerCreateRequest } from "@repo/features/manager-wire";
import { AGENT_DEFAULT_CHOICE, MODEL_PROVIDER } from "@repo/features/models-wire";
import { REPOSITORY_UNREACHED } from "@repo/features/repository-reach-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { eq } from "drizzle-orm";
import { Effect, Layer, Option, Result } from "effect";
import { MESSAGE_CHANNEL } from "../../core.js";
import { HOSTED_REFUSAL, repositoryNotReachable } from "../../http/http-effect.js";
import { modelCatalogOf } from "../../providers/model-catalog.js";
import { connectAgentApiKeys } from "../../testing/agent-credentials.js";
import {
  connectWorkspaceGitHub,
  githubReaching,
  type InstallationFixture,
  openGithubUser,
} from "../../testing/github-app-fake.js";
import {
  type AgentSessions,
  MACHINE_UP,
  SESSION_CANCEL_OUTCOME,
  SESSION_RESET_OUTCOME,
  SESSION_SEND_OUTCOME,
  type SessionMessage,
} from "../sessions/agent-sessions.js";
import { WorkspaceDriveFills } from "../workspace-drive.js";
import { startManager } from "./manager-start.js";
import { type StartAsk, startAgent } from "./start.js";

/** What every case runs over: the store, and sandboxes kept in memory. */
const SUITE = Layer.merge(getTestDB(), memorySandbox().layer);

/**
 * coder-start.test.ts -- an agent started on a task, by hand or as an automation's run starts one.
 *
 * The Start opens one agent on the task, on its repository, handed the
 * prompt, and a retry under its key is that agent and opens nothing again;
 * a member who did not make the task starts one as well, an account outside it starts nothing, and a
 * repository the workspace's installation does not reach is refused before
 * the harness is asked, and a Start whose session never opened leaves no agent. A Start
 * whose repository its workspace's drive does not hold yet is not held for
 * the drive: its first message goes on as its machine comes up. An agent started on a task moves it into progress from the
 * backlog or to do, and on a task stored in pilot mode it is a coder. The
 * agent's sessions are a fake, GitHub a script,
 * the catalog fixed, and the store PGlite. Synthetic accounts and words
 * throughout.
 */

const RELAY = { owner: "Acme", name: "Relay" } as const;
const RELAY_REPOSITORY = `${RELAY.owner}/${RELAY.name}`;

/** One installation for each test's workspace, since one installation connects to one workspace and the suite's tests share a database. */
const INSTALLATIONS: readonly InstallationFixture[] = Array.from({ length: 19 }, (_, index) => ({
  id: 8_000 + index,
  login: RELAY.owner,
  accountId: 80_000 + index,
  repositories: [RELAY],
}));

let installationsConnected = 0;

const TASK = "Find the flakiest test in CI this week and fix it.";

/** The agent's sessions, writing down the first message of every session opened. */
function fakeAgentSessions() {
  const opened: SessionMessage[] = [];

  const sessions: AgentSessions = {
    // Note that the machine is up at once, so the first message the Start queued goes as its boot answers.
    boot: () =>
      Effect.succeed({
        outcome: SESSION_SEND_OUTCOME.ACCEPTED,
        sessionId: `wrun_${randomUUID()}`,
        up: Effect.succeed(MACHINE_UP.READY),
      }),
    open: (message) =>
      Effect.sync(() => {
        opened.push(message);

        return { outcome: SESSION_SEND_OUTCOME.ACCEPTED, sessionId: `wrun_${randomUUID()}` };
      }),
    send: (sessionId, message) =>
      Effect.sync(() => {
        opened.push(message);

        return { outcome: SESSION_SEND_OUTCOME.ACCEPTED, sessionId, deliveryId: randomUUID() };
      }),
    cancel: () => Effect.succeed({ outcome: SESSION_CANCEL_OUTCOME.ACCEPTED }),
    reset: () => Effect.succeed({ outcome: SESSION_RESET_OUTCOME.RESET }),
  };

  const agentSessions = Effect.succeed(sessions);

  return { opened, sessions, agentSessions };
}

/** The catalog every Start is checked against. */
const catalog = modelCatalogOf([
  {
    id: AGENT_DEFAULT_CHOICE.model,
    name: "Claude Opus 5.5",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: ["low", "medium", "high", "max"],
  },
]);

/** Drive fills offered, as the web runtime offers them, so a Start sees a workspace's drive it could wait for: every test's drive holds nothing. */
const DRIVE_FILLS = Layer.succeed(WorkspaceDriveFills, {
  run: (effect) => Effect.runPromise(effect),
  image: Effect.succeed("agent-image:fixture"),
});

/** What a Start reaches beside the store: GitHub reaching the repository, drive fills, and the catalog. */
const services = Layer.mergeAll(githubReaching(INSTALLATIONS).layer, DRIVE_FILLS, catalog);

/** A workspace connected to an installation reaching the repository, and its owner. */
const openConnectedWorkspace = Effect.gen(function* () {
  const owner = yield* openGithubUser();
  yield* connectAgentApiKeys(owner);
  const workspaceId = yield* openWorkspace(owner);
  const installation = INSTALLATIONS[installationsConnected++];
  assert.ok(installation);
  yield* connectWorkspaceGitHub(workspaceId, installation);

  return { owner, workspaceId };
});

/** A Start handed the prompt on a task the owner makes in the workspace on the repository, under a fresh key. */
const promptAsk = (owner: string, workspaceId: string, repository = RELAY_REPOSITORY) =>
  Effect.map(
    createTask(owner, { organizationId: workspaceId, repository }),
    (made): StartAsk => ({
      taskId: made.id,
      prompt: TASK,
      idempotencyKey: randomUUID(),
      choice: undefined,
    }),
  );

it.layer(SUITE)("an agent started on a prompt", (it) => {
  it.effect(
    "a Start on no task opens one agent in the workspace on the repository it names, handed the prompt, a retry under its key opens nothing again, and an account outside the workspace starts nothing",
    () =>
      Effect.gen(function* () {
        const { owner, workspaceId } = yield* openConnectedWorkspace;
        const outsider = yield* openGithubUser();
        yield* connectAgentApiKeys(outsider);
        yield* openWorkspace(outsider);
        const { opened, agentSessions } = fakeAgentSessions();

        const ask: StartAsk = {
          taskId: null,
          workspaceId,
          repository: RELAY_REPOSITORY,
          prompt: TASK,
          idempotencyKey: randomUUID(),
          choice: undefined,
        };

        const first = yield* startAgent(agentSessions, owner, ask).pipe(Effect.provide(services));
        const again = yield* startAgent(agentSessions, owner, ask).pipe(Effect.provide(services));

        const refused = yield* Effect.result(
          startAgent(agentSessions, outsider, { ...ask, idempotencyKey: randomUUID() }).pipe(
            Effect.provide(services),
          ),
        );

        const agent = Option.getOrThrow(yield* readAgent(owner, first.agent.id));
        assert.deepEqual(
          [agent.taskId, agent.organizationId, agent.repository, agent.prompt],
          [null, workspaceId, RELAY_REPOSITORY, TASK],
        );
        assert.deepEqual([again.created, again.agent.id], [false, first.agent.id]);
        assert.ok(Result.isFailure(refused));
        assert.equal(refused.failure, HOSTED_REFUSAL.NOT_FOUND);
        assert.deepEqual(
          opened.map((message) => message.conversationId),
          [agent.conversationId],
        );
      }),
  );

  it.effect(
    "a Manager is made on no task as its creator's, named as asked, wearing the face picked, keeping the instructions written, in no repository whatever an older client's request names, its first turn opened on the script for those instructions, which its chat never shows, and an account outside the workspace makes none",
    () =>
      Effect.gen(function* () {
        const { owner, workspaceId } = yield* openConnectedWorkspace;
        const outsider = yield* openGithubUser();
        yield* connectAgentApiKeys(outsider);
        yield* openWorkspace(outsider);
        const { opened, agentSessions } = fakeAgentSessions();

        // Note that a released client still names the repositories its New Manager picked.
        const request: ManagerCreateRequest = {
          idempotencyKey: randomUUID(),
          workspaceId,
          name: "Billing",
          repositories: [RELAY_REPOSITORY],
          runsOn: { machine: AGENT_MACHINE.VERCEL },
          model: AGENT_DEFAULT_CHOICE.model,
          effort: "high",
          face: { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.PEACH },
          instructions: "Triage billing bugs first.",
        };

        const made = (userId: string) =>
          Effect.result(
            startManager(agentSessions, userId, request).pipe(Effect.provide(services)),
          );

        const outside = yield* made(outsider);
        const started = yield* made(owner);

        assert.ok(Result.isFailure(outside));
        assert.equal(outside.failure, HOSTED_REFUSAL.NOT_FOUND);
        assert.ok(Result.isSuccess(started));
        const agent = Option.getOrThrow(yield* readAgent(owner, started.success.agent.id));
        assert.deepEqual(
          [
            agent.kind,
            agent.taskId,
            agent.organizationId,
            agent.userId,
            agent.title,
            agent.prompt,
            agent.face,
            agent.repository,
            agent.instructions,
          ],
          [
            AGENT_KIND.MANAGER,
            null,
            workspaceId,
            owner,
            "Billing",
            null,
            { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.PEACH },
            null,
            "Triage billing bugs first.",
          ],
        );

        const db = yield* Database;

        const lines = yield* db
          .select({ metadata: messages.metadata })
          .from(messages)
          .where(eq(messages.conversationId, agent.conversationId));

        const chat = yield* db
          .select({ id: managerChatMessage.id })
          .from(managerChatMessage)
          .where(eq(managerChatMessage.agentId, agent.id));

        assert.deepEqual(
          [
            lines.map(({ metadata }) =>
              metadata !== null && "channel" in metadata ? metadata.channel : undefined,
            ),
            chat,
          ],
          [[MESSAGE_CHANNEL.APP], []],
          "its introduction is one line, the app's, which its chat holds no message of",
        );
        assert.equal(
          String(opened.find((each) => each.conversationId === agent.conversationId)?.message),
          [
            "Send exactly these as separate messages in your chat, filling in the braces:",
            "Hi, I'm Billing.",
            "I'll be in charge of {one line on what your instructions have you own}.",
            "How should I get started? I can {suggestion 1}, {suggestion 2}, or {suggestion 3}.",
            "Call `chat_send` once per line, in this order. Send the first two with no ask, and the last with a decide ask whose options are its three suggestions, recommending none.",
          ].join("\n"),
          "the kickoff is the script for a Manager with instructions, its name filled in",
        );
      }),
  );

  it.effect(
    "a Start on a task whose repository a member unchecked in the workspace since it was written is refused as not reachable and starts nothing",
    () =>
      Effect.gen(function* () {
        const { owner, workspaceId } = yield* openConnectedWorkspace;
        const ask = yield* promptAsk(owner, workspaceId);
        yield* setWorkspaceAppRepositoryChecked(
          owner,
          workspaceId,
          RELAY_REPOSITORY,
          false,
          new Date(),
        );
        const { opened, agentSessions } = fakeAgentSessions();

        const refused = yield* Effect.result(
          startAgent(agentSessions, owner, ask).pipe(Effect.provide(services)),
        );

        assert.ok(Result.isFailure(refused));
        assert.deepEqual(
          refused.failure,
          repositoryNotReachable({
            reason: REPOSITORY_UNREACHED.UNCHECKED,
            repository: RELAY_REPOSITORY,
          }),
        );
        assert.equal(opened.length, 0);
      }),
  );

  it.effect(
    "a member who did not make the task starts one on it, and an account outside its workspace starts nothing and opens no session",
    () =>
      Effect.gen(function* () {
        const { owner, workspaceId } = yield* openConnectedWorkspace;
        const ask = yield* promptAsk(owner, workspaceId);
        const teammate = yield* openGithubUser();
        yield* connectAgentApiKeys(teammate);
        yield* joinWorkspace(workspaceId, teammate);
        const outsider = yield* openGithubUser();
        yield* connectAgentApiKeys(outsider);
        yield* openWorkspace(outsider);
        const { opened, agentSessions } = fakeAgentSessions();

        const theirs = yield* startAgent(agentSessions, teammate, ask).pipe(
          Effect.provide(services),
        );

        const refused = yield* Effect.result(
          startAgent(agentSessions, outsider, { ...ask, idempotencyKey: randomUUID() }).pipe(
            Effect.provide(services),
          ),
        );

        assert.equal(theirs.agent.organizationId, workspaceId);
        assert.ok(Result.isFailure(refused));
        assert.equal(refused.failure, HOSTED_REFUSAL.NOT_FOUND);
        assert.equal(opened.length, 1, "only the member's Start opened a session");
      }),
  );
});
