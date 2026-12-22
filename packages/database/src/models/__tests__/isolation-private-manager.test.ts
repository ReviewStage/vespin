import { randomUUID } from "node:crypto";
import { describe, expect, it } from "@effect/vitest";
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
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { member, user } from "../../schemas/auth.js";
import { automation, automationRun } from "../../schemas/automation.js";
import { inboxItem } from "../../schemas/inbox.js";
import { inboxMessage } from "../../schemas/inbox-message.js";
import { managerMember } from "../../schemas/manager-member.js";
import { taskPageVersion } from "../../schemas/task-page.js";
import { MANAGER_MEMBER_ROLE, VISIBILITY } from "../../storage-vocabulary.js";
import {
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
  openTaskAgent,
  openWorkspace,
} from "../../testing/index.js";
import {
  deleteAgent,
  listWorkspaceAgents,
  readMessageableAgent,
  readVisibleAgent,
} from "../agent-store.js";
import {
  createAutomation,
  deleteAutomation,
  failedRunToldTo,
  listAutomations,
  readAutomation,
  takeOverAutomationCommitted,
  updateAutomation,
} from "../automation-store.js";
import { searchMessages } from "../message-search.js";
import { addTaskBlock } from "../task-block-store.js";
import { listPages, readPageById, writePage } from "../task-pages.js";
import { createTask, listTasks, readTask, setTaskParent, updateTask } from "../task-store.js";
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
  targetKind: AUTOMATION_TARGET.SAME_AGENT,
  targetAgentId,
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
              const listed = yield* listTasks(userId, workspace);

              return [
                Option.isSome(yield* readTask(userId, task.id)),
                listed.some((each) => each.id === task.id),
                Option.isSome(yield* readVisibleAgent(userId, coder)),
                Option.isSome(yield* readMessageableAgent(userId, coder)),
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

      it.effect("a member taken off the Manager, or out of the workspace, reads none of it", () =>
        Effect.gen(function* () {
          const { db, workspace, manager, task, coder, creator, invited } = yield* openPrivateWork;
          yield* db
            .delete(managerMember)
            .where(and(eq(managerMember.agentId, manager.id), eq(managerMember.userId, invited)));
          yield* leaveWorkspace(workspace, creator);

          for (const userId of [invited, creator]) {
            expect(Option.isNone(yield* readVisibleAgent(userId, manager.id))).toBe(true);
            expect(Option.isNone(yield* readTask(userId, task.id))).toBe(true);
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

      it.effect(
        "a private task whose Manager is deleted is read by no one, never by everyone",
        () =>
          Effect.gen(function* () {
            const { manager, task, coder, creator, members, others } = yield* openPrivateWork;
            expect(Option.isSome(yield* deleteAgent(creator, manager.id, removed))).toBe(true);

            for (const userId of [...members, ...others]) {
              expect(Option.isNone(yield* readTask(userId, task.id))).toBe(true);
              expect(Option.isNone(yield* readVisibleAgent(userId, coder))).toBe(true);
            }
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
          expect(Option.isSome(yield* readTask(invited, task.id))).toBe(true);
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
            const parented = yield* Effect.flip(setTaskParent(creator, child, parent));
            expect(parented._tag).toBe("TaskParentUnreached");

            const blocked = yield* Effect.flip(
              addTaskBlock(creator, { blockedTaskId: child, blockerTaskId: parent }),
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
                visibility: agentTable.visibility,
                userId: managerMember.userId,
                role: managerMember.role,
              })
              .from(agentTable)
              .leftJoin(managerMember, eq(managerMember.agentId, agentTable.id))
              .where(eq(agentTable.id, agentId));

          expect(yield* standing(chief.id)).toEqual([
            { visibility: VISIBILITY.PRIVATE, userId: owner, role: MANAGER_MEMBER_ROLE.OWNER },
          ]);
          expect(yield* standing(shared.id)).toEqual([
            { visibility: VISIBILITY.PUBLIC, userId: null, role: null },
          ]);
        }),
      );

      it.effect(
        "written by a release from before visibility stays its member's alone, though public and memberless",
        () =>
          Effect.gen(function* () {
            const db = yield* Database;
            const owner = yield* openAccount;
            const teammate = yield* openAccount;
            const workspace = yield* openWorkspace(owner);
            yield* joinWorkspace(workspace, teammate);
            const chief = yield* openChiefOfStaff(owner, workspace);
            yield* db.delete(managerMember).where(eq(managerMember.agentId, chief.id));
            yield* db
              .update(agentTable)
              .set({ visibility: VISIBILITY.PUBLIC })
              .where(eq(agentTable.id, chief.id));

            expect(Option.isSome(yield* readVisibleAgent(owner, chief.id))).toBe(true);
            expect(Option.isNone(yield* readVisibleAgent(teammate, chief.id))).toBe(true);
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
                  Option.isSome(yield* readPageById(userId, onManager.id, undefined)),
                  Option.isSome(yield* readPageById(userId, onTask.id, undefined)),
                  (yield* listPages(userId, atManager)).length,
                  (yield* listPages(userId, atTask)).length,
                ];
              });

            for (const userId of members) expect(yield* reads(userId)).toEqual([true, true, 1, 1]);

            for (const userId of others) {
              expect(yield* reads(userId)).toEqual([false, false, 0, 0]);
            }

            yield* deleteAgent(creator, manager.id, removed);

            for (const userId of [...members, ...others]) {
              expect(yield* reads(userId)).toEqual([false, false, 0, 0]);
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
              yield* createAutomation(creator, sweep(workspace, manager.id)),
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

            expect((yield* listAutomations(invited)).map(({ id }) => id)).toEqual([made.id]);
            expect((yield* told(creator)).length).toBe(1);
            yield* leaveWorkspace(workspace, creator);

            for (const userId of others) {
              expect(yield* listAutomations(userId)).toEqual([]);
              expect(Option.isNone(yield* readAutomation(userId, made.id))).toBe(true);
              expect(
                Option.isNone(yield* updateAutomation(userId, made.id, { name: "Theirs" })),
              ).toBe(true);
              expect(Option.isNone(yield* takeOverAutomationCommitted(userId, made.id))).toBe(true);
              expect(yield* deleteAutomation(userId, made.id)).toBe(false);
              expect(yield* told(userId)).toEqual([]);
            }

            expect(Option.isSome(yield* readAutomation(invited, made.id))).toBe(true);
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
              yield* createAutomation(creator, {
                ...sweep(workspace, manager.id),
                targetKind: AUTOMATION_TARGET.NEW_AGENT,
                targetAgentId: null,
                privateManagerId: manager.id,
              }),
            );

            const onCoder = Option.getOrThrow(
              yield* createAutomation(creator, sweep(workspace, coder)),
            );

            yield* db.delete(agentTable).where(eq(agentTable.id, coder));

            for (const { id } of [starting, onCoder]) {
              expect(Option.isSome(yield* readAutomation(invited, id))).toBe(true);

              for (const userId of others) {
                expect(Option.isNone(yield* readAutomation(userId, id))).toBe(true);
              }

              expect(
                Option.isNone(yield* updateAutomation(creator, id, { targetAgentId: shared.id })),
              ).toBe(true);
            }
          }),
      );

      it.effect("the Manager's automations go with it, however it is deleted", () =>
        Effect.gen(function* () {
          const { db, workspace, manager, creator, invited, others } = yield* openPrivateWork;
          const shared = yield* openManagerAgent(creator, workspace);

          const kept = Option.getOrThrow(
            yield* createAutomation(invited, sweep(workspace, shared.id)),
          );

          yield* createAutomation(invited, sweep(workspace, manager.id));
          yield* db.delete(user).where(eq(user.id, creator));

          for (const userId of [invited, ...others]) {
            expect((yield* listAutomations(userId)).map(({ id }) => id)).toEqual([kept.id]);
          }
        }),
      );
    });
  },
);
