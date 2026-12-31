import { randomInt, randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { AGENT_BROWSER_TAB_OPENER } from "@repo/features/agent-browser-tab-wire";
import { DEVICE_AGENT_REQUEST_KIND } from "@repo/features/device-agent-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { INBOX_MESSAGE_AUTHOR } from "@repo/features/inbox-wire";
import { PAGE_SHOWER, taskPageOwner } from "@repo/features/page-wire";
import { DESCRIPTION_ACTOR } from "@repo/features/task-wire";
import { Viewer } from "@repo/wire";
import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { DateTime, Effect, Option, Record } from "effect";
import { upsertBrowserTab } from "../models/agent-browser-tabs.js";
import { claimDeviceAgentRequest } from "../models/device-agent-store.js";
import { registerDevice } from "../models/device-store.js";
import { claimChapterGeneration } from "../models/pull-request-chapters-store.js";
import { writePage } from "../models/task-pages.js";
import { itemVisibleTo, taskReachableBy, workspaceReachableBy } from "../models/workspace-store.js";
import { addWorkspaceTokenRepositories } from "../models/workspace-token-repository-store.js";
import { agentTable } from "../schemas/agent.js";
import { agentBrowserTab } from "../schemas/agent-browser-tab.js";
import { organization } from "../schemas/auth.js";
import { automation } from "../schemas/automation.js";
import { COMMAND_FAMILY, commandTable } from "../schemas/command.js";
import { descriptionRevision } from "../schemas/description-revision.js";
import { device } from "../schemas/device.js";
import { githubRepository } from "../schemas/github-repository.js";
import { inboxItem } from "../schemas/inbox.js";
import { inboxMessage } from "../schemas/inbox-message.js";
import { laterItem } from "../schemas/later-item.js";
import { memory } from "../schemas/memory.js";
import { pullRequestChapters } from "../schemas/pull-request-chapters.js";
import { conversations, turns } from "../schemas/storage.js";
import { task } from "../schemas/task.js";
import { taskPageVersion } from "../schemas/task-page.js";
import { taskSection } from "../schemas/task-section.js";
import { voiceCallTable } from "../schemas/voice-call.js";
import { workspaceRepository } from "../schemas/workspace-repository.js";
import { workspaceTokenRepository } from "../schemas/workspace-token-repository.js";
import {
  createTask,
  DEVICE_LAYOUT,
  getTestDB,
  joinWorkspace,
  openAccount,
  openHost,
  openInboxItem,
  openManagerAgent,
  openPrivateManager,
  openPrivateTask,
  openRunningTurn,
  openTaskAgent,
  openTwoTenants,
  openWorkspace,
  WORKSPACE_ROLE,
} from "../testing/index.js";
import { Database } from "./query.js";
import { memberDb, runAsSystem, scopedDb } from "./scoped-db.js";

const { Member, Agent, Runner, Device, Webhook, System } = Viewer.cases;

type AgentSide = (typeof Viewer.cases.Agent.Type)["side"];

const PUBLIC_SIDE: AgentSide = {
  soleReader: null,
  seesPrivate: false,
  privateManagerId: null,
};

const openTaskRows = (userId: string, workspace: string) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const now = yield* DateTime.nowAsDate;

    const { id: taskId } = yield* createTask(userId, {
      organizationId: workspace,
      name: "Flaky tests",
    });

    const agent = yield* openTaskAgent(userId, workspace, taskId);
    const item = yield* openInboxItem(userId, workspace, taskId, agent, false);
    yield* db.insert(descriptionRevision).values({
      taskId,
      seq: 1000,
      actor: DESCRIPTION_ACTOR.DEVELOPER,
      description: "Find the cause",
      changes: 1,
      startedAt: now,
      at: now,
    });
    yield* db.insert(voiceCallTable).values({
      liveSessionId: randomUUID(),
      callerId: userId,
      agentId: agent,
      voice: "marin",
      startedAt: now,
      leaseUntil: now,
    });

    return { workspace, task: taskId, agent, item };
  });

