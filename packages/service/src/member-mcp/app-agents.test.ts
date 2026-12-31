import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { pauseAgentQueue } from "@repo/database/models/agent-queue-store";
import { createAgent, readAgent } from "@repo/database/models/agent-store";
import {
  createAutomation,
  listAutomationRuns,
  readAutomation,
} from "@repo/database/models/automation-store";
import { DESCRIPTION_COMMENT_OUTCOME } from "@repo/database/models/comment-thread-writes";
import {
  readDescriptionCommentThreads,
  startDescriptionCommentThread,
} from "@repo/database/models/description-comments";
import { listMemories, rememberMemory } from "@repo/database/models/memory-store";
import { listTaskSections, writeTaskSections } from "@repo/database/models/task-section-store";
import { readTask } from "@repo/database/models/task-store";
import {
  readRunActions,
  setRunActions,
} from "@repo/database/models/workspace-sandbox-script-store";
import { agentTable } from "@repo/database/schemas/agent";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import {
  createTask,
  openTaskAgent,
  openWorkspace,
  registerRepositories,
  workspaceDb,
} from "@repo/database/testing";
import { QUEUE_DELIVERY, QUEUE_PAUSE } from "@repo/features/agent-queue-wire";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_MACHINE, QUEUE_CHANGE } from "@repo/features/agent-wire";
import { AUTOMATION_ACTION, AUTOMATION_DEFAULT_GUARDS } from "@repo/features/automation-wire";
import {
  DESCRIPTION_COMMENT_ACTOR,
  DESCRIPTION_COMMENT_SCOPE,
  DESCRIPTION_COMMENT_STATUS,
} from "@repo/features/description-comment-wire";
import { NOTE_KIND } from "@repo/features/description-notes";
import { TASK_SECTION_WRITE } from "@repo/features/task-section-wire";
import { TASK_STATUS } from "@repo/features/task-wire";
import { RUN_STATUS } from "@repo/features/turn-run";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { ACTION_RESULT_STATUS, SANDBOX_PROVIDER } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Clock, DateTime, Effect, Fiber, Option } from "effect";
import { TestClock } from "effect/testing";
import { recordMemberDescriptionNotes } from "../agents/coder-host/description-edit.js";
import { NEW_MEMORY } from "../agents/memory-tools.js";
import { taskHistoryServed } from "../live/reads/task-history.js";
import { endedAt } from "../testing/agent-turns.js";
import {
  connected,
  MCP_CLIENT,
  memberMcpStanding,
  mintedToken,
  RESOURCE,
  REVISION,
  signUp,
} from "../testing/member-mcp-auth.js";
import {
  DESCRIPTION_NOTE,
  decodeAnswer,
  PAGE_SANDBOX,
  type ToolArguments,
  WEEKLY,
} from "../testing/member-mcp-calls.js";
import { MEMBER_MCP_SCOPE } from "./resource.js";
import { MEMBER_MCP_TOOL } from "./tools.js";
import { AGENT_WAIT_OUTCOME } from "./wait.js";

const standing = memberMcpStanding({ pageSandbox: PAGE_SANDBOX });

