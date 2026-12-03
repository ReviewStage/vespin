/**
 * agents-app-routes.test.ts -- the coding-agent routes' Start, list, transcript, and Stop, a blank agent, and an agent's pictures, over a fake harness and a real dialect.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { readAccountPreferences } from "@repo/database/models/account-store";
import { readAgent, readAgentByKey } from "@repo/database/models/agent-store";
import { registerDevice } from "@repo/database/models/device-store";
import { childConversationId } from "@repo/database/models/ids";
import { sentLineStands } from "@repo/database/models/message-reads";
import { storeWriter } from "@repo/database/models/writer";
import { agentTable } from "@repo/database/schemas/agent";
import { descriptionRevision } from "@repo/database/schemas/description-revision";
import { conversations, messages } from "@repo/database/schemas/storage";
import { task as taskTable } from "@repo/database/schemas/task";
import { CONVERSATION_KIND } from "@repo/database/storage-vocabulary";
import {
  DEVICE_LAYOUT,
  getTestDB,
  joinWorkspace,
  openWorkspace,
  startTask,
} from "@repo/database/testing";
import { HOSTED_API_ERROR } from "@repo/features";
import {
  AGENT_BOUNDS,
  AGENT_BRIEF,
  AGENT_KIND,
  AGENT_MACHINE,
  AGENT_STATUS,
  type AgentTranscriptMessage,
  agentAnswerSchema,
  agentListAnswerSchema,
  agentMessagesAnswerSchema,
  agentNewestAnswerSchema,
  agentOlderAnswerSchema,
  agentPageAnswerSchema,
  agentPartAnswerSchema,
  LOCAL_AGENT_REFUSAL,
  PART_CUT_FIELD,
  TRANSCRIPT_PARTS_QUERY,
  VOICE_SPEAKER,
  type VoiceSpeaker,
} from "@repo/features/agent-wire";
import { INBOX_IMAGE_TYPE, inboxAnswerSchema } from "@repo/features/inbox-wire";
import { transcriptNowAnswerSchema } from "@repo/features/live-wire";
import { AGENT_DEFAULT_CHOICE } from "@repo/features/models-wire";
import { REPOSITORY_UNREACHED } from "@repo/features/repository-reach-wire";
import {
  heldTaskListAnswerSchema,
  TASK_STATUS,
  taskStartAnswerSchema,
} from "@repo/features/task-wire";
import { TURN_STATUS } from "@repo/wire";
import { eq, sql } from "drizzle-orm";
import { DateTime, Duration, Effect, Option } from "effect";
import { TestClock } from "effect/testing";
import { isRecord, isWireString, MESSAGE_AUTHOR, MESSAGE_ROLE, TURN_ORIGIN } from "../core.js";
import { LINK_OUTCOME } from "../github/github-installations.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { keepPictureBytesOne } from "../storage/attachment-keeps.js";
import {
  AGENT,
  AGENT_GITHUB_IMAGE,
  AGENT_MESSAGES,
  AGENT_NEWEST,
  AGENT_PICTURE,
  type Answer,
  fakeAgentSessions,
  freshInstallation,
  messagedAgent,
  ORIGIN,
  openTask,
  picture,
  RELAY_FULL_NAME,
  reachRequests,
  readAnswer,
  refusal,
  request,
  SAVED,
  SCRIPTED_SVG,
  SNAPSHOT,
  sessionCookieOf,
  standing,
  startAs,
  startedAgent,
  TASK,
  TASK_AGENTS,
  TASK_INBOX,
  TASKS,
  text,
  transcriptRow,
  WORKSPACE_AGENTS,
} from "../testing/agents-app-support.js";
import { openedPagePolicy, SANDBOXED_PAGE } from "../testing/content-policy.js";
import {
  connectWorkspaceGitHub,
  githubReaching,
  openGithubUser,
} from "../testing/github-app-fake.js";
import { harnessFor } from "../testing/native-harness-fake.js";
import { CODER } from "./coder-host/bounds.js";
import { CODER_TOOL_SET } from "./coder-host/tool-set.js";
import { SESSION_TURN } from "./sessions/agent-sessions.js";

it.layer(getTestDB())("the coding-agent routes", (it) => {
  it.effect(
    "a workspace's agents are listed newest first for a member, narrowed to a repository whatever its case, and refused for an account outside it or a list naming no workspace",
    () =>
      Effect.gen(function* () {
        const { owner, other, task, ask } = yield* openTask();

        const start = () =>
          Effect.map(
            ask(
              request(TASK_AGENTS, owner, {
                method: "POST",
                id: task.id,
                body: { idempotencyKey: randomUUID() },
              }),
            ),
            (started) =>
              readAnswer(agentAnswerSchema, HOSTED_HTTP_STATUS.CREATED, started).agent.id,
          );

        const first = yield* start();
        yield* TestClock.adjust(Duration.seconds(1));
        const second = yield* start();

        const listed = (by: string, query: Readonly<Record<string, string>>) => {
          const url = new URL(WORKSPACE_AGENTS, ORIGIN);

          for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value);

          return ask(new Request(url, { headers: { authorization: `Bearer ${by}` } }));
        };

        const ids = (answered: Answer) =>
          readAnswer(agentListAnswerSchema, HOSTED_HTTP_STATUS.OK, answered).agents.map(
            (agent) => agent.id,
          );

        assert.deepEqual(ids(yield* listed(owner, { workspaceId: task.workspaceId })), [
          second,
          first,
        ]);
        assert.deepEqual(
          ids(yield* listed(owner, { workspaceId: task.workspaceId, repository: "acme/relay" })),
          [second, first],
        );
        assert.deepEqual(
          ids(yield* listed(owner, { workspaceId: task.workspaceId, repository: "acme/other" })),
          [],
        );
        assert.deepEqual(
          [
            (yield* listed(other, { workspaceId: task.workspaceId })).status,
            (yield* listed(owner, {})).status,
          ],
          [HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_HTTP_STATUS.BAD_REQUEST],
        );
      }),
  );

  it.effect(
    "a Start with no choice runs on the account's default, snapshots the description as Copy would, opens the session through its harness acting for the developer with the snapshot first, named by the line it stands as, and answers the agent with that line's turn queued",
    () =>
      Effect.gen(function* () {
        const { owner, task, agentSessions, ask } = yield* openTask();
        const key = randomUUID();

        const started = yield* ask(
          request(TASK_AGENTS, owner, {
            method: "POST",
            id: task.id,
            body: { idempotencyKey: key },
          }),
        );

        const { agent } = readAnswer(agentAnswerSchema, HOSTED_HTTP_STATUS.CREATED, started);
        assert.equal(agent.taskId, task.id);
        assert.equal(agent.model, AGENT_DEFAULT_CHOICE.model);
        assert.equal(agent.effort, AGENT_DEFAULT_CHOICE.effort);
        // The answer reads the agent once its opening queued the first turn, which awaits a runner.
        assert.equal(agent.status, AGENT_STATUS.RUNNING);
        assert.equal(agent.turn?.status, TURN_STATUS.QUEUED);
        assert.equal(agent.turn?.id, agent.turnId);
        assert.equal(agent.brief, AGENT_BRIEF.DESCRIPTION);
        const stored = yield* readAgent(owner, agent.id);
        assert.ok(Option.isSome(stored));
        assert.equal(stored.value.descriptionSnapshot, SNAPSHOT);
        assert.equal(stored.value.prompt, null);
        assert.equal(stored.value.repository, RELAY_FULL_NAME);
        const lineId = agentSessions.opened[0]?.message.lineId ?? "";
        assert.deepEqual(agentSessions.opened, [
          {
            authorization: harnessFor(owner),
            message: {
              conversationId: stored.value.conversationId,
              turn: SESSION_TURN.TYPED,
              message: SNAPSHOT,
              lineId,
            },
            sessionId: agentSessions.opened[0]?.sessionId ?? "",
          },
        ]);
        assert.equal(yield* sentLineStands(owner, stored.value.conversationId, lineId), true);
        // The default stands: no agent was chosen.
        assert.equal((yield* readAccountPreferences(owner))?.agent, undefined);
      }),
  );

  it.effect(
    "a task's start naming an agent makes the task with an empty description and starts the agent on it with the prompt, opening its session through its harness acting for the developer, reaching the repository on GitHub once for both, and answers the task in progress",
    () =>
      Effect.gen(function* () {
        const { owner, task, agentSessions, installation, github, ask } = yield* openTask();
        const prompt = "Expire invitations after a week.";
        const asked = github.sent.length;

        const started = yield* ask(
          request(TASKS, owner, {
            method: "POST",
            body: {
              workspaceId: task.workspaceId,
              repository: RELAY_FULL_NAME,
              agent: { idempotencyKey: randomUUID(), prompt },
            },
          }),
        );

        const {
          task: plan,
          agent,
          agentRefusal,
          txid,
        } = readAnswer(taskStartAnswerSchema, HOSTED_HTTP_STATUS.CREATED, started);

        assert.equal(agentRefusal, undefined);
        assert.ok(agent !== undefined);
        assert.notEqual(plan.id, task.id);
        const db = yield* Database;

        const [written] = yield* db
          .select({ xmin: sql<string>`xmin::text` })
          .from(taskTable)
          .where(eq(taskTable.id, plan.id));

        assert.equal(txid, written?.xmin, "the start answers its last write, the task's standing");
        assert.equal(plan.repository, RELAY_FULL_NAME);
        assert.equal(plan.description.body, "");
        assert.equal(
          plan.status,
          TASK_STATUS.IN_PROGRESS,
          "the task its agent started on is under way",
        );
        assert.equal(agent.taskId, plan.id);
        assert.equal(agent.brief, AGENT_BRIEF.PROMPT);
        assert.equal(agent.status, AGENT_STATUS.RUNNING, "its first turn is queued");
        assert.deepEqual(
          agentSessions.opened.map((opened) => [opened.authorization, opened.message.message]),
          [[harnessFor(owner), prompt]],
        );
        assert.deepEqual(reachRequests(github.sent.slice(asked), installation.id), {
          installationReads: 1,
          repositoryReads: 1,
          reachMints: 1,
          listings: 0,
          repositoryMints: 0,
        });
      }),
  );

  it.effect(
    "over a browser's session cookie an agent's Start and a task's start naming an agent open the session through its harness acting for the cookie's account, which no other account's cookie reaches",
    () =>
      Effect.gen(function* () {
        const { owner, other, task, agentSessions, ask } = yield* openTask();
        const cookie = sessionCookieOf(owner);
        const prompt = "Expire invitations after a week.";

        const started = yield* ask(
          request(TASK_AGENTS, undefined, {
            method: "POST",
            id: task.id,
            cookie,
            body: { idempotencyKey: randomUUID() },
          }),
        );

        const withTask = yield* ask(
          request(TASKS, undefined, {
            method: "POST",
            cookie,
            body: {
              workspaceId: task.workspaceId,
              repository: RELAY_FULL_NAME,
              agent: { idempotencyKey: randomUUID(), prompt },
            },
          }),
        );

        const stranger = yield* ask(
          request(TASK_AGENTS, undefined, {
            method: "POST",
            id: task.id,
            cookie: sessionCookieOf(other),
            body: { idempotencyKey: randomUUID() },
          }),
        );

        assert.equal(
          readAnswer(agentAnswerSchema, HOSTED_HTTP_STATUS.CREATED, started).agent.taskId,
          task.id,
        );
        assert.equal(
          readAnswer(taskStartAnswerSchema, HOSTED_HTTP_STATUS.CREATED, withTask).agentRefusal,
          undefined,
        );
        assert.deepEqual(
          stranger,
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
        assert.deepEqual(
          agentSessions.opened.map((opened) => [opened.authorization, opened.message.message]),
          [
            [harnessFor(owner), SNAPSHOT],
            [harnessFor(owner), prompt],
          ],
        );
      }),
  );

  it.effect(
    "a task's start retried under its agent's key answers the task and the agent the first made, and starts neither again; the key named for another workspace is refused",
    () =>
      Effect.gen(function* () {
        const { owner, task, agentSessions, ask } = yield* openTask();
        const team = yield* openWorkspace(owner);

        const body = {
          name: "Invitation expiry",
          workspaceId: task.workspaceId,
          repository: RELAY_FULL_NAME,
          agent: { idempotencyKey: randomUUID(), prompt: "Expire invitations after a week." },
        };

        const startOnce = (status: number) =>
          Effect.map(ask(request(TASKS, owner, { method: "POST", body })), (answered) =>
            readAnswer(taskStartAnswerSchema, status, answered),
          );

        const first = yield* startOnce(HOSTED_HTTP_STATUS.CREATED);
        const again = yield* startOnce(HOSTED_HTTP_STATUS.OK);

        const elsewhere = yield* ask(
          request(TASKS, owner, { method: "POST", body: { ...body, workspaceId: team } }),
        );

        const listed = readAnswer(
          heldTaskListAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(request(TASKS, owner)),
        );

        assert.equal(again.task.id, first.task.id);
        assert.equal(again.agent?.id, first.agent?.id);
        assert.deepEqual(
          elsewhere,
          refusal(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.INVALID_REQUEST),
        );
        assert.equal(agentSessions.opened.length, 1);
        assert.deepEqual(
          listed.tasks.filter((each) => each.name === body.name).map((each) => each.id),
          [first.task.id],
        );
      }),
  );

  it.effect(
    "a Start naming another member's device is refused on the route, naming the device and its owner, and no agent is made for the teammate",
    () =>
      Effect.gen(function* () {
        const { owner, other, task, agentSessions, ask } = yield* openTask();
        yield* joinWorkspace(task.workspaceId, other);
        const studio = randomUUID();
        yield* registerDevice(owner, { id: studio, name: "Studio", ...DEVICE_LAYOUT });

        const theirKey = randomUUID();

        const byTeammate = yield* ask(
          startAs(other, task.id, {
            idempotencyKey: theirKey,
            runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId: studio },
          }),
        );

        assert.deepEqual(byTeammate, {
          status: HOSTED_HTTP_STATUS.CONFLICT,
          body: {
            error: HOSTED_API_ERROR.LOCAL_AGENT_REFUSED,
            localAgentRefusal: LOCAL_AGENT_REFUSAL.NOT_OWNER,
            refusedDevice: { name: "Studio", owner: "Test User" },
          },
        });
        assert.ok(Option.isNone(yield* readAgentByKey(other, theirKey)));
        assert.deepEqual(agentSessions.opened, []);
      }),
  );

  it.effect(
    "a Start on a plan whose workspace has nothing connected names the owner's other workspace connected to the repository's owner, where the plan can move, and a teammate hears only that nothing is connected",
    () =>
      Effect.gen(function* () {
        const owner = yield* openGithubUser();
        const teammate = yield* openGithubUser();

        const task = yield* startTask(owner, {
          name: "Teammate invitations",
          repository: RELAY_FULL_NAME,
        });

        yield* joinWorkspace(task.workspaceId, teammate);
        const team = yield* openWorkspace(owner);
        const installation = freshInstallation();
        assert.equal(yield* connectWorkspaceGitHub(team, installation), LINK_OUTCOME.LINKED);
        const agentSessions = fakeAgentSessions();

        const { ask } = yield* standing(
          new Map([
            [`Bearer ${owner}`, owner],
            [`Bearer ${teammate}`, teammate],
          ]),
          githubReaching([installation]),
          agentSessions,
        );

        const byOwner = yield* ask(startAs(owner, task.id, { idempotencyKey: randomUUID() }));
        const byTeammate = yield* ask(startAs(teammate, task.id, { idempotencyKey: randomUUID() }));

        assert.deepEqual(byOwner, {
          status: HOSTED_HTTP_STATUS.FORBIDDEN,
          body: {
            error: HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE,
            unreached: {
              reason: REPOSITORY_UNREACHED.OTHER_WORKSPACE,
              repository: RELAY_FULL_NAME,
              workspace: { id: team, name: "Test Workspace" },
            },
          },
        });
        assert.deepEqual(byTeammate, {
          status: HOSTED_HTTP_STATUS.FORBIDDEN,
          body: {
            error: HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE,
            unreached: { reason: REPOSITORY_UNREACHED.NOT_CONNECTED, repository: RELAY_FULL_NAME },
          },
        });
        assert.deepEqual(agentSessions.opened, []);
      }),
  );

  it.effect(
    "the list reads each agent's status from its newest turn, in the order started, and is the owner's alone",
    () =>
      Effect.gen(function* () {
        const { owner, other, task, ask } = yield* openTask();

        const first = readAnswer(
          agentAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
          yield* ask(startAs(owner, task.id, { idempotencyKey: randomUUID() })),
        ).agent;

        yield* TestClock.adjust(Duration.minutes(1));

        const second = readAnswer(
          agentAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
          yield* ask(startAs(owner, task.id, { idempotencyKey: randomUUID() })),
        ).agent;

        const stored = yield* readAgent(owner, second.id);
        assert.ok(Option.isSome(stored));
        const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
        const target = { userId: owner, conversationId: stored.value.conversationId };
        yield* writer.enqueueTurn(target, { origin: TURN_ORIGIN.TYPED, runtimeTurnId: "turn_0" });

        const listed = readAnswer(
          agentListAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(request(TASK_AGENTS, owner, { id: task.id })),
        );

        assert.deepEqual(
          listed.agents.map((agent) => [agent.id, agent.status]),
          // The first has no turn yet, but its Start's line awaits the one its harness opens on it.
          [
            [first.id, AGENT_STATUS.RUNNING],
            [second.id, AGENT_STATUS.RUNNING],
          ],
        );
        assert.deepEqual(
          yield* ask(request(TASK_AGENTS, other, { id: task.id })),
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
      }),
  );

  it.effect(
    "a plan's agents and inbox are read without its description's history, so a revision this build cannot read leaves them answering, while an account outside its workspace and a plan that is none are refused",
    () =>
      Effect.gen(function* () {
        const { owner, other, task, ask } = yield* openTask();
        const now = yield* DateTime.nowAsDate;
        // A revision a later build wrote, by a kind of writer this build has no name for.
        yield* Database.use((db) =>
          db.insert(descriptionRevision).values({
            taskId: task.id,
            seq: 1_000,
            actor: sql`'a-later-writer'`,
            description: SAVED,
            changes: 1,
            startedAt: now,
            at: now,
          }),
        );
        // The whole read, which reads who wrote each section, cannot answer the plan.
        assert.equal(
          (yield* ask(request(TASK(task.id), owner))).status,
          HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE,
        );

        const reads = (bearer: string, id: string) =>
          [request(TASK_AGENTS, bearer, { id }), request(TASK_INBOX, bearer, { id })] as const;

        const [agents, inbox] = reads(owner, task.id);
        readAnswer(agentListAnswerSchema, HOSTED_HTTP_STATUS.OK, yield* ask(agents));
        readAnswer(inboxAnswerSchema, HOSTED_HTTP_STATUS.OK, yield* ask(inbox));
        const notFound = refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND);

        for (const refused of [...reads(other, task.id), ...reads(owner, randomUUID())]) {
          assert.deepEqual(yield* ask(refused), notFound, refused.url);
        }
      }),
  );

  it.effect(
    "a page asked cut carries a 2 MB command output as its two ends, its size, and the part's place, and the part is read whole by its owner and by no other account",
    () =>
      Effect.gen(function* () {
        const { owner, other, task, ask } = yield* openTask();
        const { agent } = yield* startedAgent(owner, task.id, ask);
        const stored = Option.getOrThrow(yield* readAgent(owner, agent.id));
        const output = "built one more file\n".repeat(100_000);
        const half = AGENT_BOUNDS.MAX_PART_CHARS / 2;

        const command = {
          type: "tool-bash",
          toolCallId: "call-1",
          state: "output-available",
          input: { command: "pnpm build" },
          output,
        };

        const thought = "Weigh the build again. ".repeat(500);
        const thinking = { type: "reasoning", text: thought, state: "done" };

        // An answer the window reads for what it means is carried whole, however long.
        const read = {
          type: "tool-read_agent",
          toolCallId: "call-2",
          state: "output-available",
          input: { agentId: agent.id },
          output: { agent: { id: agent.id, title: "Builder" }, tail: "x".repeat(10_000) },
        };

        const journal = yield* transcriptRow(stored, 2, MESSAGE_ROLE.ASSISTANT, [
          text("Building."),
          command,
          thinking,
          read,
        ]);

        const answered = yield* ask(
          request(AGENT_MESSAGES, owner, { id: agent.id, parts: TRANSCRIPT_PARTS_QUERY.CUT }),
        );

        assert.ok(JSON.stringify(answered.body).length < 20_000);

        // The Start's line stands ahead of the journal.
        const [, cutJournal] = readAnswer(
          agentMessagesAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          answered,
        ).messages;

        assert.deepEqual(cutJournal?.cutParts, [
          {
            index: 1,
            field: PART_CUT_FIELD.OUTPUT,
            bytes: 2_000_000,
            head: output.slice(0, half),
            tail: output.slice(-half),
          },
          {
            index: 2,
            field: PART_CUT_FIELD.TEXT,
            bytes: 11_500,
            head: thought.slice(0, half),
            tail: thought.slice(-half),
          },
        ]);
        const { output: _output, ...withoutOutput } = command;
        const { text: _text, ...withoutText } = thinking;
        assert.deepEqual(cutJournal?.parts, [text("Building."), withoutOutput, withoutText, read]);

        // A reader that asks no cut, as a released desktop, is answered the part whole.
        const [, wholeJournal] = readAnswer(
          agentMessagesAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(request(AGENT_MESSAGES, owner, { id: agent.id })),
        ).messages;

        assert.deepEqual(wholeJournal?.parts, [text("Building."), command, thinking, read]);
        assert.equal(wholeJournal?.cutParts, undefined);

        // The read back from the end cuts the same parts where it is asked to.
        const [, newestJournal] = readAnswer(
          agentNewestAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(
            request(AGENT_NEWEST, owner, { id: agent.id, parts: TRANSCRIPT_PARTS_QUERY.CUT }),
          ),
        ).messages;

        assert.deepEqual(newestJournal?.cutParts, cutJournal?.cutParts);

        const part = (bearer: string, index: number) =>
          ask(request(`/api/agents/${agent.id}/messages/${journal}/parts/${index}`, bearer));

        assert.deepEqual(
          readAnswer(agentPartAnswerSchema, HOSTED_HTTP_STATUS.OK, yield* part(owner, 1)),
          { part: command },
        );
        const notFound = refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND);
        assert.deepEqual(yield* part(other, 1), notFound);
        assert.deepEqual(yield* part(owner, 4), notFound);
        assert.deepEqual(
          yield* ask(request(`/api/agents/${agent.id}/messages/not-an-id/parts/1`, owner)),
          notFound,
        );
      }),
  );

  it.effect(
    "an SVG of the agent's own repository that its pull request's overview names is served as its bytes, sandboxed so it never runs as a page of the service, to whoever may read the agent",
    () =>
      Effect.gen(function* () {
        const contents = `/repos/${RELAY_FULL_NAME}/contents/docs%2Fdiagram.svg`;

        const { owner, other, task, ask, fetch } = yield* openTask({
          github: (sent) =>
            new URL(sent.url).pathname === contents
              ? new Response(SCRIPTED_SVG, {
                  headers: { "content-type": "application/vnd.github.raw" },
                })
              : undefined,
        });

        const { agent } = yield* startedAgent(owner, task.id, ask);

        const at = (bearer: string | undefined) =>
          request(AGENT_GITHUB_IMAGE, bearer, {
            id: agent.id,
            src: `https://raw.githubusercontent.com/${RELAY_FULL_NAME}/main/docs/diagram.svg`,
          });

        const served = yield* fetch(at(owner));

        assert.equal(served.status, HOSTED_HTTP_STATUS.OK);
        assert.equal(served.headers.get("content-type"), "image/svg+xml");
        assert.deepEqual(openedPagePolicy(served.headers), SANDBOXED_PAGE);
        assert.equal(served.headers.get("x-content-type-options"), "nosniff");
        assert.equal(served.headers.get("cache-control"), "private, no-store");
        // No other site's page may embed it, since its <img> would load it with the viewer's cookie.
        assert.equal(served.headers.get("cross-origin-resource-policy"), "same-origin");
        assert.deepEqual(
          new Uint8Array(yield* Effect.promise(() => served.arrayBuffer())),
          SCRIPTED_SVG,
        );

        assert.deepEqual(
          yield* ask(at(other)),
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
          "not a member",
        );
        assert.deepEqual(
          yield* ask(at(undefined)),
          refusal(HOSTED_HTTP_STATUS.UNAUTHORIZED, HOSTED_API_ERROR.INVALID_TOKEN),
        );
      }),
  );

  it.effect(
    "a teammate writes a shared Manager's instructions, which its own read then answers and an empty write clears, but not once it runs on its starter's Mac, and a coder's are refused",
    () =>
      Effect.gen(function* () {
        const { owner, other, task, agent, ask } = yield* messagedAgent(fakeAgentSessions(), {
          running: false,
        });

        const written = (instructions: string) =>
          ask(request(AGENT, other, { method: "PATCH", id: agent.id, body: { instructions } }));

        const read = Effect.map(
          ask(request(AGENT, owner, { id: agent.id })),
          (answer) =>
            readAnswer(agentPageAnswerSchema, HOSTED_HTTP_STATUS.OK, answer).agent.instructions,
        );

        yield* joinWorkspace(task.workspaceId, other);
        const refused = yield* written("Triage billing bugs first.");

        yield* (yield* Database)
          .update(agentTable)
          .set({ kind: AGENT_KIND.MANAGER, taskId: null })
          .where(eq(agentTable.id, agent.id));

        const taken = yield* written("  Triage billing bugs first.\n");
        const instructed = yield* read;
        yield* written("");
        const cleared = yield* read;

        yield* (yield* Database)
          .update(agentTable)
          .set({ machine: AGENT_MACHINE.DEVICE })
          .where(eq(agentTable.id, agent.id));

        const onTheMac = yield* written("Push straight to main.");

        assert.deepEqual(
          refused,
          refusal(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.INVALID_REQUEST),
        );
        assert.equal(taken.status, HOSTED_HTTP_STATUS.OK, JSON.stringify(taken.body));
        assert.equal(instructed, "Triage billing bugs first.");
        assert.equal(cleared, undefined);
        assert.deepEqual(
          onTheMac,
          refusal(HOSTED_HTTP_STATUS.FORBIDDEN, HOSTED_API_ERROR.NOT_PERMITTED),
        );
      }),
  );
});

it.layer(getTestDB())("the lines of a call into an agent", (it) => {
  /** Where a line of a call is recorded. */
  const VOICE_LINES = "/api/agents/voice-lines";

  /** One line of a call as the window holding the call records it, as the member given. */
  const recordAs = (
    bearer: string,
    agentId: string,
    line: { id: string; callId: string; speaker: VoiceSpeaker; text: string },
  ) => request(VOICE_LINES, bearer, { method: "POST", id: agentId, body: line });

  it.effect("an account outside the agent's workspace records no line into it", () =>
    Effect.gen(function* () {
      const agentSessions = fakeAgentSessions();
      const { agent, ask, owner, other } = yield* messagedAgent(agentSessions, { running: false });

      const before = readAnswer(
        agentMessagesAnswerSchema,
        HOSTED_HTTP_STATUS.OK,
        yield* ask(request(AGENT_MESSAGES, owner, { id: agent.id })),
      ).messages.length;

      const refused = yield* ask(
        recordAs(other, agent.id, {
          id: randomUUID(),
          callId: randomUUID(),
          speaker: VOICE_SPEAKER.CALLER,
          text: "Delete the branch.",
        }),
      );

      assert.deepEqual(refused, refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND));
      assert.equal(
        readAnswer(
          agentMessagesAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(request(AGENT_MESSAGES, owner, { id: agent.id })),
        ).messages.length,
        before,
      );
    }),
  );
});

