import { randomBytes, randomUUID } from "node:crypto";
import { describe, expect, it } from "@effect/vitest";
import { AGENT_KIND } from "@repo/features/agent-wire";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_FIRING,
  AUTOMATION_RUN_REASON,
  AUTOMATION_RUN_STATUS,
  AUTOMATION_TARGET,
  AUTOMATION_TRIGGER,
} from "@repo/features/automation-wire";
import { MESSAGE_SEARCH_SORT, messageSearchWords } from "@repo/features/message-search-query";
import { agentPageOwner, PAGE_SHOWER, taskPageOwner } from "@repo/features/page-wire";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { and, eq, inArray } from "drizzle-orm";
import { Effect, Exit, Option, Redacted, Result, Schema, Stream } from "effect";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { agentTable } from "../../schemas/agent.js";
import { member, user } from "../../schemas/auth.js";
import { automation, automationRun } from "../../schemas/automation.js";
import { follower } from "../../schemas/follower.js";
import { inboxItem } from "../../schemas/inbox.js";
import { inboxMessage } from "../../schemas/inbox-message.js";
import { managerEveryone } from "../../schemas/manager-everyone.js";
import { managerMember } from "../../schemas/manager-member.js";
import { conversations, turns } from "../../schemas/storage.js";
import { task as taskTable } from "../../schemas/task.js";
import { taskBlock } from "../../schemas/task-block.js";
import { taskPageVersion } from "../../schemas/task-page.js";
import { workspaceEnvironmentVariable } from "../../schemas/workspace-environment-variable.js";
import { SHORTLIST_SUBJECT } from "../../shortlist-vocabulary.js";
import { FOLLOWER_TARGET, MANAGER_MEMBER_ROLE } from "../../storage-vocabulary.js";
import { SyncListener } from "../../sync/listener.js";
import { SyncNotificationSchema, TOPIC } from "../../sync/notification.js";
import {
  createTask,
  getTestDB,
  joinManager,
  joinWorkspace,
  leaveWorkspace,
  openAccount,
  openChiefOfStaff,
  openInboxItem,
  openManagerAgent,
  openPrivateManager,
  openPrivateTask,
  openRunningTurn,
  openTaskAgent,
  openWorkspace,
  updateTask,
  workspaceDb,
} from "../../testing/index.js";
import { deletePersonalAgents } from "../account-leaving.js";
import {
  listAgentVariables,
  removeAgentVariable,
  setAgentVariables,
} from "../agent-environment-store.js";
import {
  deleteAgent,
  listWorkspaceAgents,
  readChosenIdHolder,
  readMessageableAgent,
  readVisibleAgent,
} from "../agent-store.js";
import {
  createAutomation,
  deleteAutomationCommitted,
  failedRunToldTo,
  listAutomations,
  readAutomation,
  takeOverAutomationCommitted,
  updateAutomationCommitted,
} from "../automation-store.js";
import {
  addManagerMember,
  allowManagerServers,
  countManagerTasks,
  handOverManager,
  listManagerMembers,
  listManagerPeople,
  makeManagerPrivate,
  makeManagerPublic,
  managersOwnedBy,
  readManagerServers,
  readServersOverAgent,
  removeManagerMember,
} from "../manager-member-store.js";
import { searchMessages } from "../message-search.js";
import { removeWorkspaceMember } from "../organization-store.js";
import { parseKeyRing, sealWorkspaceVariable } from "../provider-key-seal.js";
import { listEveryWorkspaceVariable, rewrapWorkspaceVariableRow } from "../sealed-secret-rows.js";
import {
  createShortlistItem,
  listShortlist,
  readShortlistItem,
  removeShortlistItem,
  type ShortlistItemChanges,
  updateShortlistItem,
} from "../shortlist-store.js";
import { addTaskBlock } from "../task-block-store.js";
import { readTaskCounts } from "../task-counts.js";
import { listTaskFollowers } from "../task-follower-store.js";
import { readPageById, writePage } from "../task-pages.js";
import { listTaskOutlines, listTasks, readTask, setTaskParent } from "../task-store.js";
import {
  listWorkspaceVariables,
  openWorkspaceConfigsFor,
  openWorkspaceEnvironmentNamingSecrets,
  removeWorkspaceVariable,
  setWorkspaceVariables,
} from "../workspace-environment-store.js";
import { itemVisibleTo, visibleManagerIds } from "../workspace-store.js";

const SECRET_WORD = "zanzibar";

const sweep = (organizationId: string, targetAgentId: string) => ({
  organizationId,
  repositories: [],
  name: "Runway sweep",
  trigger: {
    kind: AUTOMATION_TRIGGER.SCHEDULE,
    cron: "0 2 * * *",
    timezone: "Europe/London",
  },
  action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Check the runway." },
  guards: AUTOMATION_DEFAULT_GUARDS,
  nextRunAt: new Date("2026-10-15T01:00:00Z"),
  webhookSecretHash: null,
  target: { kind: AUTOMATION_TARGET.SAME_AGENT, agentId: targetAgentId },
});

const openTeam = Effect.gen(function* () {
  const db = yield* Database;
  const workspaceOwner = yield* openAccount;
  const admin = yield* openAccount;
  const teammate = yield* openAccount;
  const creator = yield* openAccount;
  const invited = yield* openAccount;
  const workspace = yield* openWorkspace(workspaceOwner);

  for (const joining of [admin, teammate, creator, invited]) {
    yield* joinWorkspace(workspace, joining);
  }

  yield* db
    .update(member)
    .set({ role: WORKSPACE_ROLE.ADMIN })
    .where(and(eq(member.organizationId, workspace), eq(member.userId, admin)));

  const manager = yield* openPrivateManager(creator, workspace);
  yield* joinManager(manager.id, invited);

  return {
    workspace,
    manager,
    creator,
    invited,
    members: [creator, invited],
    others: [workspaceOwner, admin, teammate],
  };
});

const openPrivateWork = Effect.gen(function* () {
  const db = yield* Database;
  const team = yield* openTeam;
  const { workspace, manager, creator } = team;
  const task = yield* openPrivateTask(creator, workspace, manager.id, `Raise ${SECRET_WORD}`);
  const coder = yield* openTaskAgent(creator, workspace, task.id);

  return { ...team, db, task, coder };
});

const SEALED = { keyVersion: 1, sealedDataKey: "sealed-key", sealedValue: "sealed-value" };

const savedBy = (userId: string, managerId: string, name = "BANK_TOKEN") =>
  Effect.flatMap(memberDb(userId), (db) =>
    setAgentVariables(db, managerId, [{ name, sealed: SEALED }], true, new Date(0)),
  );

const storedNames = (managerId: string) =>
  Effect.map(
    Database.use((db) =>
      db
        .select({ name: workspaceEnvironmentVariable.name })
        .from(workspaceEnvironmentVariable)
        .where(eq(workspaceEnvironmentVariable.agentId, managerId)),
    ),
    (rows) => rows.map(({ name }) => name),
  );