it.effect(
  "a member makes, starts, messages, stops, changes, wakes, shares a port of, drives a browser of, plans, comments, remembers, runs, and reads or disconnects the Sentry of nothing in a workspace they are not in",
  () =>
    Effect.gen(function* () {
      const { auth, fetch, services } = yield* standing;
      const member = yield* Effect.promise(() => signUp(auth));
      const stranger = yield* Effect.promise(() => signUp(auth));

      const rows = yield* Effect.gen(function* () {
        const own = yield* openWorkspace(member.userId);
        const elsewhere = yield* openWorkspace(stranger.userId);

        const task = yield* createTask(stranger.userId, {
          organizationId: elsewhere,
          name: "A stranger's task",
        });

        const sectionId = randomUUID();
        yield* writeTaskSections(yield* memberDb(stranger.userId), {
          kind: TASK_SECTION_WRITE.CREATE,
          id: sectionId,
          workspaceId: elsewhere,
          title: "A stranger's section",
        });

        const automation = yield* createAutomation(yield* memberDb(stranger.userId), {
          organizationId: elsewhere,
          name: "A stranger's automation",
          trigger: WEEKLY,
          action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Sweep." },
          guards: AUTOMATION_DEFAULT_GUARDS,
          nextRunAt: null,
          webhookSecretHash: null,
        });

        yield* recordMemberDescriptionNotes(
          { userId: stranger.userId, taskId: task.id },
          { notes: [DESCRIPTION_NOTE] },
        );
        yield* TestClock.adjust("11 minutes");
        yield* recordMemberDescriptionNotes(
          { userId: stranger.userId, taskId: task.id },
          { notes: [{ ...DESCRIPTION_NOTE, text: "Invoices lag." }] },
        );

        const { text } = Option.getOrThrow(
          yield* readTask(yield* memberDb(stranger.userId), task.id),
        );

        const from = text.indexOf(DESCRIPTION_NOTE.text);

        const started = yield* startDescriptionCommentThread(
          { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId: stranger.userId },
          task.id,
          {
            clientKey: randomUUID(),
            scope: DESCRIPTION_COMMENT_SCOPE.WORDS,
            quote: DESCRIPTION_NOTE.text,
            anchor: { from, to: from + DESCRIPTION_NOTE.text.length },
            text,
            words: "A stranger's comment.",
          },
        );

        assert.ok(
          started.status === DESCRIPTION_COMMENT_OUTCOME.DONE && "thread" in started.answer,
        );

        const kept = yield* rememberMemory(
          yield* memberDb(stranger.userId),
          elsewhere,
          "A stranger's convention.",
          undefined,
        );

        assert.ok("memory" in kept);
        yield* registerRepositories("acme/relay");
        yield* setRunActions(
          yield* workspaceDb(stranger.userId, elsewhere, WORKSPACE_ROLE.OWNER),
          "acme/relay",
          [{ label: "A stranger's action", command: "pnpm dev" }],
          yield* DateTime.nowAsDate,
        );
        const [runAction] = yield* readRunActions(elsewhere, "acme/relay");
        assert.ok(runAction !== undefined);

        return {
          own,
          elsewhere,
          runActionId: runAction.id,
          text,
          taskId: task.id,
          sectionId,
          threadId: started.answer.thread.id,
          memoryId: kept.memory.id,
          automationId: Option.getOrThrow(automation).id,
          agentId: yield* openTaskAgent(stranger.userId, elsewhere, task.id),
          revisions: yield* taskHistoryServed.read({
            userId: stranger.userId,
            input: { id: task.id },
          }),
        };
      }).pipe(Effect.provide(services));

      const token = yield* Effect.promise(() =>
        mintedToken(auth, member.cookie, {
          clientId: MCP_CLIENT.id,
          scope: [MEMBER_MCP_SCOPE.MCP],
          resource: RESOURCE,
        }),
      );

      const { client } = yield* connected(fetch, token, REVISION.MODERN);
      const workspace = `workspace-${rows.elsewhere}`;
      const { taskId, agentId, threadId, memoryId, automationId } = rows;

      const answers = yield* Effect.forEach(
        [
          [
            MEMBER_MCP_TOOL.CREATE_TASK,
            { workspace, name: "Planted", repository: null, status: TASK_STATUS.TODO },
          ],
          [MEMBER_MCP_TOOL.UPDATE_TASK, { taskId, name: "Renamed" }],
          [MEMBER_MCP_TOOL.DELETE_TASK, { taskId }],
          [
            MEMBER_MCP_TOOL.EDIT_DESCRIPTION,
            { taskId, notes: [{ kind: NOTE_KIND.ADD, section: "Problem", text: "Planted." }] },
          ],
          [MEMBER_MCP_TOOL.LIST_DESCRIPTION_REVISIONS, { taskId }],
          [MEMBER_MCP_TOOL.READ_DESCRIPTION_REVISION, { taskId, seq: 1 }],
          [MEMBER_MCP_TOOL.RESTORE_DESCRIPTION_REVISION, { taskId, seq: 1 }],
          [MEMBER_MCP_TOOL.CREATE_SECTION, { workspace, title: "Planted" }],
          [MEMBER_MCP_TOOL.DELETE_SECTION, { sectionId: rows.sectionId }],
          [MEMBER_MCP_TOOL.START_AGENT, { taskId }],
          [MEMBER_MCP_TOOL.START_AGENT, { taskId, from: { agentId, mode: "continue" } }],
          [MEMBER_MCP_TOOL.MESSAGE_AGENT, { agentId, text: "Hello.", queue: false }],
          [MEMBER_MCP_TOOL.MESSAGE_AGENT, { agentId, text: "Hello.", queue: true }],
          [
            MEMBER_MCP_TOOL.CHANGE_AGENT_QUEUE,
            { agentId, change: { change: QUEUE_CHANGE.RESUME } },
          ],
          [MEMBER_MCP_TOOL.STOP_AGENT, { agentId }],
          [MEMBER_MCP_TOOL.UPDATE_AGENT, { agentId, archived: true, reason: "Planted." }],
          [MEMBER_MCP_TOOL.UPDATE_AGENT, { agentId, archived: false }],
          [AGENT_TOOL.ARCHIVE_AGENT, { agentId, reason: "Planted." }],
          [AGENT_TOOL.UNARCHIVE_AGENT, { agentId }],
          [MEMBER_MCP_TOOL.WAKE_AGENT, { agentId }],
          [MEMBER_MCP_TOOL.LIST_AGENT_PORTS, { agentId }],
          [MEMBER_MCP_TOOL.SHARE_AGENT_PORT, { agentId, port: 3000 }],
          [MEMBER_MCP_TOOL.LIST_AGENT_BROWSER_TABS, { agentId }],
          [MEMBER_MCP_TOOL.OPEN_AGENT_BROWSER_TAB, { agentId, address: "https://example.com/" }],
          [MEMBER_MCP_TOOL.TAKE_OVER_AGENT_BROWSER_TAB, { agentId, tabId: randomUUID() }],
          [MEMBER_MCP_TOOL.HAND_BACK_AGENT_BROWSER_TAB, { agentId, tabId: randomUUID() }],
          [MEMBER_MCP_TOOL.READ_COMMENTS, { taskId, status: DESCRIPTION_COMMENT_STATUS.OPEN }],
          [
            MEMBER_MCP_TOOL.COMMENT_ON_DESCRIPTION,
            { taskId, quote: DESCRIPTION_NOTE.text, words: "Planted." },
          ],
          [MEMBER_MCP_TOOL.REPLY_TO_COMMENT, { taskId, thread: threadId, words: "Planted." }],
          [MEMBER_MCP_TOOL.UPDATE_COMMENT, { taskId, thread: threadId, resolved: true }],
          [MEMBER_MCP_TOOL.SEARCH_MEMORY, { workspace, query: "planted" }],
          [MEMBER_MCP_TOOL.SAVE_MEMORY, { workspace, text: "Planted.", replaces: NEW_MEMORY.NEW }],
          [
            MEMBER_MCP_TOOL.SAVE_MEMORY,
            { workspace: `workspace-${rows.own}`, text: "Planted.", replaces: memoryId },
          ],
          [MEMBER_MCP_TOOL.LIST_MEMORIES, { workspace }],
          [MEMBER_MCP_TOOL.FORGET_MEMORY, { workspace, memoryId }],
          [MEMBER_MCP_TOOL.LIST_AUTOMATIONS, { workspace }],
          [MEMBER_MCP_TOOL.LIST_AUTOMATIONS, { automationId }],
          [
            MEMBER_MCP_TOOL.SAVE_AUTOMATION,
            {
              workspace,
              name: "Planted",
              prompt: "Go.",
              trigger: WEEKLY,
              repositories: [],
              model: "anthropic/claude-opus-5.5",
              effort: "high",
              scope: "personal",
              archiveSuccessful: false,
              runsOn: { machine: "vercel" },
            },
          ],
          [MEMBER_MCP_TOOL.SAVE_AUTOMATION, { automationId, name: "Renamed" }],
          [MEMBER_MCP_TOOL.RUN_AUTOMATION, { automationId }],
          [MEMBER_MCP_TOOL.DELETE_AUTOMATION, { automationId }],
          [MEMBER_MCP_TOOL.READ_SANDBOX_SETUP, { workspace }],
          [
            MEMBER_MCP_TOOL.EDIT_SANDBOX_SETUP,
            { workspace, target: { kind: "workspace" }, script: "Planted." },
          ],
          [
            MEMBER_MCP_TOOL.EDIT_RUN_ACTION,
            {
              workspace,
              repository: "acme/relay",
              edit: { operation: "remove", actionId: rows.runActionId },
            },
          ],
          [
            MEMBER_MCP_TOOL.EDIT_RUN_ACTION,
            {
              workspace,
              repository: "acme/relay",
              edit: { operation: "add", label: "Planted", command: "pnpm planted" },
            },
          ],
          [
            MEMBER_MCP_TOOL.EDIT_RUN_ACTION,
            {
              workspace: `workspace-${rows.own}`,
              repository: "acme/relay",
              edit: { operation: "change", actionId: rows.runActionId, label: "Planted" },
            },
          ],
          [MEMBER_MCP_TOOL.RUN_ACTION, { agentId, actionId: rows.runActionId }],
          [MEMBER_MCP_TOOL.STOP_RUN_ACTION, { agentId, actionId: rows.runActionId }],
          [MEMBER_MCP_TOOL.LIST_SENTRY_INSTALLATIONS, { workspace }],
          [MEMBER_MCP_TOOL.DISCONNECT_SENTRY, { workspace, installationId: randomUUID() }],
        ] as const,
        ([name, args]) =>
          Effect.promise(async () => {
            const answer = decodeAnswer(await client.callTool({ name, arguments: args }));

            return { name, refused: answer.isError === true, text: answer.content[0].text };
          }),
      );

      yield* Effect.promise(() =>
        client.callTool({
          name: MEMBER_MCP_TOOL.FORGET_MEMORY,
          arguments: { workspace: `workspace-${rows.own}`, memoryId },
        }),
      );
      yield* Effect.promise(() => client.close());

      const after = yield* Effect.gen(function* () {
        return {
          task: yield* readTask(yield* memberDb(stranger.userId), taskId),
          revisions: yield* taskHistoryServed.read({
            userId: stranger.userId,
            input: { id: taskId },
          }),
          sections: yield* listTaskSections(yield* memberDb(stranger.userId)),
          agent: yield* readAgent(stranger.userId, agentId),
          threads: yield* readDescriptionCommentThreads(yield* memberDb(stranger.userId), taskId),
          memories: yield* listMemories(yield* memberDb(stranger.userId), rows.elsewhere),
          ownMemories: yield* listMemories(yield* memberDb(member.userId), rows.own),
          automation: yield* readAutomation(yield* memberDb(stranger.userId), automationId),
          runs: yield* listAutomationRuns(yield* memberDb(stranger.userId), automationId),
          runActions: yield* readRunActions(rows.elsewhere, "acme/relay"),
        };
      }).pipe(Effect.provide(services));

      for (const answer of answers) {
        const deletes = answer.name === MEMBER_MCP_TOOL.DELETE_SECTION;
        assert.equal(answer.refused, !deletes, `${answer.name}: ${answer.text}`);
        assert.ok(
          !answer.text.includes(taskId) &&
            !answer.text.includes(rows.elsewhere) &&
            !answer.text.includes("A stranger's") &&
            !answer.text.includes("Invoices lag."),
        );
      }

      const task = Option.getOrThrow(after.task);
      assert.equal(task.task.name, "A stranger's task");
      assert.deepEqual(
        rows.revisions.revisions.map(({ seq }) => seq),
        [2, 1],
      );
      assert.equal(task.text, rows.text);
      assert.deepEqual(after.revisions, rows.revisions);
      assert.deepEqual(
        Option.getOrThrow(after.threads).map((thread) => ({
          status: thread.status,
          comments: thread.entries.map(({ words }) => words),
        })),
        [{ status: DESCRIPTION_COMMENT_STATUS.OPEN, comments: ["A stranger's comment."] }],
      );
      assert.deepEqual(
        after.memories.map(({ text }) => text),
        ["A stranger's convention."],
      );
      assert.deepEqual(after.ownMemories, []);
      assert.deepEqual(
        after.sections.sections.map(({ id }) => id),
        [rows.sectionId],
      );
      assert.equal(Option.getOrThrow(after.agent).archivedAt, null);
      assert.equal(Option.getOrThrow(after.automation).name, "A stranger's automation");
      assert.deepEqual(after.runs, []);
      assert.deepEqual(
        after.runActions.map(({ id, label }) => [id, label]),
        [[rows.runActionId, "A stranger's action"]],
      );
    }),
);