const openTenant = Effect.gen(function* () {
  const userId = yield* openAccount;
  const workspace = yield* openWorkspace(userId);
  const rows = yield* openTaskRows(userId, workspace);
  const manager = yield* openManagerAgent(userId, workspace);
  const now = yield* DateTime.nowAsDate;
  yield* Database.use((db) =>
    db.insert(inboxMessage).values({
      agentId: manager.id,
      chatId: randomUUID(),
      author: INBOX_MESSAGE_AUTHOR.MEMBER,
      authorName: "Test User",
      text: "Ship it",
      createdAt: now,
    }),
  );

  return { ...rows, userId, manager: manager.id };
});

const NEWEST_ITEMS = { at: sql`${inboxItem.updatedAt}`, among: sql`true` };

const ITEM_ID = sql<string>`${inboxItem.id}`;

const readAll = (viewer: Viewer) =>
  Effect.gen(function* () {
    const db = scopedDb(yield* Database).for(viewer);
    const workspaces = yield* db.selectWorkspaces({ id: organization.id });
    const tasks = yield* db.selectTasks({ id: task.id });
    const agents = yield* db.selectAgents({ id: agentTable.id });
    const items = yield* db.selectInboxItems({ id: inboxItem.id });
    const held = yield* db.selectConversations({ id: conversations.id });

    const messages = yield* db.selectInboxMessages({
      itemId: inboxMessage.itemId,
      agentId: inboxMessage.agentId,
    });

    const revisions = yield* db.selectDescriptionRevisions({ id: descriptionRevision.taskId });
    const calls = yield* db.selectVoiceCalls({ id: voiceCallTable.agentId });

    const ofConversations = yield* Database.use((all) =>
      all
        .select({ id: agentTable.id })
        .from(agentTable)
        .where(
          inArray(
            agentTable.conversationId,
            held.map(({ id }) => id),
          ),
        ),
    );

    const ids = (rows: readonly { readonly id: string }[]) =>
      [...new Set(rows.map(({ id }) => id))].sort();

    return {
      workspaces: ids(workspaces),
      tasks: ids(tasks),
      agents: ids(agents),
      items: ids(items),
      conversationAgents: ids(ofConversations),
      messageHolders: messages.map(({ itemId, agentId }) => itemId ?? agentId).sort(),
      revisions: ids(revisions),
      calls: ids(calls),
    };
  });

const NOTHING = {
  workspaces: [],
  tasks: [],
  agents: [],
  items: [],
  conversationAgents: [],
  messageHolders: [],
  revisions: [],
  calls: [],
};

const targetOf = Effect.fnUntraced(function* (userId: string, agentId: string) {
  const db = yield* Database;

  const [row] = yield* db
    .select({ conversationId: agentTable.conversationId })
    .from(agentTable)
    .where(eq(agentTable.id, agentId));

  if (row === undefined) return yield* Effect.die("the agent just written is gone");

  return { userId, conversationId: row.conversationId };
});

