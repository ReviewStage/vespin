import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { writeAccountTimeZone } from "@repo/database/models/account-time-zone";
import { readAgent } from "@repo/database/models/agent-store";
import { completeLaterItem } from "@repo/database/models/later-items";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import { openWorkspaceEnvironmentNamingSecrets } from "@repo/database/models/workspace-environment-store";
import { ensurePersonalWorkspace } from "@repo/database/models/workspace-store";
import { organization } from "@repo/database/schemas/auth";
import {
  createTask,
  fakeWorkspaceSeams,
  joinWorkspace,
  openInboxItem,
  openRunningTurn,
  openTaskAgent,
  openWorkspace,
} from "@repo/database/testing";
import { INBOX_REPLY } from "@repo/features/inbox-wire";
import { LATER_FILTER } from "@repo/features/later-model";
import { PULL_REQUEST_ACTION } from "@repo/features/pull-request-write-wire";
import { TASK_STATUS } from "@repo/features/task-wire";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { eq } from "drizzle-orm";
import { Effect, Option, Predicate, Result, Schema } from "effect";
import { assigneeIdOf } from "../agents/task-assignee.js";
import { readInboxItem } from "../inbox/inbox-store.js";
import { AGENT_KEY_RING } from "../testing/agent-credentials.js";
import { openAskOf } from "../testing/agents-app-support.js";
import {
  connectWorkspaceGitHub,
  githubReaching,
  handedRepositoryMint,
  type InstallationFixture,
} from "../testing/github-app-fake.js";
import {
  connected,
  MCP_CLIENT,
  MEMBER_MCP_TEST,
  memberMcpStanding,
  mintedToken,
  RESOURCE,
  REVISION,
  signUp,
} from "../testing/member-mcp-auth.js";
import {
  decodeAnswer,
  decodeInbox,
  decodeThreadRead,
  PAGE_SANDBOX,
  RELAY_INSTALLATION,
  STRANGER_ZEPH_INSTALLATION,
  type ToolArguments,
} from "../testing/member-mcp-calls.js";
import { MEMBER_MCP_SCOPE } from "./resource.js";
import { MEMBER_MCP_TOOL } from "./tools.js";
import { AGENT_WAIT_OUTCOME } from "./wait.js";

const IdsSchema = Schema.Array(Schema.Struct({ id: Schema.String }));

const decodeTasks = Schema.decodeUnknownSync(Schema.Struct({ tasks: IdsSchema }));

const decodeAgents = Schema.decodeUnknownSync(Schema.Struct({ agents: IdsSchema }));

const decodeAgentGroups = Schema.decodeUnknownSync(
  Schema.Struct({
    workspaces: Schema.Array(
      Schema.Struct({ workspace: Schema.Struct({ id: Schema.String }), agents: IdsSchema }),
    ),
  }),
);

const decodeTaskGroups = Schema.decodeUnknownSync(
  Schema.Struct({
    workspaces: Schema.Array(
      Schema.Struct({ workspace: Schema.Struct({ id: Schema.String }), tasks: IdsSchema }),
    ),
  }),
);

const decodeInboxGroups = Schema.decodeUnknownSync(
  Schema.Struct({
    workspaces: Schema.Array(
      Schema.Struct({
        workspace: Schema.Struct({ id: Schema.String }),
        threads: Schema.Array(Schema.Struct({ id: Schema.String })),
      }),
    ),
  }),
);

const decodeWorkspaces = Schema.decodeUnknownSync(
  Schema.Struct({
    member: Schema.Struct({
      userId: Schema.String,
      mention: Schema.String,
      timeZone: Schema.optionalKey(Schema.String),
    }),
    workspaces: IdsSchema,
  }),
);

const decodeWait = Schema.decodeUnknownSync(
  Schema.Struct({
    outcome: Schema.String,
    asks: Schema.Array(Schema.Struct({ threadId: Schema.String, askId: Schema.String })),
  }),
);

const standing = memberMcpStanding({ pageSandbox: PAGE_SANDBOX });