it.effect(
  "a member reaching a host VM agent's ports and browser is told listing, sharing, and the browser aren't on that agent's machine yet, never as a retry",
  () =>
    Effect.gen(function* () {
      const { auth, fetch, services } = yield* standing;
      const member = yield* Effect.promise(() => signUp(auth));

      const agentId = yield* Effect.gen(function* () {
        const workspace = yield* openWorkspace(member.userId);
        const task = yield* createTask(member.userId, { organizationId: workspace, name: "Host" });
        const id = yield* openTaskAgent(member.userId, workspace, task.id);
        const db = yield* Database;

        yield* db
          .update(agentTable)
          .set({ machine: AGENT_MACHINE.DEVICE, sandboxProvider: SANDBOX_PROVIDER.HOST })
          .where(eq(agentTable.id, id));

        return id;
      }).pipe(Effect.provide(services));

      const token = yield* Effect.promise(() =>
        mintedToken(auth, member.cookie, {
          clientId: MCP_CLIENT.id,
          scope: [MEMBER_MCP_SCOPE.MCP],
          resource: RESOURCE,
        }),
      );

      const { client } = yield* connected(fetch, token, REVISION.MODERN);

      const answers = yield* Effect.forEach(
        [
          [MEMBER_MCP_TOOL.LIST_AGENT_PORTS, { agentId }],
          [MEMBER_MCP_TOOL.SHARE_AGENT_PORT, { agentId, port: 3000 }],
          [MEMBER_MCP_TOOL.OPEN_AGENT_BROWSER_TAB, { agentId, address: "https://example.com/" }],
        ] as const,
        ([name, args]) =>
          Effect.promise(async () =>
            JSON.parse(
              decodeAnswer(await client.callTool({ name, arguments: args })).content[0].text,
            ),
          ),
      );

      assert.deepEqual(answers, [
        {
          status: "rejected",
          reason:
            "Not listed: ports and preview links aren't available yet on that agent's machine, so no port can be shared from it.",
        },
        {
          status: "rejected",
          reason:
            "Not shared: ports and preview links aren't available yet on that agent's machine, so no link can open on it.",
        },
        {
          status: "rejected",
          reason: "Not opened: the browser isn't available yet on that agent's machine.",
        },
      ]);
    }),
);

