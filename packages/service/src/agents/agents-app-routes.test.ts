import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { readAgent, readAgentByKey } from "@repo/database/models/agent-store";
import { ensureChiefOfStaff } from "@repo/database/models/chief-of-staff";
import { registerDevice } from "@repo/database/models/device-store";
import { childConversationId } from "@repo/database/models/ids";
import { storeWriter } from "@repo/database/models/writer";
import { descriptionRevision } from "@repo/database/schemas/description-revision";
import { messagePart } from "@repo/database/schemas/message-part";
import { conversations } from "@repo/database/schemas/storage";
import { CONVERSATION_KIND, CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import {
  DEVICE_LAYOUT,
  getTestDB,
  insertMessageRows,
  joinWorkspace,
  madeManagerInPlace,
  openChiefOfStaff,
  openManagerAgent,
  openPrivateManager,
  openWorkspace,
  startTask,
} from "@repo/database/testing";
import { HOSTED_API_ERROR, HOSTED_SERVICE_PATH } from "@repo/features";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import {
  AGENT_BOUNDS,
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
  MANAGER_ROLE,
  PART_CUT_FIELD,
  TRANSCRIPT_PARTS_QUERY,
  VOICE_SPEAKER,
  type VoiceSpeaker,
} from "@repo/features/agent-wire";
import { INBOX_IMAGE_TYPE, inboxAnswerSchema } from "@repo/features/inbox-wire";
import { transcriptNowAnswerSchema } from "@repo/features/live-wire";
import { chiefOfStaffStarterInstructions } from "@repo/features/manager-templates";
import { AGENT_DEFAULT_CHOICE } from "@repo/features/models-wire";
import { REPOSITORY_UNREACHED } from "@repo/features/repository-reach-wire";
import { taskStartAnswerSchema } from "@repo/features/task-wire";
import { CANONICAL_TOOL } from "@repo/wire/ui-messages";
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
  AGENT_STARTS,
  AGENT_TERMINALS,
  type Answer,
  fakeAgentSessions,
  freshInstallation,
  messagedAgent,
  ORIGIN,
  openTask,
  picture,
  placedInRelay,
  RELAY_FULL_NAME,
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
import { movedOntoHostVm } from "../testing/host-vm-agent.js";
import { harnessFor } from "../testing/native-harness-fake.js";
import { CODER } from "./coder-host/bounds.js";
import { CODER_TOOL_SET } from "./coder-host/tool-set.js";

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
        yield* Effect.forEach([first, second], placedInRelay);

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
    "over a browser's session cookie an agent's Start and a task's start naming an agent open the session through its harness acting for the cookie's account, the agent's branch looked for in the repository the task's start names, which no other account's cookie reaches",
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

        const branched = yield* ask(
          request(TASKS, undefined, {
            method: "POST",
            cookie,
            body: {
              workspaceId: task.workspaceId,
              repository: RELAY_FULL_NAME,
              agent: { idempotencyKey: randomUUID(), prompt, branch: "gone" },
            },
          }),
        );

        assert.equal(
          readAnswer(taskStartAnswerSchema, HOSTED_HTTP_STATUS.CREATED, branched).agentRefusal
            ?.error,
          HOSTED_API_ERROR.BRANCH_NOT_FOUND,
        );

        const bare = yield* ask(
          request(TASKS, undefined, {
            method: "POST",
            cookie,
            body: { workspaceId: task.workspaceId, brief: prompt },
          }),
        );

        const { id: bareId } = readAnswer(
          taskStartAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
          bare,
        ).task;

        const branchedAlone = yield* ask(
          request(TASK_AGENTS, undefined, {
            method: "POST",
            cookie,
            id: bareId,
            body: { idempotencyKey: randomUUID(), branch: "gone" },
          }),
        );

        assert.deepEqual(branchedAlone.body, { error: HOSTED_API_ERROR.BRANCH_NOT_FOUND });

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
    "a start on another member's device, by a task's Start, a new Manager, or a start from an agent, names the device and its owner only to someone who shares a workspace with them; anyone else hears what a device never registered answers, and no agent is made",
    () =>
      Effect.gen(function* () {
        const { owner, other, task, agentSessions, ask } = yield* openTask();
        yield* joinWorkspace(task.workspaceId, other);
        const { agent: source } = yield* startedAgent(owner, task.id, ask);
        const sessions = agentSessions.opened.length;
        const studio = randomUUID();
        const deviceOwner = yield* openGithubUser();
        const elsewhere = yield* openWorkspace(deviceOwner);
        yield* registerDevice(deviceOwner, { id: studio, name: "Studio", ...DEVICE_LAYOUT });

        const refusedBy = (deviceId: string) =>
          Effect.gen(function* () {
            const runsOn = { machine: AGENT_MACHINE.DEVICE, deviceId };
            const keys = [randomUUID(), randomUUID(), randomUUID()] as const;

            const answers = [
              yield* ask(startAs(other, task.id, { idempotencyKey: keys[0], runsOn })),
              yield* ask(
                request(HOSTED_SERVICE_PATH.MANAGERS, other, {
                  method: "POST",
                  body: {
                    idempotencyKey: keys[1],
                    workspaceId: task.workspaceId,
                    name: "Release",
                    runsOn,
                    model: AGENT_DEFAULT_CHOICE.model,
                    effort: "high",
                  },
                }),
              ),
              yield* ask(
                request(AGENT_STARTS, other, {
                  method: "POST",
                  id: source.id,
                  body: { idempotencyKey: keys[2], from: { agentId: source.id }, runsOn },
                }),
              ),
            ];

            for (const key of keys) assert.ok(Option.isNone(yield* readAgentByKey(other, key)));

            return answers;
          });

        const away = {
          status: HOSTED_HTTP_STATUS.CONFLICT,
          body: {
            error: HOSTED_API_ERROR.LOCAL_AGENT_REFUSED,
            localAgentRefusal: LOCAL_AGENT_REFUSAL.MAC_AWAY,
          },
        };

        const notOwner = {
          status: HOSTED_HTTP_STATUS.CONFLICT,
          body: {
            error: HOSTED_API_ERROR.LOCAL_AGENT_REFUSED,
            localAgentRefusal: LOCAL_AGENT_REFUSAL.NOT_OWNER,
            refusedDevice: { name: "Studio", owner: "Test User" },
          },
        };

        assert.deepEqual(yield* refusedBy(randomUUID()), [away, away, away]);
        assert.deepEqual(yield* refusedBy(studio), [away, away, away]);
        yield* joinWorkspace(elsewhere, other);
        assert.deepEqual(yield* refusedBy(studio), [notOwner, notOwner, notOwner]);
        assert.equal(agentSessions.opened.length, sessions);
      }),
  );

  it.effect(
    "a Start from a branch on a plan whose workspace has nothing connected names the owner's other workspace connected to the repository's owner, where the plan can move, and a teammate hears only that nothing is connected",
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

        const asked = () => ({ idempotencyKey: randomUUID(), branch: "main" });
        const byOwner = yield* ask(startAs(owner, task.id, asked()));
        const byTeammate = yield* ask(startAs(teammate, task.id, asked()));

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
    "a page asked cut carries a 2 MB command output as its two ends, its size, and the part's place, and the part, its worker's too, is read whole by its owner and by no other account",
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
          canonical: {
            tool: CANONICAL_TOOL.BASH,
            input: { command: "pnpm build" },
            output: { stdout: output, stderr: "", exitCode: 0 },
            traits: { name: "Bash" },
          },
        };

        const thought = "Weigh the build again. ".repeat(500);
        const thinking = { type: "reasoning", text: thought, state: "done" };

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
        const { output: _output, canonical, ...rest } = command;
        const { output: _canonicalOutput, ...canonicalCall } = canonical;
        const withoutOutput = { ...rest, canonical: canonicalCall };
        const { text: _text, ...withoutText } = thinking;
        assert.deepEqual(cutJournal?.parts, [text("Building."), withoutOutput, withoutText, read]);

        const [, wholeJournal] = readAnswer(
          agentMessagesAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(request(AGENT_MESSAGES, owner, { id: agent.id })),
        ).messages;

        assert.deepEqual(wholeJournal?.parts, [text("Building."), command, thinking, read]);
        assert.equal(wholeJournal?.cutParts, undefined);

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

        const db = yield* Database;

        const worker = {
          userId: owner,
          conversationId: childConversationId(stored.conversationId, "call-worker"),
        };

        yield* db.insert(conversations).values({
          id: worker.conversationId,
          userId: owner,
          kind: CONVERSATION_KIND.CHILD,
          parentConversationId: stored.conversationId,
        });
        const workerRow = yield* transcriptRow(worker, 1, MESSAGE_ROLE.ASSISTANT, [command]);

        const workerPart = (bearer: string) =>
          ask(
            request(
              `/api/agents/${agent.id}/subagents/call-worker/messages/${workerRow}/parts/0`,
              bearer,
            ),
          );

        assert.deepEqual(
          readAnswer(agentPartAnswerSchema, HOSTED_HTTP_STATUS.OK, yield* workerPart(owner)),
          { part: command },
        );
        assert.deepEqual(yield* workerPart(other), notFound);
        yield* db
          .update(messagePart)
          .set({ part: sql`'{"type":"text"}'::jsonb` })
          .where(eq(messagePart.messageId, journal));
        assert.deepEqual(
          yield* part(owner, 1),
          refusal(HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE, HOSTED_API_ERROR.UNAVAILABLE),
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
        yield* placedInRelay(agent.id);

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

  it.effect("an agent in a VM on its Mac is refused a new terminal before any shell starts", () =>
    Effect.gen(function* () {
      const { owner, agent, ask, github } = yield* messagedAgent(fakeAgentSessions(), {
        running: false,
      });

      const opened = Effect.gen(function* () {
        const before = github.sent.length;

        const answer = yield* ask(
          request(AGENT_TERMINALS, owner, {
            method: "POST",
            id: agent.id,
            body: { title: "Shell" },
          }),
        );

        return { answer, calls: github.sent.slice(before).map((sent) => sent.url) };
      });

      const onCloud = yield* opened;
      yield* movedOntoHostVm(owner, agent.id, "Studio Mac");
      const onMac = yield* opened;

      assert.deepEqual(
        onCloud.answer,
        refusal(HOSTED_HTTP_STATUS.FORBIDDEN, HOSTED_API_ERROR.NOT_PERMITTED),
      );
      assert.deepEqual(onMac, {
        answer: refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        calls: [],
      });
    }),
  );

  it.effect(
    "a teammate writes a shared Manager's instructions, which its own read then answers and an empty write clears, and a coder's are refused",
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

        yield* madeManagerInPlace(agent.id, { taskId: null });

        const taken = yield* written("  Triage billing bugs first.\n");
        const instructed = yield* read;
        yield* written("");
        const cleared = yield* read;

        assert.deepEqual(
          refused,
          refusal(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.INVALID_REQUEST),
        );
        assert.equal(taken.status, HOSTED_HTTP_STATUS.OK, JSON.stringify(taken.body));
        assert.equal(instructed, "Triage billing bugs first.");
        assert.equal(cleared, undefined);
      }),
  );

  it.effect(
    "a private Manager's own read says it is private, and a shared Manager's or a Chief of Staff's says nothing",
    () =>
      Effect.gen(function* () {
        const { owner, task, ask } = yield* messagedAgent(fakeAgentSessions(), { running: false });
        const hidden = yield* openPrivateManager(owner, task.workspaceId);
        const shared = yield* openManagerAgent(owner, task.workspaceId);
        const chief = yield* openChiefOfStaff(owner, task.workspaceId);

        const said = (id: string) =>
          Effect.map(
            ask(request(AGENT, owner, { id })),
            (answer) =>
              readAnswer(agentPageAnswerSchema, HOSTED_HTTP_STATUS.OK, answer).agent.isPrivate,
          );

        expect(yield* said(hidden.id)).toBe(true);
        expect(yield* said(shared.id)).toBeUndefined();
        expect(yield* said(chief.id)).toBeUndefined();
      }),
  );

  it.effect(
    "a member renames their own Chief of Staff, which stays one, while a teammate can neither read nor rename it",
    () =>
      Effect.gen(function* () {
        const { owner, other, task, ask } = yield* messagedAgent(fakeAgentSessions(), {
          running: false,
        });

        yield* joinWorkspace(task.workspaceId, other);
        const chief = yield* openChiefOfStaff(owner, task.workspaceId);

        const renamed = (as: string, title: string) =>
          ask(request(AGENT, as, { method: "PATCH", id: chief.id, body: { title } }));

        const missing = refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND);
        const taken = yield* renamed(owner, "Friday");

        assert.equal(taken.status, HOSTED_HTTP_STATUS.OK, JSON.stringify(taken.body));
        assert.deepEqual(yield* renamed(other, "Taken"), missing);
        assert.deepEqual(yield* ask(request(AGENT, other, { id: chief.id })), missing);

        const { agent } = readAnswer(
          agentPageAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(request(AGENT, owner, { id: chief.id })),
        );

        assert.deepEqual([agent.title, agent.managerRole], ["Friday", MANAGER_ROLE.CHIEF_OF_STAFF]);
      }),
  );

  it.effect(
    "reading an uncustomized Chief of Staff returns live starter instructions, while saving custom or blank instructions overrides it",
    () =>
      Effect.gen(function* () {
        const { owner, task, ask } = yield* messagedAgent(fakeAgentSessions(), { running: false });

        const chiefId = Option.getOrThrow(
          yield* ensureChiefOfStaff(
            { userId: owner, workspaceId: task.workspaceId },
            {
              model: "anthropic/claude-opus-5.5",
              effort: "medium",
              runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
              permissionMode: AGENT_PERMISSION_MODE.FULL_ACCESS,
            },
          ),
        );

        const read = Effect.map(
          ask(request(AGENT, owner, { id: chiefId })),
          (answer) =>
            readAnswer(agentPageAnswerSchema, HOSTED_HTTP_STATUS.OK, answer).agent.instructions,
        );

        const write = (instructions: string) =>
          ask(request(AGENT, owner, { method: "PATCH", id: chiefId, body: { instructions } }));

        const live = yield* read;
        assert.equal(live, chiefOfStaffStarterInstructions("Test User"));

        yield* write("Prioritize production incidents.");
        assert.equal(yield* read, "Prioritize production incidents.");

        yield* write("");
        assert.equal(yield* read, undefined);
      }),
  );
});

it.layer(getTestDB())("the lines of a call into an agent", (it) => {
  const VOICE_LINES = "/api/agents/voice-lines";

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
        const total = NEWEST + PAGE + 37;
        const said = Array.from({ length: total }, (_, at) => `Step ${at}.`);
        yield* insertMessageRows(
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