it.effect(
  "a member with several workspaces lists the one a list names, or every one of theirs where a list of agents or tasks, or the inbox, names none, reads their own tasks, agents, and inbox, and reads, answers, or changes nothing of a workspace they are not in, an agent's pull request among it",
  () =>
    Effect.gen(function* () {
      const { auth, fetch, services } = yield* standing;
      const member = yield* Effect.promise(() => signUp(auth));
      const stranger = yield* Effect.promise(() => signUp(auth));

      const rows = yield* Effect.gen(function* () {
        const own = yield* openWorkspace(member.userId);
        const second = yield* openWorkspace(member.userId);
        const elsewhere = yield* openWorkspace(stranger.userId);

        const ownTask = yield* createTask(member.userId, {
          organizationId: own,
          name: "Seat billing",
        });

        yield* createTask(stranger.userId, {
          organizationId: elsewhere,
          name: "A stranger's task",
        });

        const strangerTask = yield* createTask(stranger.userId, {
          organizationId: elsewhere,
          name: "Another stranger's task",
        });

        const ownAgent = yield* openTaskAgent(member.userId, own, ownTask.id);
        const strangerAgent = yield* openTaskAgent(stranger.userId, elsewhere, strangerTask.id);

        return {
          own,
          second,
          elsewhere,
          ownTask: ownTask.id,
          strangerTask: strangerTask.id,
          ownAgent,
          strangerAgent,
          ownItem: yield* openInboxItem(member.userId, own, ownTask.id, ownAgent, true),
          strangerItem: yield* openInboxItem(
            stranger.userId,
            elsewhere,
            strangerTask.id,
            strangerAgent,
            true,
          ),
        };
      }).pipe(Effect.provide(services));

      const strangerAsk = yield* Effect.flatMap(memberDb(stranger.userId), (db) =>
        readInboxItem(db, rows.strangerItem),
      ).pipe(
        Effect.map((stored) => Option.getOrThrow(stored).item),
        Effect.provide(services),
      );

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

      const slugOf = (workspaceId: string) => `workspace-${workspaceId}`;

      const unzoned = yield* call(MEMBER_MCP_TOOL.LIST_WORKSPACES, {});

      yield* Effect.all([
        Effect.flatMap(memberDb(member.userId), (db) =>
          writeAccountTimeZone(db, "America/Los_Angeles"),
        ),
        Effect.flatMap(memberDb(stranger.userId), (db) => writeAccountTimeZone(db, "Asia/Tokyo")),
      ]).pipe(Effect.provide(services));

      const listed = yield* call(MEMBER_MCP_TOOL.LIST_WORKSPACES, {});
      const unnamed = yield* call(MEMBER_MCP_TOOL.LIST_TASKS, { workspace: "nowhere" });
      const tasks = yield* call(MEMBER_MCP_TOOL.LIST_TASKS, { workspace: slugOf(rows.own) });
      const agents = yield* call(MEMBER_MCP_TOOL.LIST_AGENTS, { workspace: slugOf(rows.own) });
      const everywhere = yield* call(MEMBER_MCP_TOOL.LIST_AGENTS, {});
      const pagedEverywhere = yield* call(MEMBER_MCP_TOOL.LIST_AGENTS, { offset: 20 });
      const idleEverywhere = yield* call(MEMBER_MCP_TOOL.LIST_AGENTS, { status: ["completed"] });
      const busyEverywhere = yield* call(MEMBER_MCP_TOOL.LIST_AGENTS, { status: ["running"] });
      const tasksEverywhere = yield* call(MEMBER_MCP_TOOL.LIST_TASKS, {});
      const tasksPagedEverywhere = yield* call(MEMBER_MCP_TOOL.LIST_TASKS, { offset: 20 });

      const openTasksEverywhere = yield* call(MEMBER_MCP_TOOL.LIST_TASKS, {
        status: [TASK_STATUS.BACKLOG, TASK_STATUS.TODO, TASK_STATUS.IN_PROGRESS],
        nameContains: "billing",
      });

      const partWordEverywhere = yield* call(MEMBER_MCP_TOOL.LIST_TASKS, { nameContains: "bill" });
      const inbox = yield* call(MEMBER_MCP_TOOL.READ_INBOX, { workspace: slugOf(rows.own) });
      const inboxEverywhere = yield* call(MEMBER_MCP_TOOL.READ_INBOX, {});
      const pagedInboxEverywhere = yield* call(MEMBER_MCP_TOOL.READ_INBOX, { offset: 20 });
      const ownThreadAnywhere = yield* call(MEMBER_MCP_TOOL.READ_INBOX, { threadId: rows.ownItem });

      const strangers = yield* Effect.forEach(
        [
          [MEMBER_MCP_TOOL.LIST_TASKS, { workspace: slugOf(rows.elsewhere) }],
          [MEMBER_MCP_TOOL.LIST_AGENTS, { workspace: slugOf(rows.elsewhere) }],
          [MEMBER_MCP_TOOL.READ_TASK, { taskId: rows.strangerTask }],
          [MEMBER_MCP_TOOL.READ_AGENT, { agentId: rows.strangerAgent }],
          [MEMBER_MCP_TOOL.READ_AGENT_CHANGES, { agentId: rows.strangerAgent }],
          [MEMBER_MCP_TOOL.READ_AGENT_TRANSCRIPT, { agentId: rows.strangerAgent }],
          [MEMBER_MCP_TOOL.WAIT_FOR_AGENT, { agentId: rows.strangerAgent }],
          [MEMBER_MCP_TOOL.READ_INBOX, { workspace: slugOf(rows.elsewhere) }],
          [
            MEMBER_MCP_TOOL.READ_INBOX,
            { workspace: slugOf(rows.elsewhere), threadId: rows.strangerItem },
          ],
          [
            MEMBER_MCP_TOOL.READ_INBOX,
            { workspace: slugOf(rows.own), threadId: rows.strangerItem },
          ],
          [MEMBER_MCP_TOOL.READ_INBOX, { threadId: rows.strangerItem }],
          [
            MEMBER_MCP_TOOL.ANSWER_ASK,
            {
              threadId: rows.strangerItem,
              askId: openAskOf(strangerAsk),
              answer: { reply: INBOX_REPLY.CHOSE, choices: ["Approve"] },
            },
          ],
          [MEMBER_MCP_TOOL.REPLY_TO_THREAD, { threadId: rows.strangerItem, text: "Approve it." }],
          [
            MEMBER_MCP_TOOL.ACKNOWLEDGE_THREAD,
            { threadId: rows.strangerItem, revision: strangerAsk.revision },
          ],
          [
            MEMBER_MCP_TOOL.CLOSE_THREAD,
            { threadId: rows.strangerItem, revision: strangerAsk.revision },
          ],
          [MEMBER_MCP_TOOL.MARK_THREAD_READ, { threadId: rows.strangerItem, read: false }],
          [MEMBER_MCP_TOOL.MARK_INBOX_READ, { workspace: slugOf(rows.elsewhere) }],
          [
            MEMBER_MCP_TOOL.REMIND_THREAD,
            { threadId: rows.strangerItem, at: "2030-01-07T09:00-08:00" },
          ],
          [
            MEMBER_MCP_TOOL.REMIND_MESSAGE,
            {
              threadId: rows.strangerItem,
              messageId: openAskOf(strangerAsk),
              at: "2030-01-07T09:00-08:00",
            },
          ],
          [
            MEMBER_MCP_TOOL.SAVE_MESSAGE,
            { threadId: rows.strangerItem, messageId: openAskOf(strangerAsk), saved: true },
          ],
          [MEMBER_MCP_TOOL.START_THREAD, { agentId: rows.strangerAgent, text: "Approve it." }],
          [
            MEMBER_MCP_TOOL.AGENT_PULL_REQUEST_ACTION,
            {
              agentId: rows.strangerAgent,
              change: { action: PULL_REQUEST_ACTION.READY_FOR_REVIEW },
            },
          ],
        ] as const,
        ([name, args]) => call(name, args),
      );

      const owns = yield* Effect.forEach(
        [
          [MEMBER_MCP_TOOL.READ_TASK, { taskId: rows.ownTask }],
          [MEMBER_MCP_TOOL.READ_AGENT, { agentId: rows.ownAgent }],
          [MEMBER_MCP_TOOL.READ_AGENT_CHANGES, { agentId: rows.ownAgent }],
          [MEMBER_MCP_TOOL.READ_AGENT_TRANSCRIPT, { agentId: rows.ownAgent }],
        ] as const,
        ([name, args]) => call(name, args),
      );

      const ownAsk = yield* Effect.flatMap(memberDb(member.userId), (db) =>
        readInboxItem(db, rows.ownItem),
      ).pipe(
        Effect.map((stored) => openAskOf(Option.getOrThrow(stored).item)),
        Effect.provide(services),
      );

      const waited = yield* call(MEMBER_MCP_TOOL.WAIT_FOR_AGENT, { agentId: rows.ownAgent });

      const waitedAgain = yield* call(MEMBER_MCP_TOOL.WAIT_FOR_AGENT, {
        agentId: rows.ownAgent,
        cursor: "unseen.unseen",
      });

      const ownMessage = { threadId: rows.ownItem, messageId: ownAsk };
      const at = "2030-01-07T09:00-08:00";

      const later = (asked: ToolArguments = {}) =>
        Effect.map(call(MEMBER_MCP_TOOL.LIST_LATER, asked), ({ text }) => JSON.parse(text));

      yield* call(MEMBER_MCP_TOOL.REMIND_MESSAGE, { ...ownMessage, at });
      yield* call(MEMBER_MCP_TOOL.SAVE_MESSAGE, { ...ownMessage, saved: true });
      const reminded = yield* later();
      yield* memberDb(member.userId).pipe(
        Effect.flatMap((db) => completeLaterItem(db, reminded.items[0].id)),
        Effect.provide(services),
      );
      yield* call(MEMBER_MCP_TOOL.REMIND_MESSAGE, { ...ownMessage, at: null });
      const ended = yield* later({ filter: LATER_FILTER.COMPLETED });
      yield* call(MEMBER_MCP_TOOL.SAVE_MESSAGE, { ...ownMessage, saved: false });
      const unsaved = yield* later();
      const idle = yield* call(MEMBER_MCP_TOOL.READ_AGENT_CHANGES, { agentId: rows.ownAgent });

      yield* Effect.gen(function* () {
        const { conversationId } = Option.getOrThrow(
          yield* readAgent(member.userId, rows.ownAgent),
        );

        yield* openRunningTurn({ userId: member.userId, conversationId }, []);
      }).pipe(Effect.provide(services));

      const midTurn = yield* call(MEMBER_MCP_TOOL.READ_AGENT_CHANGES, { agentId: rows.ownAgent });

      yield* Effect.promise(() => client.close());

      assert.deepEqual(
        reminded.items.map((item: { remindAt: string; subject: { messageId: string } }) => [
          item.remindAt,
          item.subject.messageId,
        ]),
        [[new Date(at).toISOString(), ownAsk]],
        "saving a reminded message keeps its reminder",
      );
      assert.deepEqual(reminded.items[0].subject.threadId, rows.ownItem);
      assert.equal(
        reminded.items[0].subject.agentId,
        undefined,
        "a thread message names its thread alone",
      );
      assert.deepEqual(
        ended.items.map((item: { remindAt: string | null; standing: string }) => [
          item.remindAt,
          item.standing,
        ]),
        [[null, LATER_FILTER.COMPLETED]],
        "ending a completed item's reminder keeps it completed",
      );
      assert.deepEqual(unsaved.items, []);

      const { member: named, workspaces } = decodeWorkspaces(JSON.parse(listed.text));

      assert.deepEqual(
        [named.userId, assigneeIdOf(named.mention)],
        [member.userId, member.userId],
        "list_workspaces names the member by an id and a mention link a filter reads as them",
      );
      expect(
        [unzoned, listed].map(({ text }) => decodeWorkspaces(JSON.parse(text)).member.timeZone),
        "list_workspaces gives the zone Vespin keeps for the member, and none where it keeps none",
      ).toEqual([undefined, "America/Los_Angeles"]);
      assert.deepEqual(
        workspaces.map(({ id }) => id).toSorted(),
        [rows.own, rows.second].toSorted(),
      );

      for (const read of [tasks, agents, ...owns]) {
        assert.ok(
          !read.text.includes('"isYourTask"') && !read.text.includes('"onYourTask"'),
          `a member, who works on no task, is never told whether one is theirs: ${read.text}`,
        );
      }

      assert.equal(unnamed.refused, true);
      assert.ok(
        unnamed.text.includes(slugOf(rows.own)) && unnamed.text.includes(slugOf(rows.second)),
      );
      assert.ok(!unnamed.text.includes(slugOf(rows.elsewhere)));
      assert.deepEqual(
        decodeTasks(JSON.parse(tasks.text)).tasks.map(({ id }) => id),
        [rows.ownTask],
      );
      assert.deepEqual(
        decodeAgents(JSON.parse(agents.text)).agents.map(({ id }) => id),
        [rows.ownAgent],
      );
      assert.deepEqual(
        decodeInbox(JSON.parse(inbox.text)).threads.map(({ id }) => id),
        [rows.ownItem],
      );
      assert.deepEqual(
        decodeAgentGroups(JSON.parse(everywhere.text))
          .workspaces.map(({ workspace, agents }) => [workspace.id, agents.map(({ id }) => id)])
          .toSorted(),
        [
          [rows.own, [rows.ownAgent]],
          [rows.second, []],
        ].toSorted(),
        "a list naming no workspace answers each of the member's workspaces, and only theirs",
      );
      assert.ok(
        !everywhere.text.includes(rows.elsewhere) && !everywhere.text.includes(rows.strangerAgent),
      );
      assert.equal(pagedEverywhere.refused, true, pagedEverywhere.text);
      expect(
        decodeTaskGroups(JSON.parse(tasksEverywhere.text))
          .workspaces.map(({ workspace, tasks }) => [workspace.id, tasks.map(({ id }) => id)])
          .toSorted(),
      ).toEqual(
        [
          [rows.own, [rows.ownTask]],
          [rows.second, []],
        ].toSorted(),
      );
      expect(tasksEverywhere.text).not.toContain(rows.elsewhere);
      expect(tasksEverywhere.text).not.toContain(rows.strangerTask);
      expect(tasksPagedEverywhere.refused).toBe(true);
      expect(
        [openTasksEverywhere, partWordEverywhere].map((answer) =>
          decodeTaskGroups(JSON.parse(answer.text))
            .workspaces.map(({ workspace, tasks }) => [workspace.id, tasks.map(({ id }) => id)])
            .toSorted(),
        ),
      ).toEqual([
        [
          [rows.own, [rows.ownTask]],
          [rows.second, []],
        ].toSorted(),
        [
          [rows.own, []],
          [rows.second, []],
        ].toSorted(),
      ]);
      expect(
        decodeInboxGroups(JSON.parse(inboxEverywhere.text))
          .workspaces.map(({ workspace, threads }) => [workspace.id, threads.map(({ id }) => id)])
          .toSorted(),
        "an inbox read naming no workspace answers each of the member's workspaces, and only theirs",
      ).toEqual(
        [
          [rows.own, [rows.ownItem]],
          [rows.second, []],
        ].toSorted(),
      );
      expect(inboxEverywhere.text).not.toContain(rows.elsewhere);
      expect(inboxEverywhere.text).not.toContain(rows.strangerItem);
      expect(pagedInboxEverywhere.refused, pagedInboxEverywhere.text).toBe(true);
      expect(
        decodeThreadRead(JSON.parse(ownThreadAnywhere.text)).thread.id,
        "a thread read naming no workspace finds the thread in the member's own workspace",
      ).toBe(rows.ownItem);

      const groupIds = (answer: typeof idleEverywhere) =>
        decodeAgentGroups(JSON.parse(answer.text))
          .workspaces.map(({ workspace, agents }) => [workspace.id, agents.map(({ id }) => id)])
          .toSorted();

      assert.deepEqual(
        groupIds(idleEverywhere),
        [
          [rows.own, [rows.ownAgent]],
          [rows.second, []],
        ].toSorted(),
        "a status list naming no workspace narrows each workspace's own list",
      );
      assert.deepEqual(
        groupIds(busyEverywhere),
        [
          [rows.own, []],
          [rows.second, []],
        ].toSorted(),
      );

      for (const refused of strangers) {
        assert.equal(refused.refused, true, refused.text);
        assert.ok(
          !refused.text.includes(rows.strangerTask) && !refused.text.includes(rows.elsewhere),
        );
      }

      for (const read of owns) assert.equal(read.refused, false, read.text);

      for (const wait of [waited, waitedAgain]) {
        assert.deepEqual(
          decodeWait(JSON.parse(wait.text)).asks.map(({ threadId, askId }) => [threadId, askId]),
          [[rows.ownItem, ownAsk]],
          "a wait on an agent holding an open ask the cursor has not seen answers at once with it",
        );
        assert.equal(decodeWait(JSON.parse(wait.text)).outcome, AGENT_WAIT_OUTCOME.ASKED);
      }

      const after = yield* Effect.flatMap(memberDb(stranger.userId), (db) =>
        readInboxItem(db, rows.strangerItem),
      ).pipe(
        Effect.map((stored) => Option.getOrThrow(stored).item),
        Effect.provide(services),
      );

      assert.deepEqual(after, strangerAsk);

      expect(Object.keys(JSON.parse(idle.text))).not.toContain("notPushedYet");
      expect(JSON.parse(midTurn.text)).toMatchObject({
        branch: null,
        pullRequest: null,
        notPushedYet: expect.stringContaining("mid-turn"),
      });
    }),
);