it.effect(
  "a message queued behind a paused queue answers its id, which change_agent_queue edits and deletes it by without reading the agent",
  () =>
    Effect.gen(function* () {
      const { auth, fetch, services } = yield* memberMcpStanding();
      const member = yield* Effect.promise(() => signUp(auth));

      const agentId = yield* Effect.gen(function* () {
        const workspace = yield* openWorkspace(member.userId);
        const task = yield* createTask(member.userId, { organizationId: workspace, name: "Seats" });
        const id = yield* openTaskAgent(member.userId, workspace, task.id);
        yield* pauseAgentQueue(id, QUEUE_PAUSE.STOPPED);

        return id;
      }).pipe(Effect.provide(services));

      const token = yield* Effect.promise(() =>
        mintedToken(auth, member.cookie, {
          clientId: MCP_CLIENT.id,
          scope: [MEMBER_MCP_SCOPE.MCP],
          resource: RESOURCE,
        }),
      );

      const { client } = yield* connected(fetch, token, REVISION.MODERN);

      const call = (name: string, args: ToolArguments) =>
        Effect.promise(async () => {
          const answer = decodeAnswer(await client.callTool({ name, arguments: args }));

          return JSON.parse(answer.content[0].text);
        });

      const queued = yield* call(MEMBER_MCP_TOOL.MESSAGE_AGENT, {
        agentId,
        text: "Seat the guests.",
        queue: true,
      });

      const edited = yield* call(MEMBER_MCP_TOOL.CHANGE_AGENT_QUEUE, {
        agentId,
        change: { change: QUEUE_CHANGE.EDIT, messageId: queued.messageId, text: "Seat them." },
      });

      const deleted = yield* call(MEMBER_MCP_TOOL.CHANGE_AGENT_QUEUE, {
        agentId,
        change: { change: QUEUE_CHANGE.DELETE, messageId: queued.messageId },
      });

      yield* Effect.promise(() => client.close());

      expect(queued).toMatchObject({
        status: ACTION_RESULT_STATUS.ACCEPTED,
        delivery: QUEUE_DELIVERY.QUEUED,
        messageId: expect.any(String),
        ahead: 0,
      });

      expect(edited).toMatchObject({
        status: ACTION_RESULT_STATUS.ACCEPTED,
        queue: { messages: [{ id: queued.messageId, text: "Seat them." }] },
      });

      expect(deleted).toMatchObject({
        status: ACTION_RESULT_STATUS.ACCEPTED,
        queue: { messages: [] },
      });
    }),
);