const memberIds = (managerId: string) =>
  Effect.map(listManagerMembers(managerId), (members) =>
    members.map(({ userId, role }) => [userId, role]),
  );

const removed = {
  standsStopped: () => Effect.succeed(true),
  beforeDelete: () => Effect.void,
};

const searched = (userId: string, workspaceId: string) =>
  Effect.map(
    searchMessages({
      userId,
      workspaceId,
      words: messageSearchWords(SECRET_WORD),
      filters: {},
      sort: MESSAGE_SEARCH_SORT.BEST,
    }),
    (hits) => hits.length,
  );

it.layer(getTestDB())(
  "a private Manager's work, which only its members read, whatever their workspace role",
  (it) => {
    describe("agents and tasks", () => {
      it.effect("the Manager is read, listed, and messaged by its members alone", () =>
        Effect.gen(function* () {
          const { workspace, manager, members, others } = yield* openTeam;

          const reads = (userId: string) =>
            Effect.gen(function* () {
              const listed = yield* listWorkspaceAgents(userId, workspace, { limit: 10 });

              return [
                Option.isSome(yield* readVisibleAgent(userId, manager.id)),
                Option.isSome(yield* readMessageableAgent(userId, manager.id)),
                listed.some((agent) => agent.id === manager.id),
                (yield* visibleManagerIds(userId)).includes(manager.id),
              ];
            });

          for (const userId of members) {
            expect(yield* reads(userId)).toEqual([true, true, true, true]);
          }

          for (const userId of others) {
            expect(yield* reads(userId)).toEqual([false, false, false, false]);
          }
        }),
      );

      it.effect("a private task and the agents on it are read by the Manager's members alone", () =>
        Effect.gen(function* () {
          const { workspace, task, coder, members, others } = yield* openPrivateWork;

          const reads = (userId: string) =>
            Effect.gen(function* () {
              const listed = yield* listTasks(yield* memberDb(userId), workspace);
              const outlined = yield* listTaskOutlines(yield* memberDb(userId), workspace);

              return [
                Option.isSome(yield* readTask(yield* memberDb(userId), task.id)),
                listed.some((each) => each.id === task.id),
                outlined.some((each) => each.id === task.id),
                Option.isSome(yield* readVisibleAgent(userId, coder)),
                Option.isSome(yield* readMessageableAgent(userId, coder)),
                (yield* readTaskCounts(yield* memberDb(userId), [task.id])).has(task.id),
              ];
            });

          for (const userId of members) {
            expect(yield* reads(userId)).toEqual([true, true, true, true, true, true]);
          }

          for (const userId of others) {
            expect(yield* reads(userId)).toEqual([false, false, false, false, false, false]);
          }
        }),
      );

      it.effect("a member taken off the Manager, or out of the workspace, reads none of it", () =>
        Effect.gen(function* () {
          const { db, workspace, manager, task, coder, creator, invited } = yield* openPrivateWork;
          yield* db
            .delete(managerMember)
            .where(and(eq(managerMember.agentId, manager.id), eq(managerMember.userId, invited)));
          yield* leaveWorkspace(workspace, creator);

          for (const userId of [invited, creator]) {
            expect(Option.isNone(yield* readVisibleAgent(userId, manager.id))).toBe(true);
            expect(Option.isNone(yield* readTask(yield* memberDb(userId), task.id))).toBe(true);
            expect(Option.isNone(yield* readVisibleAgent(userId, coder))).toBe(true);
          }
        }),
      );

      it.effect("a teammate cannot point a task of theirs at the Manager", () =>
        Effect.gen(function* () {
          const { workspace, manager, others } = yield* openTeam;

          for (const userId of others) {
            const theirs = yield* createTask(userId, { organizationId: workspace, name: "Theirs" });

            const refused = yield* Effect.flip(
              updateTask(userId, theirs.id, { managerAgentId: manager.id }),
            );

            expect(refused._tag).toBe("TaskManagerRefused");
          }
        }),
      );

      it.effect("a private task whose Manager is deleted opens to its workspace alone", () =>
        Effect.gen(function* () {
          const { manager, task, coder, creator, members, others } = yield* openPrivateWork;
          const stranger = yield* openAccount;
          yield* openWorkspace(stranger);
          expect(yield* countManagerTasks(manager.id)).toBe(1);
          expect(
            Option.isSome(yield* deleteAgent(yield* memberDb(creator), manager.id, removed)),
          ).toBe(true);

          for (const userId of [...members, ...others]) {
            expect(Option.isSome(yield* readTask(yield* memberDb(userId), task.id))).toBe(true);
            expect(Option.isSome(yield* readVisibleAgent(userId, coder))).toBe(true);
          }

          expect(Option.isNone(yield* readTask(yield* memberDb(stranger), task.id))).toBe(true);
          expect(Option.isNone(yield* readVisibleAgent(stranger, coder))).toBe(true);

          const left = Option.getOrThrow(yield* readChosenIdHolder(coder));
          expect([left.isPrivate, left.privateManagerId]).toEqual([false, null]);
        }),
      );
    });

    describe("its tasks, which never cross to the public side", () => {
      const openBothSides = Effect.gen(function* () {
        const work = yield* openPrivateWork;
        const { workspace, creator } = work;
        const shared = yield* openManagerAgent(creator, workspace);
        const elsewhere = yield* openPrivateManager(creator, workspace);
        const open = yield* createTask(creator, { organizationId: workspace, name: "Open" });

        return { ...work, shared, elsewhere, open };
      });

      it.effect("a private task takes no Manager change or move that leaves its Manager", () =>
        Effect.gen(function* () {
          const { creator, invited, manager, shared, elsewhere, task, open } = yield* openBothSides;
          const other = yield* openWorkspace(creator);

          for (const changes of [
            { managerAgentId: null },
            { managerAgentId: shared.id },
            { managerAgentId: elsewhere.id },
            { organizationId: other },
          ]) {
            const refused = yield* Effect.flip(updateTask(creator, task.id, changes));
            expect(refused._tag).toBe("TaskManagerRefused");
          }

          const taken = yield* Effect.flip(
            updateTask(creator, open.id, { managerAgentId: manager.id }),
          );

          expect(taken._tag).toBe("TaskManagerRefused");
          expect(Option.isSome(yield* readTask(yield* memberDb(invited), task.id))).toBe(true);
          expect(Option.isSome(yield* updateTask(creator, task.id, { name: "Renamed" }))).toBe(
            true,
          );
        }),
      );

      it.effect("a private task is assigned to the Manager's members alone", () =>
        Effect.gen(function* () {
          const { workspace, creator, invited, others, manager, task } = yield* openPrivateWork;

          for (const assigneeId of others) {
            const changed = yield* Effect.flip(updateTask(creator, task.id, { assigneeId }));
            expect(changed._tag).toBe("TaskAssigneeNotMember");

            const made = yield* Effect.flip(
              createTask(creator, {
                organizationId: workspace,
                name: "Theirs",
                managerAgentId: manager.id,
                assigneeId,
              }),
            );

            expect(made._tag).toBe("TaskAssigneeNotMember");
          }

          expect(Option.isSome(yield* updateTask(creator, task.id, { assigneeId: invited }))).toBe(
            true,
          );
        }),
      );

      it.effect("no parent and no block joins a private task to a public one", () =>
        Effect.gen(function* () {
          const { workspace, creator, manager, shared, task, open } = yield* openBothSides;

          for (const [child, parent] of [
            [task.id, open.id],
            [open.id, task.id],
          ] as const) {
            const parented = yield* Effect.flip(
              setTaskParent(yield* memberDb(creator), child, parent),
            );

            expect(parented._tag).toBe("TaskParentUnreached");

            const blocked = yield* Effect.flip(
              addTaskBlock(yield* memberDb(creator), {
                blockedTaskId: child,
                blockerTaskId: parent,
              }),
            );

            expect(blocked._tag).toBe("TaskBlockAcrossWorkspaces");
          }

          for (const placed of [
            { parentTaskId: task.id },
            { parentTaskId: task.id, managerAgentId: shared.id },
            { parentTaskId: open.id, managerAgentId: manager.id },
          ]) {
            const made = yield* Effect.flip(
              createTask(creator, { organizationId: workspace, name: "Child", ...placed }),
            );

            expect(made._tag).toBe("TaskManagerRefused");
          }
        }),
      );
    });

    describe("its members", () => {
      const { OWNER, MEMBER } = MANAGER_MEMBER_ROLE;

      it.effect("are added by a member alone, and only from the workspace", () =>
        Effect.gen(function* () {
          const { manager, creator, invited, others, task } = yield* openPrivateWork;
          const [, , teammate] = others;
          const outsider = yield* openAccount;

          for (const userId of others) {
            expect(
              Option.isNone(yield* addManagerMember(yield* memberDb(userId), manager.id, userId)),
            ).toBe(true);
          }

          expect(
            Option.isNone(yield* addManagerMember(yield* memberDb(invited), manager.id, outsider)),
          ).toBe(true);
          expect(yield* memberIds(manager.id)).toHaveLength(2);

          expect(
            Option.isSome(
              yield* addManagerMember(yield* memberDb(invited), manager.id, teammate ?? ""),
            ),
          ).toBe(true);
          expect(yield* memberIds(manager.id)).toEqual(
            expect.arrayContaining([
              [creator, OWNER],
              [invited, MEMBER],
              [teammate, MEMBER],
            ]),
          );
          expect(Option.isSome(yield* readTask(yield* memberDb(teammate ?? ""), task.id))).toBe(
            true,
          );
        }),
      );

      it.effect("are removed by a member alone, and hold none of its work after", () =>
        Effect.gen(function* () {
          const { db, manager, creator, invited, others, task } = yield* openPrivateWork;
          yield* updateTask(creator, task.id, { assigneeId: invited });
          yield* db.insert(follower).values({
            targetKind: FOLLOWER_TARGET.AGENT,
            targetId: manager.id,
            userId: invited,
          });

          for (const userId of others) {
            expect(
              Option.isNone(
                yield* removeManagerMember(yield* memberDb(userId), manager.id, invited),
              ),
            ).toBe(true);
          }

          expect(yield* removeManagerMember(yield* memberDb(creator), manager.id, invited)).toEqual(
            Option.some({ managerId: manager.id, heirId: null }),
          );
          expect(yield* memberIds(manager.id)).toEqual([[creator, OWNER]]);
          expect(Option.isNone(yield* readTask(yield* memberDb(invited), task.id))).toBe(true);
          expect(
            yield* db
              .select({ assignee: taskTable.assigneeId })
              .from(taskTable)
              .where(eq(taskTable.id, task.id)),
          ).toEqual([{ assignee: null }]);
          expect(yield* db.select().from(follower).where(eq(follower.userId, invited))).toEqual([]);
        }),
      );

      it.effect(
        "an owner who leaves the workspace hands it to the longest-standing member, and gets nothing back on rejoining",
        () =>
          Effect.gen(function* () {
            const db = yield* Database;
            const { workspace, manager, creator, invited, others } = yield* openTeam;
            const [, , teammate = ""] = others;
            yield* joinManager(manager.id, teammate);
            const { conversationId } = manager;
            const turnId = yield* openRunningTurn({ userId: creator, conversationId }, []);
            const asked = yield* openInboxItem(creator, workspace, null, manager.id, true);

            for (const [userId, addedAt] of [
              [creator, "2026-10-01T00:00:00Z"],
              [teammate, "2026-10-02T00:00:00Z"],
              [invited, "2026-10-03T00:00:00Z"],
            ] as const) {
              yield* db
                .update(managerMember)
                .set({ addedAt: new Date(addedAt) })
                .where(
                  and(eq(managerMember.agentId, manager.id), eq(managerMember.userId, userId)),
                );
            }

            expect(
              yield* removeWorkspaceMember(
                yield* workspaceDb(creator, workspace, WORKSPACE_ROLE.MEMBER),
                creator,
              ),
            ).toEqual([{ managerId: manager.id, heirId: teammate }]);
            expect(yield* memberIds(manager.id)).toEqual([
              [teammate, OWNER],
              [invited, MEMBER],
            ]);

            const accounts = yield* Effect.all([
              db
                .select({ userId: agentTable.userId })
                .from(agentTable)
                .where(eq(agentTable.id, manager.id)),
              db
                .select({ userId: conversations.userId })
                .from(conversations)
                .where(eq(conversations.id, conversationId)),
              db.select({ userId: turns.userId }).from(turns).where(eq(turns.id, turnId)),
              db
                .select({ userId: inboxItem.userId })
                .from(inboxItem)
                .where(eq(inboxItem.id, asked)),
            ]);

            expect(accounts.flat().map(({ userId }) => userId)).toEqual([
              teammate,
              teammate,
              teammate,
              teammate,
            ]);

            yield* joinWorkspace(workspace, creator);
            expect(Option.isNone(yield* readVisibleAgent(creator, manager.id))).toBe(true);

            expect(yield* managersOwnedBy(workspace, teammate)).toEqual([{ id: manager.id }]);
          }),
      );
    });

    describe("its secrets and allowed servers", () => {
      it.effect("are listed, saved, and deleted by its members alone", () =>
        Effect.gen(function* () {
          const { manager, creator, invited, others } = yield* openTeam;
          expect(yield* savedBy(invited, manager.id)).toBe(true);

          for (const userId of others) {
            expect(yield* listAgentVariables(yield* memberDb(userId), manager.id)).toEqual([]);
            expect(yield* savedBy(userId, manager.id, "PLANTED")).toBe(false);
            expect(
              yield* removeAgentVariable(yield* memberDb(userId), manager.id, "BANK_TOKEN"),
            ).toBe(false);
          }

          expect(
            (yield* listAgentVariables(yield* memberDb(creator), manager.id)).map(
              ({ name }) => name,
            ),
          ).toEqual(["BANK_TOKEN"]);
          expect(
            yield* removeAgentVariable(yield* memberDb(creator), manager.id, "BANK_TOKEN"),
          ).toBe(true);
          expect(yield* storedNames(manager.id)).toEqual([]);
        }),
      );

      it.effect("a public Manager's are its workspace's, and a Chief of Staff keeps none", () =>
        Effect.gen(function* () {
          const owner = yield* openAccount;
          const teammate = yield* openAccount;
          const stranger = yield* openAccount;
          const workspace = yield* openWorkspace(owner);
          yield* joinWorkspace(workspace, teammate);
          const shared = yield* openManagerAgent(owner, workspace);
          const chief = yield* openChiefOfStaff(owner, workspace);

          expect(yield* savedBy(teammate, shared.id)).toBe(true);
          expect(yield* listAgentVariables(yield* memberDb(owner), shared.id)).toHaveLength(1);
          expect(yield* listAgentVariables(yield* memberDb(stranger), shared.id)).toEqual([]);
          expect(yield* savedBy(stranger, shared.id, "PLANTED")).toBe(false);
          expect(yield* savedBy(owner, chief.id)).toBe(false);
        }),
      );

      it.effect(
        "no workspace query reads, opens, or changes a variable a Manager holds, and it goes with the Manager alone",
        () =>
          Effect.gen(function* () {
            const { workspace, manager, creator, others } = yield* openTeam;
            const [workspaceOwner = ""] = others;
            const db = yield* Database;
            const owned = yield* workspaceDb(workspaceOwner, workspace, WORKSPACE_ROLE.OWNER);

            const ring = Result.getOrThrow(
              parseKeyRing(Redacted.make(`1:${randomBytes(32).toString("base64")}`)),
            );

            const sealed = (name: string, value: string) =>
              sealWorkspaceVariable(
                ring,
                { organizationId: workspace, name },
                Redacted.make(value),
              );

            const saved = (value: string) =>
              setWorkspaceVariables(
                owned,
                [{ name: "REGION", sealed: sealed("REGION", value) }],
                false,
                new Date(0),
              );

            const other = yield* openPrivateManager(creator, workspace);

            const heldBy = (agentId: string, name: string) => ({
              organizationId: workspace,
              agentId,
              name,
              ...sealed(name, "private"),
              secret: false,
            });

            const held = yield* db
              .insert(workspaceEnvironmentVariable)
              .values([
                heldBy(manager.id, "BANK"),
                heldBy(manager.id, "REGION"),
                heldBy(other.id, "REGION"),
              ])
              .returning();

            const heldNow = db
              .select()
              .from(workspaceEnvironmentVariable)
              .where(inArray(workspaceEnvironmentVariable.agentId, [manager.id, other.id]));

            const twice = yield* Effect.exit(
              db.insert(workspaceEnvironmentVariable).values(heldBy(manager.id, "REGION")),
            );

            expect(Exit.isFailure(twice)).toBe(true);

            yield* saved("us-east-1");
            yield* saved("eu-west-1");

            const names = (rows: readonly { readonly name: string }[]) =>
              rows.map(({ name }) => name);

            expect(names(yield* listWorkspaceVariables(workspace))).toEqual(["REGION"]);
            expect(yield* openWorkspaceEnvironmentNamingSecrets(ring, workspace)).toEqual({
              environment: { REGION: "eu-west-1" },
              secrets: [],
            });

            for (const userId of [creator, ...others]) {
              const member = yield* memberDb(userId);

              expect(yield* openWorkspaceConfigsFor(ring, member, workspace)).toEqual([
                { name: "REGION", value: "eu-west-1" },
              ]);
            }

            const rewrapped = (yield* listEveryWorkspaceVariable()).filter(
              ({ organizationId }) => organizationId === workspace,
            );

            expect(names(rewrapped)).toEqual(["REGION"]);
            expect(
              yield* rewrapWorkspaceVariableRow(
                {
                  organizationId: workspace,
                  name: "REGION",
                  keyVersion: 1,
                  sealedDataKey: held[1]?.sealedDataKey ?? "",
                },
                { keyVersion: 2, sealedDataKey: "moved" },
              ),
            ).toBe(false);
            expect(yield* removeWorkspaceVariable(owned, "BANK")).toBe(false);
            expect(yield* removeWorkspaceVariable(owned, "REGION")).toBe(true);
            expect(yield* listWorkspaceVariables(workspace)).toEqual([]);

            const byId = (rows: readonly (typeof held)[number][]) =>
              rows.toSorted((one, two) => one.id.localeCompare(two.id));

            expect(byId(yield* heldNow)).toEqual(byId(held));

            yield* saved("us-east-1");
            yield* deleteAgent(yield* memberDb(creator), manager.id, removed);
            expect((yield* heldNow).map(({ agentId }) => agentId)).toEqual([other.id]);
            expect(names(yield* listWorkspaceVariables(workspace))).toEqual(["REGION"]);
          }),
      );

      it.effect("secrets outlive a member who leaves, and go with the last one", () =>
        Effect.gen(function* () {
          const { manager, creator, invited, workspace } = yield* openTeam;
          yield* savedBy(creator, manager.id);

          yield* removeWorkspaceMember(
            yield* workspaceDb(creator, workspace, WORKSPACE_ROLE.MEMBER),
            creator,
          );
          expect(yield* storedNames(manager.id)).toEqual(["BANK_TOKEN"]);

          yield* removeManagerMember(yield* memberDb(invited), manager.id, invited);
          expect(yield* storedNames(manager.id)).toEqual([]);
        }),
      );

      it.effect("secrets go when the last member's account is deleted", () =>
        Effect.gen(function* () {
          const { manager, creator, invited } = yield* openTeam;
          const db = yield* Database;
          yield* savedBy(creator, manager.id);
          yield* removeManagerMember(yield* memberDb(creator), manager.id, creator);

          yield* db.delete(user).where(eq(user.id, invited));
          expect(yield* storedNames(manager.id)).toEqual([]);
        }),
      );

      it.effect(
        "servers are allowed by its current owner alone, and the next one starts with none chosen",
        () =>
          Effect.gen(function* () {
            const { manager, creator, invited, others } = yield* openTeam;
            const allowed = readManagerServers(manager.id);

            expect(yield* allowed).toEqual(Option.none());

            for (const userId of [invited, ...others]) {
              expect(
                yield* allowManagerServers(yield* memberDb(userId), manager.id, ["linear"]),
              ).toBe(false);
            }

            expect(
              yield* allowManagerServers(yield* memberDb(creator), manager.id, ["linear"]),
            ).toBe(true);
            expect(yield* allowed).toEqual(Option.some(["linear"]));

            yield* removeManagerMember(yield* memberDb(creator), manager.id, creator);
            expect(yield* allowed).toEqual(Option.none());
            expect(
              yield* allowManagerServers(yield* memberDb(creator), manager.id, ["linear"]),
            ).toBe(false);
            expect(
              yield* allowManagerServers(yield* memberDb(invited), manager.id, ["linear"]),
            ).toBe(true);
          }),
      );
    });

    describe("a public Manager made private", () => {
      it.effect(
        "hides its tasks and automations from all but its owner and whoever made it private, and changes nothing else",
        () =>
          Effect.gen(function* () {
            const db = yield* Database;
            const owner = yield* openAccount;
            const starter = yield* openAccount;
            const teammate = yield* openAccount;
            const workspace = yield* openWorkspace(owner);
            yield* joinWorkspace(workspace, starter);
            yield* joinWorkspace(workspace, teammate);
            const manager = yield* openManagerAgent(starter, workspace);
            const other = yield* openManagerAgent(starter, workspace);

            const made = (
              name: string,
              placed: { readonly managerAgentId?: string; readonly parentTaskId?: string } = {},
            ) => createTask(starter, { organizationId: workspace, name, ...placed });

            const open = yield* made("Open");
            const under = yield* made("Under", { managerAgentId: manager.id });

            const within = yield* made("Within", {
              managerAgentId: manager.id,
              parentTaskId: under.id,
            });

            const crossing = yield* made("Crossing", {
              managerAgentId: manager.id,
              parentTaskId: open.id,
            });

            const childOutside = yield* made("Child outside", { parentTaskId: under.id });
            yield* addTaskBlock(yield* memberDb(starter), {
              blockedTaskId: open.id,
              blockerTaskId: under.id,
            });
            yield* addTaskBlock(yield* memberDb(starter), {
              blockedTaskId: within.id,
              blockerTaskId: under.id,
            });
            yield* updateTask(starter, under.id, { assigneeId: teammate });
            const coder = yield* openTaskAgent(teammate, workspace, under.id);

            const automated = (target: string) =>
              Effect.map(
                Effect.flatMap(memberDb(starter), (db) =>
                  createAutomation(db, sweep(workspace, target)),
                ),
                Option.getOrThrow,
              );

            const onManager = yield* automated(manager.id);
            const onCoder = yield* automated(coder);
            const onOther = yield* automated(other.id);

            yield* makeManagerPrivate(yield* memberDb(owner), manager.id);

            expect(yield* memberIds(manager.id)).toEqual(
              expect.arrayContaining([
                [starter, MANAGER_MEMBER_ROLE.OWNER],
                [owner, MANAGER_MEMBER_ROLE.MEMBER],
              ]),
            );

            const reads = (userId: string) =>
              Effect.gen(function* () {
                const tasks = yield* listTasks(yield* memberDb(userId), workspace);
                const automations = yield* listAutomations(yield* memberDb(userId));

                return {
                  manager: Option.isSome(yield* readVisibleAgent(userId, manager.id)),
                  coder: Option.isSome(yield* readVisibleAgent(userId, coder)),
                  tasks: tasks.map(({ id }) => id).toSorted(),
                  automations: automations.map(({ id }) => id).toSorted(),
                };
              });

            const everything = {
              manager: true,
              coder: true,
              tasks: [open.id, under.id, within.id, crossing.id, childOutside.id].toSorted(),
              automations: [onManager.id, onCoder.id, onOther.id].toSorted(),
            };

            expect(yield* reads(starter)).toEqual(everything);
            expect(yield* reads(owner)).toEqual(everything);
            expect(yield* reads(teammate)).toEqual({
              manager: false,
              coder: false,
              tasks: [open.id, childOutside.id].toSorted(),
              automations: [onOther.id],
            });

            const standing = yield* db
              .select({
                id: taskTable.id,
                parent: taskTable.parentTaskId,
                assignee: taskTable.assigneeId,
              })
              .from(taskTable)
              .where(eq(taskTable.organizationId, workspace));

            expect(new Map(standing.map(({ id, parent }) => [id, parent]))).toEqual(
              new Map([
                [open.id, null],
                [under.id, null],
                [within.id, under.id],
                [crossing.id, open.id],
                [childOutside.id, under.id],
              ]),
            );
            expect(standing.some(({ assignee }) => assignee === teammate)).toBe(true);

            const followers = Effect.map(
              listTaskFollowers(yield* memberDb(owner), under.id),
              (listed) => Option.getOrThrow(listed).map(({ userId }) => userId),
            );

            expect(yield* followers).not.toContain(teammate);

            const blocks = yield* db
              .select({ blocked: taskBlock.blockedTaskId })
              .from(taskBlock)
              .where(eq(taskBlock.blockerTaskId, under.id));

            expect(blocks.map(({ blocked }) => blocked).toSorted()).toEqual(
              [open.id, within.id].toSorted(),
            );

            yield* makeManagerPublic(yield* memberDb(owner), manager.id);
            expect(yield* reads(teammate)).toEqual(everything);
            expect(yield* followers).toContain(teammate);
          }),
      );

      it.effect("wakes the workspace's open automation lists", () =>
        Effect.gen(function* () {
          const owner = yield* openAccount;
          const workspace = yield* openWorkspace(owner);
          const manager = yield* openManagerAgent(owner, workspace);
          yield* createAutomation(yield* memberDb(owner), sweep(workspace, manager.id));
          const { payloads } = yield* (yield* SyncListener).listen;

          yield* makeManagerPrivate(yield* memberDb(owner), manager.id);

          const woken = yield* payloads.pipe(
            Stream.mapEffect((payload) => Schema.decodeEffect(SyncNotificationSchema)(payload)),
            Stream.filter(
              (heard) =>
                "t" in heard &&
                heard.t.some(
                  ([kind, id]) => kind === TOPIC.WORKSPACE_AUTOMATIONS && id === workspace,
                ),
            ),
            Stream.runHead,
          );

          expect(Option.isSome(woken)).toBe(true);
        }),
      );

      it.effect("is not a Chief of Staff, nor one whose starter left the workspace", () =>
        Effect.gen(function* () {
          const owner = yield* openAccount;
          const starter = yield* openAccount;
          const workspace = yield* openWorkspace(owner);
          yield* joinWorkspace(workspace, starter);
          const chief = yield* openChiefOfStaff(starter, workspace);
          const left = yield* openManagerAgent(starter, workspace);
          yield* leaveWorkspace(workspace, starter);

          for (const { id } of [chief, left]) {
            const refused = yield* Effect.flip(makeManagerPrivate(yield* memberDb(owner), id));
            expect(refused._tag).toBe("ManagerNotMadePrivate");
          }

          expect(Option.isSome(yield* readVisibleAgent(owner, left.id))).toBe(true);
        }),
      );
    });

    describe("a private Manager made public", () => {
      it.effect("opens to its workspace alone, and keeps its people, secrets, and servers", () =>
        Effect.gen(function* () {
          const { workspace, manager, creator, invited, others } = yield* openTeam;
          const [, , teammate = ""] = others;
          const stranger = yield* openAccount;

          const under = yield* createTask(creator, {
            organizationId: workspace,
            name: "Under",
            managerAgentId: manager.id,
          });

          const automated = Option.getOrThrow(
            yield* createAutomation(yield* memberDb(creator), sweep(workspace, manager.id)),
          );

          const coder = yield* openTaskAgent(creator, workspace, under.id);
          yield* savedBy(creator, manager.id);
          yield* allowManagerServers(yield* memberDb(creator), manager.id, ["linear"]);

          const refused = yield* Effect.flip(
            makeManagerPublic(yield* memberDb(teammate), manager.id),
          );

          const started = { id: coder, kind: AGENT_KIND.CODER, taskId: under.id };
          expect(yield* readServersOverAgent(creator, started)).toEqual(Option.some(["linear"]));
          expect(yield* readServersOverAgent(invited, started)).toEqual(Option.none());

          expect(refused._tag).toBe("ManagerNotMadePublic");
          yield* makeManagerPublic(yield* memberDb(invited), manager.id);

          const reads = (userId: string) =>
            Effect.gen(function* () {
              return {
                manager: Option.isSome(yield* readVisibleAgent(userId, manager.id)),
                coder: Option.isSome(yield* readVisibleAgent(userId, coder)),
                task: Option.isSome(yield* readTask(yield* memberDb(userId), under.id)),
                automation: Option.isSome(
                  yield* readAutomation(yield* memberDb(userId), automated.id),
                ),
              };
            });

          expect(yield* reads(teammate)).toEqual({
            manager: true,
            coder: true,
            task: true,
            automation: true,
          });
          expect(yield* reads(stranger)).toEqual({
            manager: false,
            coder: false,
            task: false,
            automation: false,
          });
          expect(
            (yield* listManagerPeople(manager.id)).map(({ userId, role }) => [userId, role]),
          ).toEqual([
            [creator, MANAGER_MEMBER_ROLE.OWNER],
            [invited, MANAGER_MEMBER_ROLE.MEMBER],
          ]);

          yield* removeManagerMember(yield* memberDb(teammate), manager.id, invited);
          expect(yield* storedNames(manager.id)).toEqual(["BANK_TOKEN"]);

          expect(
            yield* readServersOverAgent(creator, {
              id: manager.id,
              kind: AGENT_KIND.MANAGER,
              taskId: null,
            }),
          ).toEqual(Option.some(["linear"]));

          expect(yield* readServersOverAgent(creator, started)).toEqual(Option.some(["linear"]));
          expect(yield* readServersOverAgent(teammate, started)).toEqual(Option.none());
        }),
      );

      it.effect("holds no list where its owner chose none, public, private, or handed over", () =>
        Effect.gen(function* () {
          const { manager, creator, invited } = yield* openTeam;

          yield* makeManagerPublic(yield* memberDb(creator), manager.id);
          expect(yield* readManagerServers(manager.id)).toEqual(Option.none());

          yield* makeManagerPrivate(yield* memberDb(creator), manager.id);
          expect(yield* readManagerServers(manager.id)).toEqual(Option.none());

          expect(
            Option.isSome(yield* handOverManager(yield* memberDb(creator), manager.id, invited)),
          ).toBe(true);
          expect(yield* readManagerServers(manager.id)).toEqual(Option.none());
        }),
      );

      it.effect("keeps its new owner after a hand over, and lets no leaver back in", () =>
        Effect.gen(function* () {
          const { manager, creator, invited, workspace } = yield* openTeam;
          yield* allowManagerServers(yield* memberDb(creator), manager.id, ["linear"]);
          yield* makeManagerPublic(yield* memberDb(creator), manager.id);

          expect(
            Option.isNone(yield* handOverManager(yield* memberDb(invited), manager.id, invited)),
          ).toBe(true);
          expect(
            Option.isSome(yield* handOverManager(yield* memberDb(creator), manager.id, invited)),
          ).toBe(true);
          expect(yield* readManagerServers(manager.id)).toEqual(Option.some(["linear"]));

          yield* removeWorkspaceMember(
            yield* workspaceDb(creator, workspace, WORKSPACE_ROLE.MEMBER),
            creator,
          );
          yield* joinWorkspace(workspace, creator);
          yield* makeManagerPrivate(yield* memberDb(invited), manager.id);

          expect(yield* memberIds(manager.id)).toEqual([[invited, MANAGER_MEMBER_ROLE.OWNER]]);
          expect(Option.isNone(yield* readVisibleAgent(creator, manager.id))).toBe(true);
        }),
      );
    });

    describe("its Everyone entry", () => {
      const opensToEveryone = (managerId: string) =>
        Effect.map(
          Database.use((db) =>
            db.select().from(managerEveryone).where(eq(managerEveryone.agentId, managerId)),
          ),
          (rows) => rows.length === 1,
        );

      const opens = (userId: string, managerId: string) =>
        Effect.map(readVisibleAgent(userId, managerId), Option.isSome);

      it.effect(
        "opens the Manager to its workspace alone, and neither a stranger nor a member off the list changes it",
        () =>
          Effect.gen(function* () {
            const { workspace, creator, manager: closed, others } = yield* openTeam;
            const [, admin = "", teammate = ""] = others;
            const stranger = yield* openAccount;
            yield* openWorkspace(stranger);
            const shared = yield* openManagerAgent(creator, workspace);

            const work = yield* createTask(creator, {
              organizationId: workspace,
              name: "Shared work",
              managerAgentId: shared.id,
            });

            const reads = (userId: string) =>
              Effect.gen(function* () {
                return [
                  yield* opens(userId, shared.id),
                  Option.isSome(yield* readTask(yield* memberDb(userId), work.id)),
                ];
              });

            expect(shared.isPrivate).toBe(false);
            expect(yield* opensToEveryone(shared.id)).toBe(true);
            expect(yield* reads(teammate)).toEqual([true, true]);
            expect(yield* reads(stranger)).toEqual([false, false]);
            expect(
              Option.isNone(
                yield* addManagerMember(yield* memberDb(stranger), shared.id, stranger),
              ),
            ).toBe(true);

            for (const userId of [stranger, teammate]) {
              const refused = yield* Effect.flip(
                makeManagerPublic(yield* memberDb(userId), closed.id),
              );

              expect(refused._tag).toBe("ManagerNotMadePublic");
            }

            expect(yield* opensToEveryone(closed.id)).toBe(false);

            yield* makeManagerPrivate(yield* memberDb(admin), shared.id);
            expect(yield* opensToEveryone(shared.id)).toBe(false);
            expect(yield* reads(teammate)).toEqual([false, false]);
            expect(yield* reads(admin)).toEqual([true, true]);

            yield* makeManagerPublic(yield* memberDb(admin), shared.id);
            expect(yield* opensToEveryone(shared.id)).toBe(true);
            expect(yield* reads(teammate)).toEqual([true, true]);
          }),
      );
    });

    describe("a Chief of Staff", () => {
      it.effect("is made private with the member it serves as its owner", () =>
        Effect.gen(function* () {
          const db = yield* Database;
          const owner = yield* openAccount;
          const workspace = yield* openWorkspace(owner);
          const chief = yield* openChiefOfStaff(owner, workspace);
          const shared = yield* openManagerAgent(owner, workspace);

          const standing = (agentId: string) =>
            db
              .select({
                everyone: managerEveryone.agentId,
                userId: managerMember.userId,
                role: managerMember.role,
              })
              .from(agentTable)
              .leftJoin(managerMember, eq(managerMember.agentId, agentTable.id))
              .leftJoin(managerEveryone, eq(managerEveryone.agentId, agentTable.id))
              .where(eq(agentTable.id, agentId));

          expect(yield* standing(chief.id)).toEqual([
            { everyone: null, userId: owner, role: MANAGER_MEMBER_ROLE.OWNER },
          ]);
          expect(yield* standing(shared.id)).toEqual([
            { everyone: shared.id, userId: null, role: null },
          ]);
        }),
      );
    });

    describe("what the Manager and its tasks hold", () => {
      it.effect("Inbox threads and message search answer the Manager's members alone", () =>
        Effect.gen(function* () {
          const { db, workspace, manager, task, coder, creator, members, others } =
            yield* openPrivateWork;

          const asked = yield* openInboxItem(creator, workspace, null, manager.id, true);
          const worked = yield* openInboxItem(creator, workspace, task.id, coder, true);

          yield* db
            .update(inboxMessage)
            .set({ text: `Sign the ${SECRET_WORD} term sheet?` })
            .where(inArray(inboxMessage.itemId, [asked, worked]));

          const reads = (userId: string) =>
            Effect.gen(function* () {
              const items = yield* db
                .select({ id: inboxItem.id })
                .from(inboxItem)
                .where(itemVisibleTo(userId));

              return [
                items.map((item) => item.id).toSorted(),
                (yield* searched(userId, workspace)) > 0,
              ];
            });

          for (const userId of members) {
            expect(yield* reads(userId)).toEqual([[asked, worked].toSorted(), true]);
          }

          for (const userId of others) {
            expect(yield* reads(userId)).toEqual([[], false]);
          }
        }),
      );

      it.effect(
        "pages on the Manager and on its tasks read as not there to anyone else, and the Manager's go when it does",
        () =>
          Effect.gen(function* () {
            const { db, manager, task, coder, creator, members, others } = yield* openPrivateWork;
            const words = { title: "Cap table", html: "<h1>One</h1>" };
            const atManager = agentPageOwner(manager.id);
            const atTask = taskPageOwner(task.id);

            const onManager = Option.getOrThrow(
              yield* writePage(creator, atManager, words, {
                kind: PAGE_SHOWER.AGENT,
                agentId: manager.id,
              }),
            );

            const onTask = Option.getOrThrow(
              yield* writePage(creator, atTask, words, { kind: PAGE_SHOWER.AGENT, agentId: coder }),
            );

            const reads = (userId: string) =>
              Effect.gen(function* () {
                return [
                  Option.isSome(
                    yield* readPageById(yield* memberDb(userId), onManager.id, undefined),
                  ),
                  Option.isSome(yield* readPageById(yield* memberDb(userId), onTask.id, undefined)),
                ];
              });

            for (const userId of members) expect(yield* reads(userId)).toEqual([true, true]);

            for (const userId of others) {
              expect(yield* reads(userId)).toEqual([false, false]);
            }

            yield* deleteAgent(yield* memberDb(creator), manager.id, removed);

            for (const userId of [...members, ...others]) {
              expect(yield* reads(userId)).toEqual([false, true]);
            }

            const kept = yield* db
              .select({ pageId: taskPageVersion.pageId })
              .from(taskPageVersion)
              .where(eq(taskPageVersion.pageId, onManager.id));

            expect(kept).toEqual([]);
          }),
      );

      it.effect(
        "an automation that lands on the Manager is read, changed, taken over, and deleted by no one else, and its failures are told to no one else",
        () =>
          Effect.gen(function* () {
            const { db, workspace, manager, creator, invited, others } = yield* openPrivateWork;

            const made = Option.getOrThrow(
              yield* createAutomation(yield* memberDb(creator), sweep(workspace, manager.id)),
            );

            yield* db.insert(automationRun).values({
              automationId: made.id,
              userId: creator,
              dedupeKey: randomUUID(),
              firing: { kind: AUTOMATION_FIRING.SCHEDULE, dueAt: 1_000 },
              status: AUTOMATION_RUN_STATUS.FAILED,
              reason: AUTOMATION_RUN_REASON.CREATOR_LEFT,
              firedAt: new Date("2026-10-15T01:00:00Z"),
              settledAt: new Date("2026-10-15T01:00:00Z"),
            });

            const told = (userId: string) =>
              db
                .select({ id: automationRun.id })
                .from(automationRun)
                .innerJoin(automation, eq(automation.id, automationRun.automationId))
                .where(failedRunToldTo(userId));

            expect((yield* listAutomations(yield* memberDb(invited))).map(({ id }) => id)).toEqual([
              made.id,
            ]);
            expect((yield* told(creator)).length).toBe(1);
            yield* leaveWorkspace(workspace, creator);

            for (const userId of others) {
              expect(yield* listAutomations(yield* memberDb(userId))).toEqual([]);
              expect(Option.isNone(yield* readAutomation(yield* memberDb(userId), made.id))).toBe(
                true,
              );
              expect(
                Option.isNone(
                  yield* updateAutomationCommitted(yield* memberDb(userId), made.id, {
                    name: "Theirs",
                  }),
                ),
              ).toBe(true);
              expect(
                Option.isNone(yield* takeOverAutomationCommitted(yield* memberDb(userId), made.id)),
              ).toBe(true);
              expect(
                Option.isNone(yield* deleteAutomationCommitted(yield* memberDb(userId), made.id)),
              ).toBe(true);
              expect(yield* told(userId)).toEqual([]);
            }

            expect(Option.isSome(yield* readAutomation(yield* memberDb(invited), made.id))).toBe(
              true,
            );
          }),
      );

      it.effect(
        "an automation of the Manager's that starts new agents, or lands on a coding agent since deleted, stays its members' alone",
        () =>
          Effect.gen(function* () {
            const { db, workspace, manager, creator, invited, others, coder } =
              yield* openPrivateWork;

            const shared = yield* openManagerAgent(creator, workspace);

            const starting = Option.getOrThrow(
              yield* createAutomation(yield* memberDb(creator), {
                ...sweep(workspace, manager.id),
                target: { kind: AUTOMATION_TARGET.NEW_AGENT },
                privateManagerId: manager.id,
              }),
            );

            const onCoder = Option.getOrThrow(
              yield* createAutomation(yield* memberDb(creator), sweep(workspace, coder)),
            );

            yield* db.delete(agentTable).where(eq(agentTable.id, coder));

            for (const { id } of [starting, onCoder]) {
              expect(Option.isSome(yield* readAutomation(yield* memberDb(invited), id))).toBe(true);

              for (const userId of others) {
                expect(Option.isNone(yield* readAutomation(yield* memberDb(userId), id))).toBe(
                  true,
                );
              }

              expect(
                Option.isNone(
                  yield* updateAutomationCommitted(yield* memberDb(creator), id, {
                    target: { kind: AUTOMATION_TARGET.SAME_AGENT, agentId: shared.id },
                  }),
                ),
              ).toBe(true);
            }
          }),
      );

      it.effect(
        "the Manager's automations stay its members' once its owner's account is deleted, and go with it",
        () =>
          Effect.gen(function* () {
            const { db, workspace, manager, creator, invited, others } = yield* openPrivateWork;
            const shared = yield* openManagerAgent(creator, workspace);

            const kept = Option.getOrThrow(
              yield* createAutomation(yield* memberDb(invited), sweep(workspace, shared.id)),
            );

            const own = Option.getOrThrow(
              yield* createAutomation(yield* memberDb(invited), sweep(workspace, manager.id)),
            );

            yield* db.delete(user).where(eq(user.id, creator));

            expect(
              new Set((yield* listAutomations(yield* memberDb(invited))).map(({ id }) => id)),
            ).toEqual(new Set([kept.id, own.id]));

            for (const userId of others) {
              expect((yield* listAutomations(yield* memberDb(userId))).map(({ id }) => id)).toEqual(
                [kept.id],
              );
            }

            yield* db.delete(agentTable).where(eq(agentTable.id, manager.id));

            for (const userId of [invited, ...others]) {
              expect((yield* listAutomations(yield* memberDb(userId))).map(({ id }) => id)).toEqual(
                [kept.id],
              );
            }
          }),
      );
    });

    describe("the Shortlist", () => {
      const shortlisted = (userId: string, workspaceId: string, changes: ShortlistItemChanges) =>
        Effect.gen(function* () {
          const item = { title: "Raise", ...changes, workspaceId };
          const made = yield* createShortlistItem(yield* memberDb(userId), item);

          return Option.getOrThrow(made).id;
        });

      const listed = (userId: string, workspaceId: string, managerId?: string) =>
        Effect.gen(function* () {
          const items = yield* listShortlist(yield* memberDb(userId), workspaceId, managerId);

          return items.map(({ id }) => id);
        });

      it.effect(
        "an item only on the Manager is read, edited, and removed by its members alone",
        () =>
          Effect.gen(function* () {
            const { workspace, manager, creator, invited, members, others } = yield* openTeam;
            const id = yield* shortlisted(creator, workspace, { managerIds: [manager.id] });

            for (const userId of members) {
              expect(yield* listed(userId, workspace)).toEqual([id]);
              expect(yield* listed(userId, workspace, manager.id)).toEqual([id]);
            }

            for (const userId of others) {
              const db = yield* memberDb(userId);
              expect(yield* listed(userId, workspace)).toEqual([]);
              expect(yield* listed(userId, workspace, manager.id)).toEqual([]);
              expect(Option.isNone(yield* readShortlistItem(db, id))).toBe(true);
              expect(Option.isNone(yield* updateShortlistItem(db, id, { title: "Taken" }))).toBe(
                true,
              );
              expect(yield* removeShortlistItem(db, id)).toBeUndefined();
            }

            const own = yield* memberDb(invited);
            expect(Option.getOrThrow(yield* readShortlistItem(own, id)).title).toBe("Raise");
            expect(yield* removeShortlistItem(own, id)).toBeDefined();
            expect(yield* listed(creator, workspace)).toEqual([]);
          }),
      );

      it.effect(
        "a shared item shows others neither the Manager nor its work, and their edits keep both",
        () =>
          Effect.gen(function* () {
            const { workspace, manager, task, coder, creator, others } = yield* openPrivateWork;
            const shared = yield* openManagerAgent(creator, workspace);
            const open = yield* createTask(creator, { organizationId: workspace, name: "Open" });
            const db = yield* Database;
            const itemId = yield* openInboxItem(creator, workspace, task.id, coder, true);

            const [message] = yield* db
              .select({ id: inboxMessage.id })
              .from(inboxMessage)
              .where(eq(inboxMessage.itemId, itemId));

            const hidden = [
              { kind: SHORTLIST_SUBJECT.TASK, taskId: task.id },
              { kind: SHORTLIST_SUBJECT.AGENT, agentId: coder },
              { kind: SHORTLIST_SUBJECT.THREAD, messageId: message?.id ?? "" },
            ];

            const shown = { kind: SHORTLIST_SUBJECT.TASK, taskId: open.id };

            const id = yield* shortlisted(creator, workspace, {
              managerIds: [manager.id, shared.id],
              links: [...hidden, shown],
            });

            const read = (userId: string) =>
              Effect.gen(function* () {
                const item = yield* readShortlistItem(yield* memberDb(userId), id);
                const { managerIds, links } = Option.getOrThrow(item);

                return { managerIds, subjects: links.map(({ subject }) => subject) };
              });

            for (const userId of others) {
              expect(yield* read(userId)).toEqual({ managerIds: [shared.id], subjects: [shown] });
              expect(yield* listed(userId, workspace, shared.id)).toEqual([id]);
              expect(yield* listed(userId, workspace, manager.id)).toEqual([]);

              yield* updateShortlistItem(yield* memberDb(userId), id, {
                managerIds: [shared.id],
                links: [],
              });
              const kept = yield* read(creator);
              expect(new Set(kept.managerIds)).toEqual(new Set([manager.id, shared.id]));
              expect(kept.subjects).toEqual(hidden);

              yield* updateShortlistItem(yield* memberDb(userId), id, { links: [shown] });
            }
          }),
      );

      it.effect("others can neither tag the Manager nor link its work", () =>
        Effect.gen(function* () {
          const { workspace, manager, task, coder, others } = yield* openPrivateWork;

          for (const userId of others) {
            const own = yield* shortlisted(userId, workspace, {});

            for (const changes of [
              { managerIds: [manager.id] },
              { links: [{ kind: SHORTLIST_SUBJECT.TASK, taskId: task.id }] },
              { links: [{ kind: SHORTLIST_SUBJECT.AGENT, agentId: coder }] },
            ]) {
              const db = yield* memberDb(userId);

              const refused = yield* Effect.flip(
                updateShortlistItem(db, own, { ...changes, title: "Taken" }),
              );

              expect(refused._tag).toBe("ShortlistSubjectUnreached");
              expect(Option.getOrThrow(yield* readShortlistItem(db, own)).title).toBe("Raise");
              yield* Effect.flip(
                createShortlistItem(db, { workspaceId: workspace, title: "New", ...changes }),
              );
            }

            expect(yield* removeShortlistItem(yield* memberDb(userId), own)).toBeDefined();
            expect(yield* listed(userId, workspace)).toEqual([]);
          }
        }),
      );

      it.effect("an item only on a leaving member's own Managers goes with their account", () =>
        Effect.gen(function* () {
          const { workspace, creator, invited } = yield* openTeam;
          const chief = yield* openChiefOfStaff(creator, workspace);
          const shared = yield* openManagerAgent(creator, workspace);
          yield* shortlisted(creator, workspace, { managerIds: [chief.id] });

          const both = yield* shortlisted(creator, workspace, {
            managerIds: [chief.id, shared.id],
          });

          const untagged = yield* shortlisted(creator, workspace, {});
          expect(new Set(yield* listed(invited, workspace))).toEqual(new Set([both, untagged]));
          yield* deletePersonalAgents(yield* memberDb(creator));
          expect(new Set(yield* listed(invited, workspace))).toEqual(new Set([both, untagged]));
        }),
      );
    });
  },
);