const decodeKeyPrefixes = Schema.decodeUnknownSync(
  Schema.Struct({ workspaces: Schema.Array(Schema.Struct({ keyPrefix: Schema.String })) }),
);

const decodeReadTask = Schema.decodeUnknownSync(
  Schema.Struct({ task: Schema.Struct({ id: Schema.String }) }),
);

it.effect(
  "list_workspaces names each workspace's key prefix, and a task key without a workspace reads and lists in whichever of the member's workspaces its prefix names, and never in a stranger's of that prefix",
  () =>
    Effect.gen(function* () {
      const { auth, fetch, services } = yield* standing;
      const member = yield* Effect.promise(() => signUp(auth));
      const stranger = yield* Effect.promise(() => signUp(auth));

      const rows = yield* Effect.gen(function* () {
        const named = (ownerId: string, name: string) =>
          Effect.tap(openWorkspace(ownerId), (id) =>
            Database.use((db) =>
              db.update(organization).set({ name }).where(eq(organization.id, id)),
            ),
          );

        const acme = yield* named(member.userId, "Acme Labs");
        const zephyr = yield* named(member.userId, "Zephyr");
        const elsewhere = yield* named(stranger.userId, "Zephyr");
        yield* createTask(member.userId, { organizationId: acme, name: "Seat billing" });
        const task = yield* createTask(member.userId, { organizationId: zephyr, name: "Ledger" });

        const child = yield* createTask(member.userId, {
          organizationId: zephyr,
          name: "Ledger export",
          parentTaskId: task.id,
        });

        for (const name of ["A stranger's task", "A stranger's second task"]) {
          yield* createTask(stranger.userId, { organizationId: elsewhere, name });
        }

        const strangerTask = yield* createTask(stranger.userId, {
          organizationId: elsewhere,
          name: "Another stranger's task",
        });

        return {
          task: task.id,
          number: task.number,
          child: child.id,
          agent: yield* openTaskAgent(member.userId, zephyr, task.id),
          strangerTask: strangerTask.id,
          strangerNumber: strangerTask.number,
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

      const call = (name: string, args: ToolArguments) =>
        Effect.promise(async () => {
          const answer = decodeAnswer(await client.callTool({ name, arguments: args }));

          return { refused: answer.isError === true, text: answer.content[0].text };
        });

      const listed = yield* call(MEMBER_MCP_TOOL.LIST_WORKSPACES, {});
      const read = yield* call(MEMBER_MCP_TOOL.READ_TASK, { taskId: `zeph-${rows.number}` });
      const agents = yield* call(MEMBER_MCP_TOOL.LIST_AGENTS, { taskId: `ZEPH-${rows.number}` });
      const unprefixed = yield* call(MEMBER_MCP_TOOL.READ_TASK, { taskId: `${rows.number}` });
      const unknown = yield* call(MEMBER_MCP_TOOL.READ_TASK, { taskId: "NOPE-1" });

      const unheld = yield* call(MEMBER_MCP_TOOL.LIST_AGENTS, {
        taskId: `ZEPH-${rows.strangerNumber}`,
      });

      const subTasks = yield* call(MEMBER_MCP_TOOL.LIST_TASKS, {
        parentTaskId: `ZEPH-${rows.number}`,
      });

      const strangerParents = yield* Effect.forEach(
        [rows.strangerTask, `ZEPH-${rows.strangerNumber}`, randomUUID()],
        (parentTaskId) => call(MEMBER_MCP_TOOL.LIST_TASKS, { parentTaskId }),
      );

      yield* Effect.promise(() => client.close());

      expect(
        decodeKeyPrefixes(JSON.parse(listed.text))
          .workspaces.map(({ keyPrefix }) => keyPrefix)
          .toSorted(),
      ).toEqual(["AL", "ZEPH"]);
      expect(read.refused, read.text).toBe(false);
      expect(decodeReadTask(JSON.parse(read.text)).task.id).toBe(rows.task);
      expect(agents.refused, agents.text).toBe(false);
      expect(decodeAgents(JSON.parse(agents.text)).agents.map(({ id }) => id)).toEqual([
        rows.agent,
      ]);
      expect(unprefixed.refused).toBe(true);
      expect(unknown.refused).toBe(true);
      expect(unknown.text).toContain(MEMBER_MCP_TOOL.LIST_WORKSPACES);
      expect(unknown.text).toContain("ZEPH-");
      expect(rows.strangerNumber).not.toBe(rows.number);
      expect(unheld.refused).toBe(true);
      expect(subTasks.refused, subTasks.text).toBe(false);
      expect(decodeTasks(JSON.parse(subTasks.text)).tasks.map(({ id }) => id)).toEqual([
        rows.child,
      ]);
      expect(strangerParents[0]?.refused).toBe(true);
      expect(new Set(strangerParents.map(({ text }) => text)).size).toBe(1);
    }),
);

const decodePersonalMarks = Schema.decodeUnknownSync(
  Schema.Struct({
    workspaces: Schema.Array(
      Schema.Struct({ id: Schema.String, personal: Schema.optionalKey(Schema.Boolean) }),
    ),
  }),
);

it.effect(
  "list_workspaces marks the member's own personal workspace as personal, and neither a team workspace nor another member's personal workspace they belong to",
  () =>
    Effect.gen(function* () {
      const { auth, fetch, services } = yield* standing;
      const member = yield* Effect.promise(() => signUp(auth));
      const stranger = yield* Effect.promise(() => signUp(auth));

      const rows = yield* Effect.gen(function* () {
        const seams = yield* fakeWorkspaceSeams;
        const mine = Option.getOrThrow(yield* ensurePersonalWorkspace(member.userId, seams));
        const theirs = Option.getOrThrow(yield* ensurePersonalWorkspace(stranger.userId, seams));
        const team = yield* openWorkspace(member.userId);
        yield* joinWorkspace(theirs, member.userId);

        return { mine, theirs, team };
      }).pipe(Effect.provide(services));

      const token = yield* Effect.promise(() =>
        mintedToken(auth, member.cookie, {
          clientId: MCP_CLIENT.id,
          scope: [MEMBER_MCP_SCOPE.MCP],
          resource: RESOURCE,
        }),
      );

      const { client } = yield* connected(fetch, token, REVISION.MODERN);

      const answer = decodeAnswer(
        yield* Effect.promise(() =>
          client.callTool({ name: MEMBER_MCP_TOOL.LIST_WORKSPACES, arguments: {} }),
        ),
      );

      yield* Effect.promise(() => client.close());

      expect(
        decodePersonalMarks(JSON.parse(answer.content[0].text))
          .workspaces.map(({ id, personal }) => [id, personal])
          .toSorted(),
      ).toEqual(
        [
          [rows.mine, true],
          [rows.theirs, undefined],
          [rows.team, undefined],
        ].toSorted(),
      );
    }),
);

const OTHER_ACME_INSTALLATION: InstallationFixture = {
  id: 7102,
  login: "acme",
  repositories: [
    { owner: "acme", name: "other" },
    { owner: "acme", name: "shared" },
  ],
};

const ZEPH_INSTALLATION: InstallationFixture = {
  id: 7103,
  login: "zeph",
  repositories: [{ owner: "zeph", name: "ledger" }],
};

it.effect(
  "a pull request named by its repository without a workspace reads in whichever of the member's workspaces reaches that repository, never a stranger's, and is refused naming the member's workspaces where several or none hold it",
  () =>
    Effect.gen(function* () {
      const github = githubReaching([
        RELAY_INSTALLATION,
        OTHER_ACME_INSTALLATION,
        ZEPH_INSTALLATION,
        STRANGER_ZEPH_INSTALLATION,
      ]);

      const { auth, fetch, services } = yield* memberMcpStanding({ github: github.layer });
      const member = yield* Effect.promise(() => signUp(auth));
      const stranger = yield* Effect.promise(() => signUp(auth));

      const rows = yield* Effect.gen(function* () {
        const installed = (ownerId: string, installation: InstallationFixture) =>
          Effect.tap(openWorkspace(ownerId), (id) => connectWorkspaceGitHub(id, installation));

        return {
          relay: yield* installed(member.userId, RELAY_INSTALLATION),
          other: yield* installed(member.userId, OTHER_ACME_INSTALLATION),
          zeph: yield* installed(member.userId, ZEPH_INSTALLATION),
          elsewhere: yield* installed(stranger.userId, STRANGER_ZEPH_INSTALLATION),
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

      const call = (name: string, args: ToolArguments) =>
        Effect.promise(async () => {
          const before = github.sent.length;
          const answer = decodeAnswer(await client.callTool({ name, arguments: args }));

          const mintedOn = github.sent
            .slice(before)
            .filter(handedRepositoryMint)
            .map(({ url }) => url);

          return { refused: answer.isError === true, text: answer.content[0].text, mintedOn };
        });

      const relay = yield* call(MEMBER_MCP_TOOL.READ_PULL_REQUEST, {
        repository: "acme/relay",
        number: 7,
      });

      const other = yield* call(MEMBER_MCP_TOOL.READ_PULL_REQUEST, {
        repository: "acme/other",
        number: 7,
      });

      const ledger = yield* call(MEMBER_MCP_TOOL.READ_GITHUB_ISSUE, {
        repository: "zeph/ledger",
        number: 7,
      });

      const shared = yield* call(MEMBER_MCP_TOOL.READ_PULL_REQUEST, {
        repository: "acme/shared",
        number: 7,
      });

      const unheld = yield* call(MEMBER_MCP_TOOL.READ_PULL_REQUEST, {
        repository: "nobody/anything",
        number: 7,
      });

      yield* Effect.promise(() => client.close());

      const installationPath = (installation: InstallationFixture) =>
        `/app/installations/${installation.id}/access_tokens`;

      expect(relay.text).not.toContain(MEMBER_MCP_TOOL.LIST_WORKSPACES);
      expect(relay.mintedOn).not.toHaveLength(0);
      expect(
        relay.mintedOn.every((url) => url.endsWith(installationPath(RELAY_INSTALLATION))),
      ).toBe(true);
      expect(other.mintedOn).not.toHaveLength(0);
      expect(
        other.mintedOn.every((url) => url.endsWith(installationPath(OTHER_ACME_INSTALLATION))),
      ).toBe(true);
      expect(ledger.refused, ledger.text).toBe(false);
      expect(
        ledger.mintedOn.every((url) => url.endsWith(installationPath(ZEPH_INSTALLATION))),
      ).toBe(true);
      expect(ledger.text).not.toContain(rows.elsewhere);
      expect(shared.refused).toBe(true);
      expect(shared.mintedOn).toHaveLength(0);
      expect(shared.text).toContain(`workspace-${rows.relay}`);
      expect(shared.text).toContain(`workspace-${rows.other}`);
      expect(shared.text).not.toContain(`workspace-${rows.zeph}`);
      expect(unheld.refused).toBe(true);
      expect(unheld.text).toContain(MEMBER_MCP_TOOL.LIST_WORKSPACES);
      expect(unheld.text).toContain(`workspace-${rows.zeph}`);
      expect(unheld.text).not.toContain(rows.elsewhere);
    }),
);

it.effect(
  "an admin acting through the server reads the workspace's members and sets its photo but is refused its slug, which the owner changes",
  () =>
    Effect.gen(function* () {
      const { auth, fetch, services } = yield* standing;
      const owner = yield* Effect.promise(() => signUp(auth));
      const admin = yield* Effect.promise(() => signUp(auth));

      const workspaceId = yield* Effect.gen(function* () {
        const workspaceId = yield* openWorkspace(owner.userId);
        yield* joinWorkspace(workspaceId, admin.userId, WORKSPACE_ROLE.ADMIN);

        return workspaceId;
      }).pipe(Effect.provide(services));

      const callAs = (cookie: string, name: string, args: ToolArguments) =>
        Effect.gen(function* () {
          const token = yield* Effect.promise(() =>
            mintedToken(auth, cookie, {
              clientId: MCP_CLIENT.id,
              scope: [MEMBER_MCP_SCOPE.MCP],
              resource: RESOURCE,
            }),
          );

          const { client } = yield* connected(fetch, token, REVISION.MODERN);

          const answer = decodeAnswer(
            yield* Effect.promise(() => client.callTool({ name, arguments: args })),
          );

          yield* Effect.promise(() => client.close());

          return answer;
        });

      const members = yield* callAs(admin.cookie, MEMBER_MCP_TOOL.LIST_WORKSPACE_MEMBERS, {
        workspace: workspaceId,
      });

      const refused = yield* callAs(admin.cookie, MEMBER_MCP_TOOL.SET_WORKSPACE_SLUG, {
        workspace: workspaceId,
        slug: "seats",
      });

      const changed = yield* callAs(owner.cookie, MEMBER_MCP_TOOL.SET_WORKSPACE_SLUG, {
        workspace: workspaceId,
        slug: "seats",
      });

      const photo = yield* callAs(admin.cookie, MEMBER_MCP_TOOL.SET_WORKSPACE_PHOTO, {
        workspace: "seats",
        photo: "data:image/png;base64,iVBORw0KGgo=",
      });

      assert.notEqual(members.isError, true, members.content[0].text);
      assert.deepEqual(
        JSON.parse(members.content[0].text).members.map(
          ({ userId, role }: { userId: string; role: string }) => [userId, role],
        ),
        [
          [owner.userId, WORKSPACE_ROLE.OWNER],
          [admin.userId, WORKSPACE_ROLE.ADMIN],
        ],
      );
      assert.equal(refused.isError, true);
      assert.notEqual(changed.isError, true, changed.content[0].text);
      assert.deepEqual(JSON.parse(changed.content[0].text).workspace, {
        id: workspaceId,
        slug: "seats",
        name: "Test Workspace",
      });
      assert.notEqual(photo.isError, true, photo.content[0].text);
      assert.ok(Predicate.isString(JSON.parse(photo.content[0].text).workspace.photoVersion));
    }),
);

it.effect(
  "an admin acting through the server invites on the deployment's own origin and cancels, but gives no role, which the owner gives before removing them",
  () =>
    Effect.gen(function* () {
      const { auth, fetch, services } = yield* standing;
      const owner = yield* Effect.promise(() => signUp(auth));
      const admin = yield* Effect.promise(() => signUp(auth));

      const workspace = yield* Effect.gen(function* () {
        const workspaceId = yield* openWorkspace(owner.userId);
        yield* joinWorkspace(workspaceId, admin.userId, WORKSPACE_ROLE.ADMIN);

        return workspaceId;
      }).pipe(Effect.provide(services));

      const callAs = (cookie: string, name: string, args: ToolArguments) =>
        Effect.gen(function* () {
          const token = yield* Effect.promise(() =>
            mintedToken(auth, cookie, {
              clientId: MCP_CLIENT.id,
              scope: [MEMBER_MCP_SCOPE.MCP],
              resource: RESOURCE,
            }),
          );

          const { client } = yield* connected(fetch, token, REVISION.MODERN);

          const answer = decodeAnswer(
            yield* Effect.promise(() => client.callTool({ name, arguments: args })),
          );

          yield* Effect.promise(() => client.close());

          return answer;
        });

      const rolesOf = (text: string) =>
        JSON.parse(text).members.map(({ userId, role }: { userId: string; role: string }) => [
          userId,
          role,
        ]);

      const invited = yield* callAs(admin.cookie, MEMBER_MCP_TOOL.INVITE_TO_WORKSPACE, {
        workspace,
        email: "Newcomer@Example.com",
        role: WORKSPACE_ROLE.MEMBER,
      });

      const invitation = JSON.parse(invited.content[0].text).invitation;

      const listed = yield* callAs(admin.cookie, MEMBER_MCP_TOOL.LIST_WORKSPACE_INVITATIONS, {
        workspace,
      });

      const canceled = yield* callAs(admin.cookie, MEMBER_MCP_TOOL.CANCEL_WORKSPACE_INVITATION, {
        workspace,
        invitationId: invitation.id,
      });

      const unranked = yield* callAs(admin.cookie, MEMBER_MCP_TOOL.CHANGE_WORKSPACE_MEMBER_ROLE, {
        workspace,
        userId: owner.userId,
        role: WORKSPACE_ROLE.MEMBER,
      });

      const demoted = yield* callAs(owner.cookie, MEMBER_MCP_TOOL.CHANGE_WORKSPACE_MEMBER_ROLE, {
        workspace,
        userId: admin.userId,
        role: WORKSPACE_ROLE.MEMBER,
      });

      const removed = yield* callAs(owner.cookie, MEMBER_MCP_TOOL.REMOVE_WORKSPACE_MEMBER, {
        workspace,
        userId: admin.userId,
      });

      assert.notEqual(invited.isError, true, invited.content[0].text);
      assert.equal(invitation.email, "newcomer@example.com");
      assert.ok(invitation.acceptUrl.startsWith(`${MEMBER_MCP_TEST.ORIGIN}/`));
      assert.deepEqual(
        JSON.parse(listed.content[0].text).invitations.map(({ id }: { id: string }) => id),
        [invitation.id],
      );
      assert.deepEqual(JSON.parse(canceled.content[0].text).invitations, []);
      assert.equal(unranked.isError, true);
      assert.deepEqual(rolesOf(demoted.content[0].text), [
        [owner.userId, WORKSPACE_ROLE.OWNER],
        [admin.userId, WORKSPACE_ROLE.MEMBER],
      ]);
      assert.deepEqual(rolesOf(removed.content[0].text), [[owner.userId, WORKSPACE_ROLE.OWNER]]);
    }),
);

const decodeVariableNames = Schema.decodeUnknownSync(
  Schema.Struct({ variables: Schema.Array(Schema.Struct({ name: Schema.String })) }),
);

const keyedStanding = memberMcpStanding({ keyRing: AGENT_KEY_RING });

it.effect(
  "an owner sets and deletes a workspace environment variable its agents are handed, no answer carrying its value; a plain member reads its name and is refused a set",
  () =>
    Effect.gen(function* () {
      const { auth, fetch, services } = yield* keyedStanding;
      const owner = yield* Effect.promise(() => signUp(auth));
      const plain = yield* Effect.promise(() => signUp(auth));

      const workspaceId = yield* Effect.gen(function* () {
        const id = yield* openWorkspace(owner.userId);
        yield* joinWorkspace(id, plain.userId);

        return id;
      }).pipe(Effect.provide(services));

      const workspace = `workspace-${workspaceId}`;
      const value = "postgres://owner:s3cret@db.test/app";

      const callerAs = (cookie: string) =>
        Effect.gen(function* () {
          const token = yield* Effect.promise(() =>
            mintedToken(auth, cookie, {
              clientId: MCP_CLIENT.id,
              scope: [MEMBER_MCP_SCOPE.MCP],
              resource: RESOURCE,
            }),
          );

          const { client } = yield* connected(fetch, token, REVISION.MODERN);

          const call = (name: string, args: ToolArguments) =>
            Effect.promise(async () => {
              const answer = decodeAnswer(await client.callTool({ name, arguments: args }));
              const { text } = answer.content[0];

              return { refused: answer.isError === true, text, read: JSON.parse(text) };
            });

          return { client, call };
        });

      const ring = Result.getOrThrow(parseKeyRing(AGENT_KEY_RING));

      const handed = openWorkspaceEnvironmentNamingSecrets(ring, workspaceId).pipe(
        Effect.map((opened) => opened.environment),
        Effect.provide(services),
      );

      const asOwner = yield* callerAs(owner.cookie);
      const asPlain = yield* callerAs(plain.cookie);

      const set = yield* asOwner.call(MEMBER_MCP_TOOL.SET_ENVIRONMENT_VARIABLE, {
        workspace,
        name: "DATABASE_URL",
        value,
      });

      const afterSet = yield* handed;

      const listed = yield* asPlain.call(MEMBER_MCP_TOOL.LIST_ENVIRONMENT_VARIABLES, {
        workspace,
      });

      const refused = yield* asPlain.call(MEMBER_MCP_TOOL.SET_ENVIRONMENT_VARIABLE, {
        workspace,
        name: "DATABASE_URL",
        value: "postgres://plain@db.test/app",
      });

      const deleted = yield* asOwner.call(MEMBER_MCP_TOOL.DELETE_ENVIRONMENT_VARIABLE, {
        workspace,
        name: "DATABASE_URL",
      });

      const afterDelete = yield* handed;
      yield* Effect.promise(() => Promise.all([asOwner.client.close(), asPlain.client.close()]));

      assert.equal(set.refused, false);
      assert.deepEqual(afterSet, { DATABASE_URL: value });
      assert.equal(listed.refused, false);
      assert.deepEqual(
        decodeVariableNames(listed.read).variables.map(({ name }) => name),
        ["DATABASE_URL"],
      );
      assert.equal(refused.refused, true);
      assert.deepEqual(decodeVariableNames(deleted.read).variables, []);
      assert.deepEqual(afterDelete, {});

      for (const answered of [set, listed, refused, deleted]) {
        assert.ok(!answered.text.includes("s3cret"));
      }
    }),
);