it.effect(
  "a queue change that hands a message on answers a waitCursor, whose wait holds past the turn before it and answers the agent's reply",
  () =>
    Effect.gen(function* () {
      const { auth, fetch, services } = yield* memberMcpStanding();
      const member = yield* Effect.promise(() => signUp(auth));

      const agent = yield* Effect.gen(function* () {
        const workspace = yield* openWorkspace(member.userId);
        const task = yield* createTask(member.userId, { organizationId: workspace, name: "Seats" });
        const id = yield* openTaskAgent(member.userId, workspace, task.id);
        const opened = Option.getOrThrow(yield* readAgent(member.userId, id));
        const now = yield* Clock.currentTimeMillis;
        yield* endedAt(opened, RUN_STATUS.SUCCEEDED, now, "Read the floor plan.");
        yield* pauseAgentQueue(id, QUEUE_PAUSE.STOPPED);

        return opened;
      }).pipe(Effect.provide(services));

      const token = yield* Effect.promise(() =>
        mintedToken(auth, member.cookie, {
          clientId: MCP_CLIENT.id,
          scope: [MEMBER_MCP_SCOPE.MCP],
          resource: RESOURCE,
        }),
      );

      const { client } = yield* connected(fetch, token, REVISION.MODERN);

      const call = (name: string, args: ToolArguments) =>
        Effect.promise(async () => {
          const answer = decodeAnswer(await client.callTool({ name, arguments: args }));

          return JSON.parse(answer.content[0].text);
        });

      const queued = yield* call(MEMBER_MCP_TOOL.MESSAGE_AGENT, {
        agentId: agent.id,
        text: "Seat the guests.",
        queue: true,
      });

      const edited = yield* call(MEMBER_MCP_TOOL.CHANGE_AGENT_QUEUE, {
        agentId: agent.id,
        change: { change: QUEUE_CHANGE.EDIT, messageId: queued.messageId, text: "Seat them." },
      });

      const resumed = yield* call(MEMBER_MCP_TOOL.CHANGE_AGENT_QUEUE, {
        agentId: agent.id,
        change: { change: QUEUE_CHANGE.RESUME },
      });

      const waitOn = () =>
        call(MEMBER_MCP_TOOL.WAIT_FOR_AGENT, { agentId: agent.id, cursor: resumed.waitCursor });

      const held = yield* Effect.forkChild(waitOn());

      const before = yield* TestClock.adjust("10 seconds").pipe(
        Effect.andThen(Effect.sync(() => held.pollUnsafe() !== undefined)),
        Effect.repeat({ until: (done) => done }),
        Effect.andThen(Fiber.join(held)),
      );

      const now = yield* Clock.currentTimeMillis;

      yield* endedAt(agent, RUN_STATUS.SUCCEEDED, now, "Seated them by the window.").pipe(
        Effect.provide(services),
      );

      const replied = yield* waitOn();

      yield* Effect.promise(() => client.close());

      expect(edited).not.toHaveProperty("waitCursor");
      expect(resumed).toMatchObject({
        status: ACTION_RESULT_STATUS.ACCEPTED,
        waitCursor: expect.any(String),
      });
      expect(before).toMatchObject({ outcome: AGENT_WAIT_OUTCOME.STILL_WORKING });
      expect(replied).toMatchObject({
        outcome: AGENT_WAIT_OUTCOME.ENDED,
        latest: "Said: Seated them by the window.",
      });
    }),
);