it.layer(getTestDB())("a database handle scoped to its viewer", (it) => {
  it.effect("selects a member's own tenant and none of another's", () =>
    Effect.gen(function* () {
      const tenants = [yield* openTenant, yield* openTenant];

      for (const tenant of tenants) {
        expect(yield* readAll(Member.make({ userId: tenant.userId }))).toEqual({
          workspaces: [tenant.workspace],
          tasks: [tenant.task],
          agents: [tenant.agent, tenant.manager].sort(),
          items: [tenant.item],
          conversationAgents: [tenant.agent, tenant.manager].sort(),
          messageHolders: [tenant.item, tenant.manager].sort(),
          revisions: [tenant.task],
          calls: [tenant.agent],
        });

        const own = yield* memberDb(tenant.userId);

        expect(yield* own.selectNewestInboxItems(NEWEST_ITEMS, () => ITEM_ID)).toEqual([
          { key: tenant.item },
        ]);
      }
    }),
  );

  it.effect("keeps a teammate from the agents, items, and pages of a task closed to them", () =>
    Effect.gen(function* () {
      const owner = yield* openTenant;
      const teammate = yield* openAccount;
      yield* joinWorkspace(owner.workspace, teammate);
      const db = yield* Database;

      const page = Option.getOrThrow(
        yield* writePage(
          owner.userId,
          taskPageOwner(owner.task),
          { title: "Findings", html: "<p>Found</p>" },
          { kind: PAGE_SHOWER.AGENT, agentId: owner.agent },
        ),
      );

      const reads = (userId: string) =>
        Effect.gen(function* () {
          const scoped = scopedDb(db).forMember(userId);

          return {
            agents: yield* scoped.selectAgents(
              { id: agentTable.id },
              eq(agentTable.id, owner.agent),
            ),
            newestItems: yield* scoped.selectNewestInboxItems(NEWEST_ITEMS, () => ITEM_ID),
            pages: yield* scoped.selectPages({ id: taskPageVersion.pageId }),
          };
        });

      const reached = {
        agents: [{ id: owner.agent }],
        newestItems: [{ key: owner.item }],
        pages: [{ id: page.id }],
      };

      expect(yield* reads(teammate)).toEqual(reached);
      yield* db
        .update(task)
        .set({ githubAccess: GITHUB_ACCESS.TOKEN })
        .where(eq(task.id, owner.task));
      expect(yield* reads(owner.userId)).toEqual(reached);
      expect(yield* reads(teammate)).toEqual({ agents: [], newestItems: [], pages: [] });
    }),
  );

  it.effect(
    "selects a member's own sections and their workspaces' automations, and writes only the automations, memories, and later items they hold",
    () =>
      Effect.gen(function* () {
        const { one, two } = yield* openTwoTenants;
        const db = yield* Database;

        const reads = (userId: string) =>
          Effect.gen(function* () {
            const scoped = scopedDb(db).for(Member.make({ userId }));
            const automations = yield* scoped.selectAutomations({ id: automation.id });
            const sections = yield* scoped.selectTaskSections({ ownerId: taskSection.userId });

            return { automations, sections };
          });

        for (const { userId, teammateId, automationId } of [one, two]) {
          const automations = [{ id: automationId }];
          expect(yield* reads(userId)).toEqual({ automations, sections: [{ ownerId: userId }] });
          expect(yield* reads(teammateId)).toEqual({ automations, sections: [] });
        }

        const own = scopedDb(db).forMember(one.userId);
        const workspaces = [one.workspaceId, two.workspaceId];
        const automations = inArray(automation.organizationId, workspaces);
        const memories = inArray(memory.organizationId, workspaces);
        const laterItems = inArray(laterItem.userId, [one.userId, two.userId]);
        const stamped = new Date("2026-11-13T02:00:00Z");

        const rows = Effect.all({
          automations: db
            .select({ holder: automation.organizationId, at: automation.updatedAt })
            .from(automation)
            .where(automations),
          memories: db
            .select({ holder: memory.organizationId, at: memory.updatedAt })
            .from(memory)
            .where(memories),
          laterItems: db
            .select({ holder: laterItem.userId, at: laterItem.completedAt })
            .from(laterItem)
            .where(laterItems),
        });

        const holders = new Set([one.workspaceId, one.userId]);
        const held = yield* rows;

        yield* own.updateAutomations({ updatedAt: stamped }, automations);
        yield* own.updateMemories({ updatedAt: stamped }, memories);
        yield* own.updateLaterItems({ completedAt: stamped }, laterItems);

        for (const { holder, at } of Object.values(yield* rows).flat()) {
          expect(at?.getTime() === stamped.getTime()).toBe(holders.has(holder));
        }

        yield* own.deleteAutomations(automations);
        yield* own.deleteMemories(memories);
        yield* own.deleteLaterItems(laterItems);
        const left = yield* rows;

        for (const table of ["automations", "memories", "laterItems"] as const) {
          const foreign = held[table].filter(({ holder }) => !holders.has(holder));

          expect(foreign.length).toBeGreaterThan(0);
          expect(held[table].length).toBeGreaterThan(foreign.length);
          expect(left[table]).toHaveLength(foreign.length);
          expect(left[table].some(({ holder }) => holders.has(holder))).toBe(false);
        }
      }),
  );

  it.effect("selects an agent its workspace's tasks, and none of another tenant's", () =>
    Effect.gen(function* () {
      const own = yield* openTenant;
      const foreign = yield* openTenant;
      const other = yield* openTaskRows(own.userId, own.workspace);
      yield* openWorkspace(own.userId);

      const viewer = (taskId: string) =>
        Agent.make({
          agentId: own.agent,
          userId: own.userId,
          scope: { taskId, repository: null },
          side: PUBLIC_SIDE,
        });

      const read = {
        workspaces: [own.workspace],
        tasks: [own.task, other.task].sort(),
        agents: [own.agent, own.manager, other.agent].sort(),
        items: [own.item, other.item].sort(),
        conversationAgents: [own.agent, own.manager, other.agent].sort(),
        messageHolders: [own.item, own.manager, other.item].sort(),
        revisions: [own.task, other.task].sort(),
        calls: [own.agent, other.agent].sort(),
      };

      expect(yield* readAll(viewer(own.task))).toEqual(read);
      expect(yield* readAll(viewer(foreign.task))).toEqual({ ...read, workspaces: [] });
    }),
  );

  it.effect("keeps an agent to the private tasks and Managers of its own side", () =>
    Effect.gen(function* () {
      const { userId, workspace, task: publicTask, agent, manager } = yield* openTenant;

      const openSide = (name: string) =>
        Effect.gen(function* () {
          const { id } = yield* openPrivateManager(userId, workspace);
          const { id: taskId } = yield* openPrivateTask(userId, workspace, id, name);

          return { id, taskId, agent: yield* openTaskAgent(userId, workspace, taskId) };
        });

      const mine = yield* openSide("Mine");
      const theirs = yield* openSide("Theirs");

      const reads = (side: Partial<AgentSide>) =>
        Effect.map(
          readAll(
            Agent.make({
              agentId: agent,
              userId,
              scope: { taskId: null, repository: null },
              side: { ...PUBLIC_SIDE, ...side },
            }),
          ),
          ({ tasks, agents }) => ({ tasks, agents }),
        );

      const open = { tasks: [publicTask], agents: [agent, manager] };

      const joined = (...sides: readonly (typeof mine)[]) => ({
        tasks: [...open.tasks, ...sides.map(({ taskId }) => taskId)].sort(),
        agents: [...open.agents, ...sides.flatMap((side) => [side.id, side.agent])].sort(),
      });

      expect(yield* reads({})).toEqual(joined());
      expect(yield* reads({ privateManagerId: mine.id })).toEqual(joined(mine));
      expect(yield* reads({ seesPrivate: true })).toEqual(joined(mine, theirs));
    }),
  );

  it.effect("keeps an agent from rows reached through a repository its token does not hold", () =>
    Effect.gen(function* () {
      const tenant = yield* openTenant;
      const { userId } = tenant;
      const token = { githubAccess: GITHUB_ACCESS.TOKEN, repository: "Acme/Api" };
      yield* Database.use((db) => db.update(task).set(token).where(eq(task.id, tenant.task)));
      yield* Database.use((db) =>
        db.update(agentTable).set(token).where(eq(agentTable.id, tenant.agent)),
      );

      const reads = (
        repository: { ownerId: string; repository: string } | null,
        soleReader: string | null = null,
      ) =>
        Effect.map(
          readAll(
            Agent.make({
              agentId: tenant.manager,
              userId,
              scope: { taskId: null, repository },
              side: { ...PUBLIC_SIDE, soleReader },
            }),
          ),
          ({ tasks, agents, items }) => ({ tasks, agents, items }),
        );

      const withheld = { tasks: [], agents: [tenant.manager], items: [] };

      const answered = {
        tasks: [tenant.task],
        agents: [tenant.agent, tenant.manager].sort(),
        items: [tenant.item],
      };

      expect(yield* reads({ ownerId: userId, repository: "acme/api" })).toEqual(answered);
      expect(yield* reads(null, userId)).toEqual(answered);
      expect(yield* reads(null, "user-else")).toEqual(withheld);
      expect(yield* reads({ ownerId: userId, repository: "acme/web" })).toEqual(withheld);
      expect(yield* reads({ ownerId: "user-else", repository: "acme/api" })).toEqual(withheld);
      expect(yield* reads(null)).toEqual(withheld);
    }),
  );

  it.effect("keeps an agent's own task and itself whatever repository its token holds", () =>
    Effect.gen(function* () {
      const tenant = yield* openTenant;
      const { userId } = tenant;
      const token = { githubAccess: GITHUB_ACCESS.TOKEN, repository: "acme/api" };
      yield* Database.use((db) => db.update(task).set(token).where(eq(task.id, tenant.task)));
      yield* Database.use((db) =>
        db.update(agentTable).set(token).where(eq(agentTable.id, tenant.agent)),
      );
      const other = yield* openTaskAgent(userId, tenant.workspace, tenant.task);
      yield* Database.use((db) => db.update(agentTable).set(token).where(eq(agentTable.id, other)));

      const viewer = Agent.make({
        agentId: tenant.agent,
        userId,
        scope: { taskId: tenant.task, repository: { ownerId: userId, repository: "acme/web" } },
        side: PUBLIC_SIDE,
      });

      expect(yield* readAll(viewer)).toEqual({
        workspaces: [tenant.workspace],
        tasks: [tenant.task],
        agents: [tenant.agent, tenant.manager].sort(),
        items: [tenant.item],
        conversationAgents: [tenant.agent, tenant.manager].sort(),
        messageHolders: [tenant.item, tenant.manager].sort(),
        revisions: [tenant.task],
        calls: [tenant.agent],
      });
    }),
  );

  it.effect("selects nothing for a webhook or a system viewer", () =>
    Effect.gen(function* () {
      yield* openTenant;

      for (const viewer of [
        Webhook.make({ source: "github" }),
        System.make({ job: "due-checks" }),
      ]) {
        expect(yield* readAll(viewer)).toEqual(NOTHING);
      }
    }),
  );

  it.effect("keeps a runner to its own agent, and from another agent's turn", () =>
    Effect.gen(function* () {
      const { userId, workspace, task: taskId, agent } = yield* openTenant;
      const other = yield* openTaskAgent(userId, workspace, taskId);
      const db = yield* Database;

      const own = yield* targetOf(userId, agent);
      const ownTurn = yield* openRunningTurn(own, []);
      const otherTurn = yield* openRunningTurn(yield* targetOf(userId, other), []);
      const viewer = Runner.make(own);
      const runner = scopedDb(db).for(viewer);

      expect(yield* readAll(viewer)).toEqual({
        ...NOTHING,
        agents: [agent],
        conversationAgents: [agent],
        calls: [agent],
      });
      expect(yield* runner.selectTurns({ id: turns.id })).toEqual([{ id: ownTurn }]);
      expect(yield* runner.selectTurns({ id: turns.id }, eq(turns.id, otherTurn))).toEqual([]);

      const stranger = Runner.make({ ...own, userId: yield* openAccount });
      expect(yield* scopedDb(db).for(stranger).selectTurns({ id: turns.id })).toEqual([]);
    }),
  );

  it.effect("keeps a device to its own account's agents and its own commands", () =>
    Effect.gen(function* () {
      const own = yield* openTenant;
      const foreign = yield* openTenant;
      const { deviceId } = yield* openHost(own.userId);
      const id = randomUUID();
      const db = yield* Database;
      yield* db.insert(commandTable).values({
        id,
        family: COMMAND_FAMILY.AGENT_REQUEST,
        agentId: own.agent,
        userId: own.userId,
        deviceId,
        kind: DEVICE_AGENT_REQUEST_KIND.READ_FILE,
        args: { path: "notes.txt" },
      });

      const claimedBy = (viewer: Viewer) =>
        Effect.map(claimDeviceAgentRequest(scopedDb(db).for(viewer), id), Option.isSome);

      const viewer = Device.make({ deviceId, userId: own.userId });
      const stranger = Device.make({ deviceId, userId: foreign.userId });
      const turn = yield* openRunningTurn(yield* targetOf(own.userId, own.agent), []);
      const turnsOf = (reader: Viewer) => scopedDb(db).for(reader).selectTurns({ id: turns.id });

      expect((yield* readAll(viewer)).agents).toEqual([own.agent, own.manager].sort());
      expect((yield* readAll(stranger)).agents).toEqual([foreign.agent, foreign.manager].sort());
      expect(yield* turnsOf(viewer)).toEqual([{ id: turn }]);
      expect(yield* turnsOf(stranger)).toEqual([]);
      expect(yield* claimedBy(stranger)).toBe(false);
      expect(yield* claimedBy(Device.make({ deviceId: randomUUID(), userId: own.userId }))).toBe(
        false,
      );
      expect(yield* claimedBy(Member.make({ userId: own.userId }))).toBe(false);
      expect(yield* claimedBy(viewer)).toBe(true);
    }),
  );

  it.effect("lends a machine to its owner's teammates until the owner pauses it", () =>
    Effect.gen(function* () {
      const owner = yield* openTenant;
      const teammate = yield* openTenant;
      const outsider = yield* openTenant;
      yield* joinWorkspace(owner.workspace, teammate.userId);
      const db = yield* Database;
      const id = randomUUID();
      yield* registerDevice(owner.userId, { id, name: "Studio", ...DEVICE_LAYOUT });

      const pause = (agentsPausedAt: Date | null) =>
        db.update(device).set({ agentsPausedAt }).where(eq(device.id, id));

      const mayUse = (viewer: Viewer) =>
        Effect.map(
          scopedDb(db).for(viewer).selectDevices({ id: device.id }, eq(device.id, id)),
          (rows) => rows.length === 1,
        );

      const mayChange = (viewer: Viewer) =>
        Effect.map(
          scopedDb(db)
            .for(viewer)
            .updateOwnDevices({ name: "Studio" }, eq(device.id, id))
            .returning({ id: device.id }),
          (rows) => rows.length === 1,
        );

      const agentOf = ({ userId }: { userId: string }, on: { agent: string; task: string }) =>
        Agent.make({
          agentId: on.agent,
          userId,
          scope: { taskId: on.task, repository: null },
          side: PUBLIC_SIDE,
        });

      const viewers = {
        owner: Member.make({ userId: owner.userId }),
        teammate: Member.make({ userId: teammate.userId }),
        outsider: Member.make({ userId: outsider.userId }),
        ownersAgent: agentOf(owner, owner),
        teammatesAgent: agentOf(teammate, owner),
        teammatesAgentElsewhere: agentOf(teammate, teammate),
        itself: Device.make({ userId: owner.userId, deviceId: id }),
        ownersOtherDevice: Device.make({ userId: owner.userId, deviceId: randomUUID() }),
        runner: Runner.make(yield* targetOf(owner.userId, owner.agent)),
        webhook: Webhook.make({ source: "github" }),
      };

      const nobody = {
        owner: false,
        teammate: false,
        outsider: false,
        ownersAgent: false,
        teammatesAgent: false,
        teammatesAgentElsewhere: false,
        itself: false,
        ownersOtherDevice: false,
        runner: false,
        webhook: false,
      };

      const ownersAlone = { ...nobody, owner: true, ownersAgent: true, itself: true };

      expect(yield* Effect.all(Record.map(viewers, mayUse))).toEqual({
        ...ownersAlone,
        teammate: true,
        teammatesAgent: true,
      });
      yield* pause(yield* DateTime.nowAsDate);
      expect(yield* Effect.all(Record.map(viewers, mayUse))).toEqual(ownersAlone);
      yield* pause(null);
      expect(yield* Effect.all(Record.map(viewers, mayChange))).toEqual({
        ...nobody,
        owner: true,
        itself: true,
      });
    }),
  );

  it.effect("runs a system job on an unscoped handle that names it", () =>
    Effect.gen(function* () {
      const { task: taskId } = yield* openTenant;

      const read = yield* Effect.gen(function* () {
        const db = yield* Database;
        const rows = yield* db.select({ id: task.id }).from(task).where(eq(task.id, taskId));

        return { job: "job" in db ? db.job : undefined, rows };
      }).pipe(runAsSystem("due-checks"));

      expect(read).toEqual({ job: "due-checks", rows: [{ id: taskId }] });
      expect(yield* Database).not.toHaveProperty("job");
    }),
  );

  it.effect("updates and deletes a member's own tasks and none of another's", () =>
    Effect.gen(function* () {
      const own = yield* openTenant;
      const foreign = yield* openTenant;
      const db = scopedDb(yield* Database).forMember(own.userId);
      const both = inArray(task.id, [own.task, foreign.task]);

      const named = Database.use((all) =>
        all.select({ id: task.id, name: task.name }).from(task).where(both),
      );

      yield* db.updateTasks({ name: "Renamed" }, both);
      expect(new Map((yield* named).map(({ id, name }) => [id, name]))).toEqual(
        new Map([
          [own.task, "Renamed"],
          [foreign.task, "Flaky tests"],
        ]),
      );

      yield* db.deleteTasks(both);
      expect((yield* named).map(({ id }) => id)).toEqual([foreign.task]);
    }),
  );

  it.effect("updates a member's own inbox items and none of another's", () =>
    Effect.gen(function* () {
      const own = yield* openTenant;
      const foreign = yield* openTenant;
      const db = scopedDb(yield* Database).forMember(own.userId);
      const both = inArray(inboxItem.id, [own.item, foreign.item]);

      const updated = yield* db.updateInboxItems({ title: "Renamed" }, both).returning({
        id: inboxItem.id,
      });

      expect(updated).toEqual([{ id: own.item }]);
    }),
  );

  it.effect("reaches the repositories of a member's own workspace and none of another's", () =>
    Effect.gen(function* () {
      const own = yield* openTenant;
      const foreign = yield* openTenant;
      const all = yield* Database;
      const workspaces = [own.workspace, foreign.workspace];
      const now = yield* DateTime.nowAsDate;
      const repositoryId = randomInt(1, 1_000_000_000);
      const checked = { appCheckedAt: now };
      yield* all
        .insert(githubRepository)
        .values({ id: repositoryId, fullName: `acme/${repositoryId}`, githubUpdatedAt: now });

      for (const { userId, workspace } of [own, foreign]) {
        yield* all
          .insert(workspaceRepository)
          .values({ organizationId: workspace, githubRepositoryId: repositoryId });
        yield* addWorkspaceTokenRepositories(
          yield* memberDb(userId),
          workspace,
          ["acme/side"],
          now,
        );
        yield* claimChapterGeneration(yield* memberDb(userId), {
          organizationId: workspace,
          repository: "acme/side",
          pullRequestNumber: 7,
          baseSha: "base",
          headSha: "head",
          now,
        });
      }

      const seenBy = (viewer: Viewer) =>
        Effect.gen(function* () {
          const db = scopedDb(all).for(viewer);

          return {
            chapters: yield* db.selectPullRequestChapters(
              { id: pullRequestChapters.organizationId },
              inArray(pullRequestChapters.organizationId, workspaces),
            ),
            onTokens: yield* db.selectTokenRepositories(
              { id: workspaceTokenRepository.organizationId },
              inArray(workspaceTokenRepository.organizationId, workspaces),
            ),
          };
        });

      const member = Member.make({ userId: own.userId });

      const agent = Agent.make({
        agentId: own.agent,
        userId: own.userId,
        scope: { taskId: null, repository: null },
        side: PUBLIC_SIDE,
      });

      expect(yield* seenBy(member)).toEqual({
        chapters: [{ id: own.workspace }],
        onTokens: [{ id: own.workspace }],
      });
      expect(yield* seenBy(agent)).toEqual({ chapters: [], onTokens: [] });

      const db = scopedDb(all).for(member);
      const everywhere = inArray(workspaceTokenRepository.organizationId, workspaces);
      yield* db.updateWorkspaceRepositories(
        checked,
        inArray(workspaceRepository.organizationId, workspaces),
      );
      yield* db.deleteTokenRepositories(everywhere);

      expect(
        yield* all
          .select({ id: workspaceRepository.organizationId })
          .from(workspaceRepository)
          .where(
            and(
              inArray(workspaceRepository.organizationId, workspaces),
              isNotNull(workspaceRepository.appCheckedAt),
            ),
          ),
      ).toEqual([{ id: own.workspace }]);
      expect(
        yield* all
          .select({ id: workspaceTokenRepository.organizationId })
          .from(workspaceTokenRepository)
          .where(everywhere),
      ).toEqual([{ id: foreign.workspace }]);
    }),
  );

  it.effect("answers a workspace's handle only to a member who holds the role asked for", () =>
    Effect.gen(function* () {
      const [owner, admin, plain, outsider] = [
        yield* openAccount,
        yield* openAccount,
        yield* openAccount,
        yield* openAccount,
      ];

      const workspaceId = yield* openWorkspace(owner);
      yield* joinWorkspace(workspaceId, admin, WORKSPACE_ROLE.ADMIN);
      yield* joinWorkspace(workspaceId, plain, WORKSPACE_ROLE.MEMBER);

      const answered = (userId: string) =>
        Effect.forEach(
          [WORKSPACE_ROLE.MEMBER, WORKSPACE_ROLE.ADMIN, WORKSPACE_ROLE.OWNER],
          (role) =>
            memberDb(userId).pipe(
              Effect.flatMap((db) => db.requireRole(workspaceId, role)),
              Effect.match({
                onSuccess: (db) => [db.workspace.id, db.userId],
                onFailure: (refused) => refused._tag,
              }),
            ),
        );

      const REQUIRED = "WorkspaceRoleRequired";
      const UNREACHED = "WorkspaceUnreached";
      const held = (userId: string) => [workspaceId, userId];

      expect(yield* answered(owner)).toEqual([held(owner), held(owner), held(owner)]);
      expect(yield* answered(admin)).toEqual([held(admin), held(admin), REQUIRED]);
      expect(yield* answered(plain)).toEqual([held(plain), REQUIRED, REQUIRED]);
      expect(yield* answered(outsider)).toEqual([UNREACHED, UNREACHED, UNREACHED]);
    }),
  );

  it.effect("updates and deletes a member's own agents and tabs and none of another's", () =>
    Effect.gen(function* () {
      const own = yield* openTenant;
      const foreign = yield* openTenant;
      const db = scopedDb(yield* Database).forMember(own.userId);
      const both = inArray(agentTable.id, [own.agent, foreign.agent]);

      const tabOf = Effect.fnUntraced(function* ({ userId, agent }: typeof own) {
        const { conversationId } = yield* targetOf(userId, agent);

        return yield* upsertBrowserTab({
          conversationId,
          targetId: randomUUID(),
          address: "https://app.test",
          title: "App",
          openedBy: { kind: AGENT_BROWSER_TAB_OPENER.AGENT },
        });
      });

      const ownTab = yield* tabOf(own);
      const foreignTab = yield* tabOf(foreign);

      const renamed = yield* db
        .updateAgents({ title: "Renamed" }, both)
        .returning({ id: agentTable.id });

      const retitled = yield* db
        .updateBrowserTabs(
          { title: "Retitled" },
          inArray(agentBrowserTab.id, [ownTab.id, foreignTab.id]),
        )
        .returning({ id: agentBrowserTab.id });

      const deleted = yield* db.deleteAgents(both).returning({ id: agentTable.id });

      expect({ renamed, retitled, deleted }).toEqual({
        renamed: [{ id: own.agent }],
        retitled: [{ id: ownTab.id }],
        deleted: [{ id: own.agent }],
      });
    }),
  );

  it.effect("keeps a teammate's writes from the agent of a task closed to them", () =>
    Effect.gen(function* () {
      const starter = yield* openAccount;
      const teammate = yield* openAccount;
      const workspace = yield* openWorkspace(starter);
      yield* joinWorkspace(workspace, teammate);
      const rows = yield* openTaskRows(starter, workspace);
      const all = yield* Database;
      yield* all
        .update(task)
        .set({ githubAccess: GITHUB_ACCESS.TOKEN })
        .where(eq(task.id, rows.task));
      const db = scopedDb(all).forMember(teammate);
      const agent = eq(agentTable.id, rows.agent);

      expect(yield* db.updateAgents({ title: "Renamed" }, agent).returning()).toEqual([]);
      expect(yield* db.deleteAgents(agent).returning()).toEqual([]);
    }),
  );

  it.effect("writes a member's selects as the reach helpers do", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const userId = "user-1";
      const scoped = scopedDb(db).for(Member.make({ userId }));

      expect(scoped.selectWorkspaces({ id: organization.id }).toSQL()).toEqual(
        db
          .select({ id: organization.id })
          .from(organization)
          .where(workspaceReachableBy(userId, organization.id))
          .toSQL(),
      );
      expect(scoped.selectTasks({ id: task.id }).toSQL()).toEqual(
        db.select({ id: task.id }).from(task).where(taskReachableBy(userId)).toSQL(),
      );
      expect(scoped.selectInboxItems({ id: inboxItem.id }).toSQL()).toEqual(
        db.select({ id: inboxItem.id }).from(inboxItem).where(itemVisibleTo(userId)).toSQL(),
      );

      const { at, among } = NEWEST_ITEMS;
      const inWorkspaces = workspaceReachableBy(userId, inboxItem.organizationId);

      expect(
        scopedDb(db)
          .forMember(userId)
          .selectNewestInboxItems(NEWEST_ITEMS, () => ITEM_ID)
          .toSQL(),
      ).toEqual(
        db
          .select({ key: ITEM_ID })
          .from(
            sql`(select ${inboxItem}.*, ${at} as sorted_at from ${inboxItem} where ${inWorkspaces} and ${among} order by sorted_at desc offset 0) as ${inboxItem}`,
          )
          .where(itemVisibleTo(userId))
          .orderBy(desc(sql`${inboxItem}.sorted_at`))
          .toSQL(),
      );
    }),
  );
});