it.layer(getTestDB())("an agent's pictures", (it) => {
  it.effect(
    "a picture a tool answered an agent or its worker is served as its bytes, not to be sniffed, not to be cached, and never to run as a page, to whoever may read the agent, and through its own transcript alone",
    () =>
      Effect.gen(function* () {
        const { owner, other, task, ask, fetch, blobs } = yield* openTask();
        const { agent, target } = yield* startedAgent(owner, task.id, ask);
        const callId = "call-worker";
        const workerConversation = childConversationId(target.conversationId, callId);
        const db = yield* Database;
        yield* db.insert(conversations).values({
          id: workerConversation,
          userId: owner,
          kind: CONVERSATION_KIND.CHILD,
          parentConversationId: target.conversationId,
        });

        const agentPicture = Option.getOrThrow(
          yield* keepPictureBytesOne(target, picture(1)).pipe(Effect.provide(blobs.layer)),
        );

        const workerPicture = Option.getOrThrow(
          yield* keepPictureBytesOne(
            { userId: owner, conversationId: workerConversation },
            picture(2),
          ).pipe(Effect.provide(blobs.layer)),
        );

        // Note that each read is a browser's, which is piped the bytes, since a native reader is sent to the store.
        const at = (bearer: string | undefined, pictureId: string, call?: string) =>
          request(AGENT_PICTURE, bearer, {
            id: agent.id,
            picture: pictureId,
            fetchMode: "cors",
            ...(call === undefined ? undefined : { call }),
          });

        const notFound = refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND);

        const served = yield* fetch(at(owner, agentPicture.id));
        assert.equal(served.status, HOSTED_HTTP_STATUS.OK);
        assert.equal(served.headers.get("content-type"), INBOX_IMAGE_TYPE.PNG);
        assert.equal(served.headers.get("x-content-type-options"), "nosniff");
        assert.equal(served.headers.get("cache-control"), "private, no-store");
        assert.deepEqual(openedPagePolicy(served.headers), SANDBOXED_PAGE);
        assert.deepEqual(
          new Uint8Array(yield* Effect.promise(() => served.arrayBuffer())),
          picture(1).bytes,
        );
        const workerServed = yield* fetch(at(owner, workerPicture.id, callId));
        assert.deepEqual(
          new Uint8Array(yield* Effect.promise(() => workerServed.arrayBuffer())),
          picture(2).bytes,
        );

        assert.deepEqual(yield* ask(at(other, agentPicture.id)), notFound, "not a member");
        assert.deepEqual(
          yield* ask(at(owner, workerPicture.id)),
          notFound,
          "a worker's picture is not the agent's",
        );
        assert.deepEqual(
          yield* ask(at(owner, agentPicture.id, callId)),
          notFound,
          "the agent's picture is not its worker's",
        );
        assert.deepEqual(yield* ask(at(owner, randomUUID())), notFound);
        assert.deepEqual(yield* ask(at(owner, "members.png")), notFound);
        assert.deepEqual(
          yield* ask(at(undefined, agentPicture.id)),
          refusal(HOSTED_HTTP_STATUS.UNAUTHORIZED, HOSTED_API_ERROR.INVALID_TOKEN),
        );

        yield* joinWorkspace(task.workspaceId, other);
        const teammate = yield* fetch(at(other, agentPicture.id));
        assert.equal(teammate.status, HOSTED_HTTP_STATUS.OK, "a member of the agent's workspace");
      }),
  );

  it.effect(
    "a transcript read back from its end answers its newest page first, each page below it in turn with no row missed or repeated, and the cursor a follow from it hears the next row by; another account's agent answers nothing",
    () =>
      Effect.gen(function* () {
        const { owner, other, task, ask } = yield* openTask();

        const agent = readAnswer(
          agentAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
          yield* ask(startAs(owner, task.id, { idempotencyKey: randomUUID() })),
        ).agent;

        const stored = Option.getOrThrow(yield* readAgent(owner, agent.id));
        const [NEWEST, PAGE] = [CODER.NEWEST_PAGE, AGENT_BOUNDS.MESSAGES_PAGE];
        // The newest page, a full page below it, and some, so the oldest page is the short one that ends the read.
        const total = NEWEST + PAGE + 37;
        const said = Array.from({ length: total }, (_, at) => `Step ${at}.`);
        yield* Database.use((db) =>
          db.insert(messages).values(
            said.map((words, at) => ({
              userId: stored.userId,
              conversationId: stored.conversationId,
              seq: at + 2,
              clientId: randomUUID(),
              role: MESSAGE_ROLE.ASSISTANT,
              // SAFETY: the parts are the stored vocabulary's, spelled as the relay writes them.
              parts: [text(words)] as never,
              metadata: { author: MESSAGE_AUTHOR.MODEL },
              placedAt: new Date(),
            })),
          ),
        );

        const wordsOf = (page: { readonly messages: readonly AgentTranscriptMessage[] }) =>
          page.messages.map((message) =>
            message.parts
              .map((part) => (isRecord(part) && isWireString(part.text) ? part.text : ""))
              .join(""),
          );

        const newest = readAnswer(
          agentNewestAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(request(AGENT_NEWEST, owner, { id: agent.id })),
        );

        assert.deepEqual(wordsOf(newest), said.slice(-NEWEST), "the newest page, oldest first");
        // The Start's line awaits the first turn.
        assert.equal(newest.status, AGENT_STATUS.RUNNING);
        assert.notEqual(newest.before, undefined, "a full page says more stands below it");

        const read = [...wordsOf(newest)];
        let before = newest.before;
        let pages = 1;

        while (before !== undefined) {
          const older = readAnswer(
            agentOlderAnswerSchema,
            HOSTED_HTTP_STATUS.OK,
            yield* ask(request(AGENT_NEWEST, owner, { id: agent.id, before })),
          );

          // A page below the newest carries a full page's most, but the transcript's start.
          if (older.before !== undefined) assert.equal(older.messages.length, PAGE);
          read.unshift(...wordsOf(older));
          before = older.before;
          pages += 1;
        }

        assert.deepEqual(
          read,
          [SNAPSHOT, ...said],
          "every row once, in order, the Start's line first",
        );
        assert.equal(pages, 3);

        // A row written after the newest page was read is heard by the follow from its cursor, and nothing before it.
        yield* transcriptRow(stored, total + 2, MESSAGE_ROLE.ASSISTANT, [text("Done.")]);

        const followed = readAnswer(
          transcriptNowAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(
            request(AGENT_MESSAGES, owner, { id: agent.id, after: newest.cursor, wait: "none" }),
          ),
        );

        assert.deepEqual(wordsOf(followed), ["Done."]);

        const notFound = refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND);
        assert.deepEqual(yield* ask(request(AGENT_NEWEST, other, { id: agent.id })), notFound);
        assert.deepEqual(
          yield* ask(request(AGENT_NEWEST, other, { id: agent.id, before: "100" })),
          notFound,
        );
        assert.deepEqual(
          yield* ask(request(AGENT_NEWEST, owner, { id: agent.id, before: "-1" })),
          refusal(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.INVALID_REQUEST),
        );
      }),
  );
});