it.effect(
  "a message queued to an idle agent answers a waitCursor whose wait answers the agent's reply, and one held behind its turn answers none",
  () =>
    Effect.gen(function* () {
      const { auth, fetch, services } = yield* memberMcpStanding();
      const member = yield* Effect.promise(() => signUp(auth));

      const agent = yield* Effect.gen(function* () {
        const workspace = yield* openWorkspace(member.userId);
        const task = yield* createTask(member.userId, { organizationId: workspace, name: "Seats" });

        const started = yield* createAgent(member.userId, {
          taskId: task.id,
          descriptionSnapshot: null,
          repository: null,
          prompt: null,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        const opened = Option.getOrThrow(started).agent;
        const now = yield* Clock.currentTimeMillis;
        yield* endedAt(opened, RUN_STATUS.SUCCEEDED, now, "Read the floor plan.");

        return opened;
      }).pipe(Effect.provide(services));

      const token = yield* Effect.promise(() =>
        mintedToken(auth, member.cookie, {
          clientId: MCP_CLIENT.id,
          scope: [MEMBER_MCP_SCOPE.MCP],
          resource: RESOURCE,
        }),
      );

      const { client } = yield* connected(fetch, token, REVISION.MODERN);

      const call = (name: string, args: ToolArguments) =>
        Effect.promise(async () => {
          const answer = decodeAnswer(await client.callTool({ name, arguments: args }));

          return JSON.parse(answer.content[0].text);
        });

      yield* TestClock.adjust("1 second");

      const handedOn = yield* call(MEMBER_MCP_TOOL.MESSAGE_AGENT, {
        agentId: agent.id,
        text: "Seat the guests.",
        queue: true,
      });

      const waitOn = () =>
        call(MEMBER_MCP_TOOL.WAIT_FOR_AGENT, { agentId: agent.id, cursor: handedOn.waitCursor });

      const waiting = yield* Effect.forkChild(waitOn());

      const before = yield* TestClock.adjust("10 seconds").pipe(
        Effect.andThen(Effect.sync(() => waiting.pollUnsafe() !== undefined)),
        Effect.repeat({ until: (done) => done }),
        Effect.andThen(Fiber.join(waiting)),
      );

      const held = yield* call(MEMBER_MCP_TOOL.MESSAGE_AGENT, {
        agentId: agent.id,
        text: "Then set the tables.",
        queue: true,
      });

      const now = yield* Clock.currentTimeMillis;

      yield* endedAt(agent, RUN_STATUS.SUCCEEDED, now, "Seated them by the window.").pipe(
        Effect.provide(services),
      );

      const replied = yield* waitOn();

      yield* Effect.promise(() => client.close());

      expect(handedOn).toMatchObject({
        status: ACTION_RESULT_STATUS.ACCEPTED,
        delivery: QUEUE_DELIVERY.HANDED_ON,
        waitCursor: expect.any(String),
      });
      expect(held).toMatchObject({ delivery: QUEUE_DELIVERY.QUEUED, ahead: 0 });
      expect(held).not.toHaveProperty("waitCursor");
      expect(before).toMatchObject({ outcome: AGENT_WAIT_OUTCOME.STILL_WORKING });
      expect(replied).toMatchObject({
        outcome: AGENT_WAIT_OUTCOME.ENDED,
        latest: "Said: Seated them by the window.",
      });
    }),
);

it.effect(
  "update_agent archives an agent with archived: true and a reason and brings it back with archived: false, each alone, and archive_agent and unarchive_agent, unlisted, still do the same",
  () =>
    Effect.gen(function* () {
      const { auth, fetch, services } = yield* standing;
      const member = yield* Effect.promise(() => signUp(auth));

      const agentId = yield* Effect.gen(function* () {
        const workspace = yield* openWorkspace(member.userId);
        const task = yield* createTask(member.userId, { organizationId: workspace, name: "Seats" });

        return yield* openTaskAgent(member.userId, workspace, task.id);
      }).pipe(Effect.provide(services));

      const token = yield* Effect.promise(() =>
        mintedToken(auth, member.cookie, {
          clientId: MCP_CLIENT.id,
          scope: [MEMBER_MCP_SCOPE.MCP],
          resource: RESOURCE,
        }),
      );

      const { client } = yield* connected(fetch, token, REVISION.MODERN);

      const call = (name: string, args: ToolArguments) =>
        Effect.promise(async () => {
          const answer = decodeAnswer(await client.callTool({ name, arguments: args }));

          return { refused: answer.isError === true, text: answer.content[0].text };
        });

      const archivedAt = Effect.map(
        Effect.provide(readAgent(member.userId, agentId), services),
        (agent) => Option.getOrThrow(agent).archivedAt,
      );

      const reason = "Its pull request merged.";
      const update = MEMBER_MCP_TOOL.UPDATE_AGENT;

      const withTitle = yield* call(update, { agentId, archived: true, reason, title: "Seats" });
      const reasonless = yield* call(update, { agentId, archived: true });
      const reasonOnUnarchive = yield* call(update, { agentId, archived: false, reason });
      const beforeArchive = yield* archivedAt;
      const archive = yield* call(update, { agentId, archived: true, reason });
      const whileArchived = yield* archivedAt;
      const unarchive = yield* call(update, { agentId, archived: false });
      const afterUnarchive = yield* archivedAt;
      const oldArchive = yield* call(AGENT_TOOL.ARCHIVE_AGENT, { agentId, reason });
      const whileOldArchived = yield* archivedAt;
      const oldUnarchive = yield* call(AGENT_TOOL.UNARCHIVE_AGENT, { agentId });
      const afterOldUnarchive = yield* archivedAt;
      const nameless = yield* call(update, { title: "Seats" });
      const renamed = yield* call(update, { agentId, title: "Seats" });
      const { tools } = yield* Effect.promise(() => client.listTools());

      yield* Effect.promise(() => client.close());

      expect(tools.map((tool) => tool.name)).not.toContain(AGENT_TOOL.ARCHIVE_AGENT);
      expect(tools.map((tool) => tool.name)).not.toContain(AGENT_TOOL.UNARCHIVE_AGENT);
      expect(withTitle.refused).toBe(true);
      expect(reasonless.refused).toBe(true);
      expect(reasonOnUnarchive.refused).toBe(true);
      expect(beforeArchive).toBeNull();
      expect(archive.refused, archive.text).toBe(false);
      expect(archive.text).toContain('"archived":true');
      expect(whileArchived).not.toBeNull();
      expect(unarchive.refused, unarchive.text).toBe(false);
      expect(unarchive.text).toContain('"archived":false');
      expect(afterUnarchive).toBeNull();
      expect(nameless.refused, nameless.text).toBe(true);
      expect(renamed.refused, renamed.text).toBe(false);
      expect(renamed.text).toContain('"title":"Seats"');

      expect(oldArchive.refused, oldArchive.text).toBe(false);
      expect(oldArchive.text).toContain('"archived":true');
      expect(whileOldArchived).not.toBeNull();
      expect(oldUnarchive.refused, oldUnarchive.text).toBe(false);
      expect(oldUnarchive.text).toContain('"archived":false');
      expect(afterOldUnarchive).toBeNull();
    }),
);
