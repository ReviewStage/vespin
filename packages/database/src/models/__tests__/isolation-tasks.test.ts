import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "@effect/vitest";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { GITHUB_TOKEN_STATUS } from "@repo/features/github-token-wire";
import { PAGE_OWNER, PAGE_SHOWER, type PageOwner, type PageShower } from "@repo/features/page-wire";
import { READ_MARK } from "@repo/features/read-mark";
import {
  TASK_SECTION_WRITE,
  type TaskSections,
  type TaskSectionWrite,
} from "@repo/features/task-section-wire";
import {
  DESCRIPTION_ACTOR,
  TASK_PRIORITY,
  TASK_STATUS,
  type TaskSummary,
} from "@repo/features/task-wire";
import { eq } from "drizzle-orm";
import { Clock, DateTime, Effect, Option, Result } from "effect";
import { TestClock } from "effect/testing";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { READ_STATE_TARGET } from "../../read-state-vocabulary.js";
import { agentTable } from "../../schemas/agent.js";
import { organization } from "../../schemas/auth.js";
import { conversations } from "../../schemas/storage.js";
import { CONVERSATION_KIND, CONVERSATION_RUNTIME } from "../../storage-vocabulary.js";
import {
  createTask,
  deleteTask,
  getTestDB,
  joinWorkspace,
  leaveWorkspace,
  openAccount,
  openChiefOfStaff,
  openWorkspace,
  updateTask,
  WORKSPACE_ROLE,
  workspaceDb,
} from "../../testing/index.js";
import { createAgent, listWorkspaceAgents, readAgent } from "../agent-store.js";
import { recordRepositoryReads } from "../github-repository-reads.js";
import {
  readGitHubTokenRow,
  saveGitHubToken,
  setGitHubTokenStatus,
} from "../github-token-store.js";
import { readReadState } from "../read-state.js";
import { addTaskBlock, readTaskBlocks, removeTaskBlock } from "../task-block-store.js";
import { followTask, listTaskFollowers } from "../task-follower-store.js";
import { agentIdOfTaskNumber, taskIdOfNumber, taskKeyOfAgent } from "../task-number-store.js";
import { readPageById, readPageVersion, writePage } from "../task-pages.js";
import { deleteTaskSectionIn, listTaskSections, writeTaskSections } from "../task-section-store.js";
import {
  beginTaskWork,
  createTaskCommittedOnce,
  listTaskOutlines,
  listTasks,
  nameUntitledTask,
  readTask,
  readTaskDescription,
  readTaskHeader,
  readTaskWorkspace,
  retitleTaskIf,
  saveDescriptionText,
  setTaskParent,
  TaskAssigneeNotMember,
  TaskIdTaken,
} from "../task-store.js";
import { setWorkspaceSlug } from "../workspace-slug-store.js";

it.layer(getTestDB())(
  "a task and what hangs off it, which no account outside its reach reads or writes",
  (it) => {
    describe("the task store", () => {
      const SHARED_TASK = { name: "Teammate invitations" };

      const openSharedTask = Effect.gen(function* () {
        const dean = yield* openAccount;
        const charles = yield* openAccount;
        const workspace = yield* openWorkspace(dean);
        yield* joinWorkspace(workspace, charles);

        const { id: taskId } = yield* createTask(dean, {
          ...SHARED_TASK,
          organizationId: workspace,
        });

        return { dean, charles, taskId, workspace };
      });

      const listedTask = (userId: string, taskId: string) =>
        Effect.map(
          Effect.flatMap(memberDb(userId), listTasks),
          (tasks): TaskSummary =>
            tasks.find(({ id }) => id === taskId) ?? assert.fail("the plan is not in the list"),
        );

      const pinReadBy = (userId: string, taskId: string) =>
        Effect.gen(function* () {
          const listed = (yield* listedTask(userId, taskId)).pinnedAt;
          const opened = yield* readTask(yield* memberDb(userId), taskId);
          assert.equal(Option.isSome(opened), true);
          assert.equal(Option.getOrUndefined(opened)?.task.pinnedAt, listed);

          return listed;
        });

      const standingOf = (userId: string, taskId: string) =>
        Effect.map(
          Effect.flatMap(memberDb(userId), (db) => readTask(db, taskId)),
          (read) => {
            const { number, status, priority } = Option.getOrElse(read, () =>
              assert.fail("the task is not read"),
            ).task;

            return { number, status, priority };
          },
        );

      const parentOf = (userId: string, taskId: string) =>
        Effect.map(
          Effect.flatMap(memberDb(userId), (db) => readTaskHeader(db, taskId)),
          (header) =>
            Option.getOrElse(header, () => assert.fail("the task is not read")).parentTaskId,
        );

      const assigneeReadBy = (userId: string, taskId: string) =>
        Effect.gen(function* () {
          const listed = (yield* listedTask(userId, taskId)).assignee?.userId;
          const opened = yield* readTask(yield* memberDb(userId), taskId);
          assert.equal(Option.getOrUndefined(opened)?.task.assignee?.userId, listed);

          return listed;
        });

      describe("a plan's pin", () => {
        it.effect("is its member's alone, and no teammate's", () =>
          Effect.gen(function* () {
            const { dean, charles, taskId } = yield* openSharedTask;
            yield* updateTask(dean, taskId, { pinned: true });

            assert.notEqual(yield* pinReadBy(dean, taskId), undefined);
            assert.equal(yield* pinReadBy(charles, taskId), undefined);
          }),
        );
      });
      describe("a plan's read mark", () => {
        const markReadBy = (userId: string, taskId: string) =>
          Effect.gen(function* () {
            const { readThrough, markedUnread } = yield* listedTask(userId, taskId);
            const opened = yield* readTask(yield* memberDb(userId), taskId);
            const { task } = Option.getOrElse(opened, () => assert.fail("the task is not read"));

            assert.deepEqual(
              { readThrough: task.readThrough, markedUnread: task.markedUnread },
              { readThrough, markedUnread },
            );

            return { readThrough, markedUnread };
          });

        it.effect(
          "is its member's alone: unread stands until read, looking keeps it, and no one else's moves",
          () =>
            Effect.gen(function* () {
              const { dean, charles, taskId } = yield* openSharedTask;
              const outsider = yield* openAccount;
              const unmarked = yield* markReadBy(charles, taskId);

              yield* updateTask(dean, taskId, { readMark: READ_MARK.UNREAD });
              assert.deepEqual(yield* markReadBy(dean, taskId), {
                ...unmarked,
                markedUnread: true,
              });

              yield* TestClock.adjust("1 hour");
              const seenAt = yield* Clock.currentTimeMillis;
              yield* updateTask(dean, taskId, { readMark: READ_MARK.SEEN });
              assert.deepEqual(yield* markReadBy(dean, taskId), {
                readThrough: seenAt,
                markedUnread: true,
              });

              yield* TestClock.adjust("1 hour");
              const readAt = yield* Clock.currentTimeMillis;
              yield* updateTask(dean, taskId, { readMark: READ_MARK.READ });
              const read = { readThrough: readAt, markedUnread: false };
              assert.deepEqual(yield* markReadBy(dean, taskId), read);
              assert.deepEqual(yield* markReadBy(charles, taskId), unmarked);

              assert.ok(
                Option.isNone(yield* updateTask(outsider, taskId, { readMark: READ_MARK.UNREAD })),
              );
              yield* updateTask(charles, taskId, { readMark: READ_MARK.UNREAD });
              assert.deepEqual(yield* markReadBy(dean, taskId), read);
            }),
        );

        it.effect("goes with its task for every reader, and another task's stays", () =>
          Effect.gen(function* () {
            const { dean, charles, taskId, workspace } = yield* openSharedTask;

            const { id: keptId } = yield* createTask(dean, {
              organizationId: workspace,
              name: "Kept",
            });

            const marksOf = (id: string) =>
              Effect.forEach([dean, charles], (userId) =>
                Effect.map(
                  Effect.flatMap(memberDb(userId), (db) =>
                    readReadState(db, { kind: READ_STATE_TARGET.TASK, id }),
                  ),
                  ({ markedUnread }) => markedUnread,
                ),
              );

            for (const userId of [dean, charles]) {
              for (const id of [taskId, keptId]) {
                yield* updateTask(userId, id, { readMark: READ_MARK.UNREAD });
              }
            }

            assert.deepEqual(yield* marksOf(taskId), [true, true]);
            assert.ok(yield* deleteTask(dean, taskId));
            assert.deepEqual(yield* marksOf(taskId), [false, false]);
            assert.deepEqual(yield* marksOf(keptId), [true, true]);
          }),
        );
      });
      describe("a list of one workspace's tasks", () => {
        it.effect(
          "answers only that workspace's tasks, and nothing of a workspace the account is not in",
          () =>
            Effect.gen(function* () {
              const { dean, charles, taskId, workspace } = yield* openSharedTask;
              const outsider = yield* openAccount;
              const elsewhere = yield* openWorkspace(dean);

              const { id: elsewhereTask } = yield* createTask(dean, {
                organizationId: elsewhere,
                name: "Elsewhere",
              });

              const ids = (userId: string, workspaceId: string) =>
                Effect.gen(function* () {
                  const listed = (yield* listTasks(yield* memberDb(userId), workspaceId)).map(
                    ({ id }) => id,
                  );

                  const outlined = yield* listTaskOutlines(yield* memberDb(userId), workspaceId);
                  expect(outlined.map(({ id }) => id)).toEqual(listed);

                  return listed;
                });

              expect(yield* ids(dean, workspace)).toEqual([taskId]);
              expect(yield* ids(dean, elsewhere)).toEqual([elsewhereTask]);
              expect(yield* ids(charles, workspace)).toEqual([taskId]);
              expect(yield* ids(charles, elsewhere)).toEqual([]);
              expect(yield* ids(outsider, workspace)).toEqual([]);
              expect(yield* listTasks(yield* memberDb(outsider), workspace, [taskId])).toEqual([]);
            }),
        );
      });
      describe("a task made under an id its maker chose", () => {
        it.effect(
          "a start under the id of a teammate's task is refused, while its maker's own retry answers the task it made",
          () =>
            Effect.gen(function* () {
              const { dean, charles, taskId, workspace } = yield* openSharedTask;

              const refused = yield* Effect.flip(
                createTaskCommittedOnce(yield* memberDb(charles), {
                  id: taskId,
                  organizationId: workspace,
                }),
              );

              const retried = yield* createTaskCommittedOnce(yield* memberDb(dean), {
                id: taskId,
                organizationId: workspace,
              });

              assert.deepEqual(refused, new TaskIdTaken());
              assert.deepEqual([retried.task.task.id, retried.made], [taskId, false]);
            }),
        );
      });
      describe("an untitled plan's name", () => {
        it.effect("leaves a plan of a workspace the account is not in untitled", () =>
          Effect.gen(function* () {
            const owner = yield* openAccount;
            const outsider = yield* openAccount;
            const organizationId = yield* openWorkspace(owner);
            const theirs = yield* createTask(owner, { organizationId });

            assert.equal(
              yield* nameUntitledTask(yield* memberDb(outsider), theirs.id, "Expire invitations"),
              false,
            );
            assert.equal(
              yield* retitleTaskIf(
                yield* memberDb(outsider),
                theirs.id,
                "Untitled",
                "Expire invitations",
              ),
              false,
            );

            assert.equal((yield* listedTask(owner, theirs.id)).name, "Untitled");
          }),
        );
      });
      describe("a plan's workspace", () => {
        it.effect(
          "names the workspace the plan stands in to every member, follows a move, and names none to an account outside it",
          () =>
            Effect.gen(function* () {
              const { dean, charles, taskId } = yield* openSharedTask;
              const stranger = yield* openAccount;

              const workspace = Option.getOrUndefined(
                yield* readTask(yield* memberDb(dean), taskId),
              )?.task.workspaceId;

              assert.ok(workspace);

              assert.deepEqual(
                yield* readTaskWorkspace(yield* memberDb(dean), taskId),
                Option.some(workspace),
              );
              assert.deepEqual(
                yield* readTaskWorkspace(yield* memberDb(charles), taskId),
                Option.some(workspace),
              );
              assert.deepEqual(
                yield* readTaskWorkspace(yield* memberDb(stranger), taskId),
                Option.none(),
              );

              const elsewhere = yield* openWorkspace(dean);
              yield* updateTask(dean, taskId, { organizationId: elsewhere });
              assert.deepEqual(
                yield* readTaskWorkspace(yield* memberDb(dean), taskId),
                Option.some(elsewhere),
              );
              assert.deepEqual(
                yield* readTaskWorkspace(yield* memberDb(charles), taskId),
                Option.none(),
              );
            }),
        );

        it.effect(
          "a plan opened alone answers each member what the whole read does, its saved text and their own pin included, and nothing to an account outside it",
          () =>
            Effect.gen(function* () {
              const { dean, charles, taskId } = yield* openSharedTask;
              const stranger = yield* openAccount;
              yield* saveDescriptionText(
                yield* memberDb(dean),
                taskId,
                "# Plan\n\n## Goal\n\nInvite a teammate.\n",
              );
              yield* updateTask(charles, taskId, { pinned: true });

              for (const member of [dean, charles]) {
                const whole = Option.getOrThrow(yield* readTask(yield* memberDb(member), taskId));
                assert.deepEqual(
                  yield* readTaskDescription(yield* memberDb(member), taskId),
                  Option.some(whole.task),
                );
              }

              assert.notEqual(
                Option.getOrThrow(yield* readTaskDescription(yield* memberDb(charles), taskId))
                  .pinnedAt,
                undefined,
              );
              assert.deepEqual(
                yield* readTaskDescription(yield* memberDb(stranger), taskId),
                Option.none(),
              );
              assert.deepEqual(
                yield* readTaskDescription(yield* memberDb(dean), randomUUID()),
                Option.none(),
              );
            }),
        );
      });
      describe("a task's parent", () => {
        it.effect(
          "is set on no task the account does not reach, and to no parent it does not reach or of another workspace",
          () =>
            Effect.gen(function* () {
              const { dean, charles, taskId, workspace } = yield* openSharedTask;
              const outsider = yield* openAccount;
              const elsewhere = yield* openWorkspace(dean);

              const { id: other } = yield* createTask(dean, {
                name: "Other",
                organizationId: elsewhere,
              });

              const { id: hidden } = yield* createTask(dean, {
                name: "Hidden",
                organizationId: workspace,
                githubAccess: GITHUB_ACCESS.TOKEN,
              });

              const byOutsider = yield* setTaskParent(yield* memberDb(outsider), taskId, other);

              const across = yield* Effect.flip(
                setTaskParent(yield* memberDb(dean), taskId, other),
              );

              const toHidden = yield* Effect.flip(
                setTaskParent(yield* memberDb(charles), taskId, hidden),
              );

              const ofHidden = yield* setTaskParent(yield* memberDb(charles), hidden, taskId);

              assert.deepEqual([byOutsider, ofHidden], [Option.none(), Option.none()]);
              assert.deepEqual(
                [across._tag, toHidden._tag],
                ["TaskParentUnreached", "TaskParentUnreached"],
              );
              assert.equal(yield* parentOf(dean, taskId), null);
              assert.equal(yield* parentOf(dean, hidden), null);
            }),
        );
      });
      describe("a task's status and priority", () => {
        it.effect("change for every member", () =>
          Effect.gen(function* () {
            const { dean, charles, taskId } = yield* openSharedTask;

            const changed = yield* updateTask(charles, taskId, {
              status: TASK_STATUS.DONE,
              priority: TASK_PRIORITY.URGENT,
            });

            assert.deepEqual(
              [Option.getOrUndefined(changed)?.status, Option.getOrUndefined(changed)?.priority],
              [TASK_STATUS.DONE, TASK_PRIORITY.URGENT],
            );
            assert.deepEqual(yield* standingOf(dean, taskId), {
              number: 1,
              status: TASK_STATUS.DONE,
              priority: TASK_PRIORITY.URGENT,
            });
          }),
        );
      });
      describe("a task's assignee", () => {
        it.effect(
          "changes for every member, clears with null, and refuses an outsider as assignee",
          () =>
            Effect.gen(function* () {
              const { dean, charles, taskId } = yield* openSharedTask;
              const outsider = yield* openAccount;

              yield* updateTask(charles, taskId, { assigneeId: dean });
              assert.equal(yield* assigneeReadBy(charles, taskId), dean);

              const refused = yield* Effect.result(
                updateTask(dean, taskId, { assigneeId: outsider }),
              );

              assert.ok(
                Result.isFailure(refused) && refused.failure instanceof TaskAssigneeNotMember,
              );
              assert.equal(yield* assigneeReadBy(dean, taskId), dean);

              yield* updateTask(dean, taskId, { assigneeId: null });
              assert.equal(yield* assigneeReadBy(dean, taskId), undefined);
            }),
        );
      });
      describe("a task's work beginning", () => {
        it.effect(
          "reopens a settled task, done or canceled, and moves none of a workspace the account is not in",
          () =>
            Effect.gen(function* () {
              const dean = yield* openAccount;
              const outsider = yield* openAccount;
              const organizationId = yield* openWorkspace(dean);
              const done = yield* createTask(dean, { organizationId, status: TASK_STATUS.DONE });

              const canceled = yield* createTask(dean, {
                organizationId,
                status: TASK_STATUS.CANCELED,
              });

              const todo = yield* createTask(dean, { organizationId });

              assert.equal(yield* beginTaskWork(yield* memberDb(dean), done.id), true);
              assert.equal(yield* beginTaskWork(yield* memberDb(dean), canceled.id), true);
              assert.equal(yield* beginTaskWork(yield* memberDb(outsider), todo.id), false);
              assert.equal((yield* standingOf(dean, done.id)).status, TASK_STATUS.IN_PROGRESS);
              assert.equal((yield* standingOf(dean, canceled.id)).status, TASK_STATUS.IN_PROGRESS);
              assert.equal((yield* standingOf(dean, todo.id)).status, TASK_STATUS.TODO);
            }),
        );
      });
    });

    describe("one task blocking another", () => {
      const openSharedWorkspace = Effect.gen(function* () {
        const dean = yield* openAccount;
        const charles = yield* openAccount;
        const workspace = yield* openWorkspace(dean);
        yield* joinWorkspace(workspace, charles);

        const { id: schema } = yield* createTask(dean, {
          name: "Schema",
          organizationId: workspace,
        });

        const { id: sidebar } = yield* createTask(dean, {
          name: "Sidebar",
          organizationId: workspace,
        });

        return { dean, charles, workspace, schema, sidebar };
      });

      const blocksOf = (userId: string, taskId: string) =>
        Effect.map(
          Effect.flatMap(memberDb(userId), (db) => readTaskBlocks(db, taskId)),
          (read) => Option.getOrElse(read, () => assert.fail("the task was not reached")),
        );

      it.effect(
        "a member writes no block of a teammate's task hidden from them, and reads none naming one",
        () =>
          Effect.gen(function* () {
            const { dean, charles, workspace, schema, sidebar } = yield* openSharedWorkspace;

            const { id: hidden } = yield* createTask(dean, {
              name: "Hidden",
              organizationId: workspace,
              repository: "dean/side",
              githubAccess: GITHUB_ACCESS.TOKEN,
            });

            yield* addTaskBlock(yield* memberDb(dean), {
              blockerTaskId: schema,
              blockedTaskId: sidebar,
            });
            yield* TestClock.adjust("1 minute");
            yield* addTaskBlock(yield* memberDb(dean), {
              blockerTaskId: hidden,
              blockedTaskId: sidebar,
            });

            const charlesRemove = yield* removeTaskBlock(yield* memberDb(charles), {
              blockerTaskId: hidden,
              blockedTaskId: sidebar,
            });

            assert.deepEqual(charlesRemove, Option.none());
            assert.deepEqual(yield* blocksOf(charles, sidebar), {
              blockedBy: [schema],
              blocks: [],
            });
            assert.deepEqual(yield* blocksOf(dean, sidebar), {
              blockedBy: [schema, hidden],
              blocks: [],
            });
          }),
      );
    });

    describe("the members following a task", () => {
      const openWorkspaces = Effect.gen(function* () {
        const dean = yield* openAccount;
        const charles = yield* openAccount;
        const mallory = yield* openAccount;
        const workspace = yield* openWorkspace(dean);
        const elsewhere = yield* openWorkspace(mallory);
        yield* joinWorkspace(workspace, charles);

        const { id: taskId } = yield* createTask(dean, {
          name: "Schema",
          organizationId: workspace,
        });

        return { dean, charles, mallory, workspace, elsewhere, taskId };
      });

      const followersOf = (userId: string, taskId: string) =>
        Effect.map(
          Effect.flatMap(memberDb(userId), (db) => listTaskFollowers(db, taskId)),
          (read) =>
            Object.fromEntries(
              Option.getOrElse(read, () => assert.fail("the task was not reached")).map(
                (follower) => [follower.userId, follower.machines],
              ),
            ),
        );

      it.effect(
        "nobody outside the task's workspace is made to follow it, and a member who leaves follows no more",
        () =>
          Effect.gen(function* () {
            const { dean, charles, mallory, workspace, taskId } = yield* openWorkspaces;
            yield* followTask(yield* memberDb(dean), {
              taskId,
              followerId: charles,
              machines: true,
            });

            const outsiderAdded = yield* followTask(yield* memberDb(dean), {
              taskId,
              followerId: mallory,
              machines: true,
            });

            assert.deepEqual(outsiderAdded, Option.none());

            yield* leaveWorkspace(workspace, charles);
            assert.deepEqual(yield* followersOf(dean, taskId), { [dean]: true });
          }),
      );

      it.effect(
        "an agent-created task follows only its assignee and never auto-follows the credential owner",
        () =>
          Effect.gen(function* () {
            const { dean, charles, workspace } = yield* openWorkspaces;

            const assignedToTeammate = yield* createTask(dean, {
              name: "Teammate request",
              organizationId: workspace,
              assigneeId: charles,
              origin: { actor: DESCRIPTION_ACTOR.AGENT },
            });

            const unassigned = yield* createTask(dean, {
              name: "Slack guest request",
              organizationId: workspace,
              origin: { actor: DESCRIPTION_ACTOR.AGENT },
            });

            expect(yield* followersOf(dean, assignedToTeammate.id)).toEqual({ [charles]: true });
            expect(yield* followersOf(dean, unassigned.id)).toEqual({});
          }),
      );
    });

    describe("a task's number", () => {
      const AT_ONCE = 12;

      const numberedIn = (userId: string, organizationId: string) =>
        Effect.map(
          createTask(userId, { name: "Task", organizationId }),
          ({ number }) => number ?? assert.fail("the task has no number"),
        );

      it.effect(
        "each workspace numbers its own tasks from 1, and tasks made at once take one each",
        () =>
          Effect.gen(function* () {
            const dean = yield* openAccount;
            const stranger = yield* openAccount;
            const workspace = yield* openWorkspace(dean);
            const elsewhere = yield* openWorkspace(stranger);

            expect(yield* numberedIn(dean, workspace)).toBe(1);
            expect(yield* numberedIn(dean, workspace)).toBe(2);

            const atOnce = yield* Effect.all(
              Array.from({ length: AT_ONCE }, () => numberedIn(dean, workspace)),
              { concurrency: "unbounded" },
            );

            expect(atOnce.toSorted((a, b) => a - b)).toEqual(
              Array.from({ length: AT_ONCE }, (_, nth) => nth + 3),
            );
            expect(yield* numberedIn(stranger, elsewhere)).toBe(1);
          }),
      );
    });

    describe("a task found by its number", () => {
      const slugOf = (organizationId: string) =>
        Effect.gen(function* () {
          const db = yield* Database;

          const [row] = yield* db
            .select({ slug: organization.slug })
            .from(organization)
            .where(eq(organization.id, organizationId));

          return row?.slug ?? assert.fail("the workspace was not written");
        });

      const startAgent = (starter: string, taskId: string) =>
        Effect.map(
          createAgent(starter, {
            taskId,
            descriptionSnapshot: "# Preview",
            prompt: null,
            idempotencyKey: randomUUID(),
            model: "anthropic/claude-opus-5.5",
            effort: "high",
            repository: "acme/shop",
            runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          }),
          (started) => Option.getOrThrow(started).agent,
        );

      it.effect(
        "a member finds the task its number names under the workspace's slug, a former one, or its id, and another account, or a number naming no task, finds nothing",
        () =>
          Effect.gen(function* () {
            const dean = yield* openAccount;
            const charles = yield* openAccount;
            const stranger = yield* openAccount;
            const workspace = yield* openWorkspace(dean);
            yield* joinWorkspace(workspace, charles);
            yield* openWorkspace(stranger);
            yield* createTask(dean, { name: "Schema", organizationId: workspace });
            const sidebar = yield* createTask(dean, { name: "Sidebar", organizationId: workspace });
            const slug = yield* slugOf(workspace);

            assert.deepEqual(
              yield* taskIdOfNumber(yield* memberDb(charles), slug, 2),
              Option.some(sidebar.id),
            );
            assert.deepEqual(
              yield* taskIdOfNumber(yield* memberDb(charles), workspace, 2),
              Option.some(sidebar.id),
            );
            assert.deepEqual(
              yield* taskIdOfNumber(yield* memberDb(stranger), slug, 2),
              Option.none(),
            );
            assert.deepEqual(
              yield* taskIdOfNumber(yield* memberDb(stranger), workspace, 2),
              Option.none(),
            );
            assert.deepEqual(yield* taskIdOfNumber(yield* memberDb(dean), slug, 3), Option.none());
            yield* setWorkspaceSlug(
              yield* workspaceDb(dean, workspace, WORKSPACE_ROLE.OWNER),
              `renamed-${workspace}`,
            );
            assert.deepEqual(
              yield* taskIdOfNumber(yield* memberDb(charles), slug, 2),
              Option.some(sidebar.id),
            );
          }),
      );

      it.effect(
        "a member finds each agent on a task by the task's key and the head of its id, and another account finds none",
        () =>
          Effect.gen(function* () {
            const dean = yield* openAccount;
            const charles = yield* openAccount;
            const stranger = yield* openAccount;
            const workspace = yield* openWorkspace(dean);
            yield* joinWorkspace(workspace, charles);
            yield* openWorkspace(stranger);
            const preview = yield* createTask(dean, { name: "Preview", organizationId: workspace });
            const first = yield* startAgent(dean, preview.id);
            const second = yield* startAgent(dean, preview.id);
            const slug = yield* slugOf(workspace);

            assert.deepEqual(
              yield* taskKeyOfAgent(yield* memberDb(charles), second.id),
              Option.some({ slug, number: 1 }),
            );
            assert.deepEqual(
              yield* taskKeyOfAgent(yield* memberDb(stranger), second.id),
              Option.none(),
            );

            for (const agent of [first, second]) {
              const head = agent.id.slice(0, 6);
              assert.deepEqual(
                yield* agentIdOfTaskNumber(yield* memberDb(charles), slug, 1, head),
                Option.some(agent.id),
              );
              assert.deepEqual(
                yield* agentIdOfTaskNumber(yield* memberDb(stranger), slug, 1, head),
                Option.none(),
              );
              assert.deepEqual(
                yield* agentIdOfTaskNumber(yield* memberDb(charles), slug, 2, head),
                Option.none(),
              );
            }
          }),
      );
    });

    describe("a page read by its id", () => {
      const onTask = (taskId: string): PageOwner => ({ kind: PAGE_OWNER.TASK, taskId });

      const shownByAgent = (agentId: string): PageShower => ({ kind: PAGE_SHOWER.AGENT, agentId });

      const openAgent = (userId: string, organizationId: string, taskId: string | null) =>
        Effect.gen(function* () {
          const db = yield* Database;
          const id = randomUUID();
          const conversationId = randomUUID();
          yield* db
            .insert(conversations)
            .values({ id: conversationId, userId, kind: CONVERSATION_KIND.AGENT });
          yield* db.insert(agentTable).values({
            id,
            organizationId,
            userId,
            taskId,
            conversationId,
            model: "anthropic/claude-opus-5.5",
            effort: "high",
            repository: "acme/api",
            idempotencyKey: randomUUID(),
          });

          return id;
        });

      it.effect(
        "a member reads a teammate's page by its id, its newest version or one named, with its task and newest version, and an outsider or a version never written reads nothing",
        () =>
          Effect.gen(function* () {
            const owner = yield* openAccount;
            const teammate = yield* openAccount;
            const outsider = yield* openAccount;
            const workspace = yield* openWorkspace(owner);
            yield* joinWorkspace(workspace, teammate);
            yield* openWorkspace(outsider);

            const task = yield* createTask(owner, {
              organizationId: workspace,
              name: "Invitations",
            });

            const agent = shownByAgent(yield* openAgent(owner, workspace, task.id));

            const first = Option.getOrThrow(
              yield* writePage(
                owner,
                onTask(task.id),
                { title: "Invites", html: "<h1>One</h1>" },
                agent,
              ),
            );

            yield* writePage(
              owner,
              onTask(task.id),
              { pageId: first.id, title: "Invites by week", html: "<h1>Two</h1>" },
              agent,
            );

            const newest = Option.getOrThrow(
              yield* readPageById(yield* memberDb(teammate), first.id, undefined),
            );

            const earlier = Option.getOrThrow(
              yield* readPageById(yield* memberDb(teammate), first.id, 1),
            );

            assert.deepEqual(
              [
                newest.workspaceId,
                newest.taskId,
                newest.page.version,
                newest.page.title,
                newest.page.html,
                newest.newestVersion,
              ],
              [workspace, task.id, 2, "Invites by week", "<h1>Two</h1>", 2],
            );
            assert.deepEqual(
              [earlier.page.version, earlier.page.html, earlier.newestVersion],
              [1, "<h1>One</h1>", 2],
            );
            assert.ok(
              Option.isNone(yield* readPageById(yield* memberDb(outsider), first.id, undefined)),
            );
            assert.ok(Option.isNone(yield* readPageById(yield* memberDb(teammate), first.id, 3)));
            assert.ok(
              Option.isNone(
                yield* readPageById(yield* memberDb(teammate), randomUUID(), undefined),
              ),
            );
          }),
      );

      it.effect(
        "a page on a task a member does not see through GitHub reads to every member of its workspace, and goes with its task",
        () =>
          Effect.gen(function* () {
            const owner = yield* openAccount;
            const teammate = yield* openAccount;
            const outsider = yield* openAccount;
            const workspace = yield* openWorkspace(owner);
            yield* joinWorkspace(workspace, teammate);
            yield* openWorkspace(outsider);

            const hidden = yield* createTask(owner, {
              organizationId: workspace,
              name: "Hidden",
              repository: "dean/side",
              githubAccess: GITHUB_ACCESS.TOKEN,
            });

            const page = Option.getOrThrow(
              yield* writePage(
                owner,
                onTask(hidden.id),
                { title: "Side", html: "<h1>One</h1>" },
                shownByAgent(yield* openAgent(owner, workspace, hidden.id)),
              ),
            );

            assert.ok(Option.isNone(yield* readTaskHeader(yield* memberDb(teammate), hidden.id)));
            assert.ok(
              Option.isSome(yield* readPageById(yield* memberDb(teammate), page.id, undefined)),
            );
            assert.ok(
              Option.isNone(yield* readPageById(yield* memberDb(outsider), page.id, undefined)),
            );

            assert.ok(yield* deleteTask(owner, hidden.id));
            assert.ok(
              Option.isNone(yield* readPageById(yield* memberDb(owner), page.id, undefined)),
            );
          }),
      );

      it.effect(
        "a page shown on no task stands on its agent, any agent of its workspace revises it in place, and an agent of another workspace of the same account cannot",
        () =>
          Effect.gen(function* () {
            const owner = yield* openAccount;
            const workspace = yield* openWorkspace(owner);
            const elsewhere = yield* openWorkspace(owner);
            const task = yield* createTask(owner, { organizationId: workspace, name: "Invites" });
            const manager = yield* openAgent(owner, workspace, null);
            const coder = yield* openAgent(owner, workspace, task.id);
            const stranger = yield* openAgent(owner, elsewhere, null);
            const atManager: PageOwner = { kind: PAGE_OWNER.AGENT, agentId: manager };

            const shown = Option.getOrThrow(
              yield* writePage(
                owner,
                atManager,
                { title: "Plan", html: "<h1>One</h1>" },
                shownByAgent(manager),
              ),
            );

            const revised = Option.getOrThrow(
              yield* writePage(
                owner,
                onTask(task.id),
                { pageId: shown.id, title: "Plan, revised", html: "<h1>Two</h1>" },
                shownByAgent(coder),
              ),
            );

            assert.deepEqual([shown.home, revised.id, revised.version], [atManager, shown.id, 2]);
            assert.deepEqual(revised.home, atManager);

            assert.ok(
              Option.isNone(
                yield* writePage(
                  owner,
                  { kind: PAGE_OWNER.AGENT, agentId: stranger },
                  { pageId: shown.id, title: "Theirs", html: "<p/>" },
                  shownByAgent(stranger),
                ),
              ),
            );
            assert.equal(
              Option.getOrThrow(yield* readPageById(yield* memberDb(owner), shown.id, undefined))
                .newestVersion,
              2,
            );
          }),
      );

      it.effect(
        "a page shown on a Chief of Staff's own home reads to the member it serves alone: a teammate neither reads nor revises it",
        () =>
          Effect.gen(function* () {
            const owner = yield* openAccount;
            const teammate = yield* openAccount;
            const workspace = yield* openWorkspace(owner);
            yield* joinWorkspace(workspace, teammate);
            const chief = yield* openChiefOfStaff(owner, workspace);
            const atChief: PageOwner = { kind: PAGE_OWNER.AGENT, agentId: chief.id };

            const shown = Option.getOrThrow(
              yield* writePage(
                owner,
                atChief,
                { title: "Offer letter", html: "<h1>One</h1>" },
                shownByAgent(chief.id),
              ),
            );

            expect(
              Option.isSome(yield* readPageById(yield* memberDb(owner), shown.id, undefined)),
            ).toBe(true);
            expect(
              Option.isNone(yield* readPageById(yield* memberDb(teammate), shown.id, undefined)),
            ).toBe(true);
            expect(
              Option.isNone(
                yield* readPageVersion(yield* memberDb(teammate), atChief, shown.id, 1),
              ),
            ).toBe(true);
            expect(
              Option.isNone(
                yield* writePage(
                  teammate,
                  atChief,
                  { pageId: shown.id, title: "Theirs", html: "<p/>" },
                  shownByAgent(chief.id),
                ),
              ),
            ).toBe(true);
            expect(
              Option.getOrThrow(yield* readPageById(yield* memberDb(owner), shown.id, undefined))
                .newestVersion,
            ).toBe(1);
          }),
      );

      it.effect(
        "a member's Chief of Staff manages a task only where that member names it, never where a teammate does",
        () =>
          Effect.gen(function* () {
            const owner = yield* openAccount;
            const teammate = yield* openAccount;
            const workspace = yield* openWorkspace(owner);
            yield* joinWorkspace(workspace, teammate);
            const chief = yield* openChiefOfStaff(owner, workspace);
            const managerAgentId = chief.id;

            const started = yield* Effect.flip(
              createTask(teammate, { organizationId: workspace, name: "Theirs", managerAgentId }),
            );

            const task = yield* createTask(teammate, { organizationId: workspace, name: "Shared" });
            const changed = yield* Effect.flip(updateTask(teammate, task.id, { managerAgentId }));
            const own = yield* createTask(owner, { organizationId: workspace, managerAgentId });

            expect(started._tag).toBe("TaskManagerRefused");
            expect(changed._tag).toBe("TaskManagerRefused");
            expect(
              Option.getOrThrow(yield* readTaskHeader(yield* memberDb(owner), own.id))
                .managerAgentId,
            ).toBe(managerAgentId);
          }),
      );

      it.effect("a task's pages move with it to another workspace", () =>
        Effect.gen(function* () {
          const owner = yield* openAccount;
          const teammate = yield* openAccount;
          const workspace = yield* openWorkspace(owner);
          yield* joinWorkspace(workspace, teammate);

          const task = yield* createTask(owner, { organizationId: workspace, name: "Invites" });

          const page = Option.getOrThrow(
            yield* writePage(
              owner,
              onTask(task.id),
              { title: "Invites", html: "<h1>One</h1>" },
              shownByAgent(yield* openAgent(owner, workspace, task.id)),
            ),
          );

          const elsewhere = yield* openWorkspace(owner);
          yield* updateTask(owner, task.id, { organizationId: elsewhere });

          assert.equal(
            Option.getOrThrow(yield* readPageById(yield* memberDb(owner), page.id, undefined))
              .workspaceId,
            elsewhere,
          );
          assert.ok(
            Option.isNone(yield* readPageById(yield* memberDb(teammate), page.id, undefined)),
          );
        }),
      );
    });

    describe("an account's task sections", () => {
      const openSharedWorkspace = Effect.gen(function* () {
        const dean = yield* openAccount;
        const charles = yield* openAccount;
        const workspace = yield* openWorkspace(dean);
        yield* joinWorkspace(workspace, charles);

        const { id: first } = yield* createTask(dean, {
          name: "Invites",
          organizationId: workspace,
        });

        const { id: second } = yield* createTask(dean, {
          name: "Billing",
          organizationId: workspace,
        });

        return { dean, charles, workspace, first, second };
      });

      const writtenWithTxid = (userId: string, write: TaskSectionWrite) =>
        Effect.map(
          Effect.flatMap(memberDb(userId), (db) => writeTaskSections(db, write)),
          (answer) => Option.getOrElse(answer, () => assert.fail("the write was refused")),
        );

      const written = (userId: string, write: TaskSectionWrite) =>
        Effect.map(
          writtenWithTxid(userId, write),
          ({ txid: _txid, ...sections }): TaskSections => sections,
        );

      const refused = (userId: string, write: TaskSectionWrite) =>
        Effect.map(
          Effect.flatMap(memberDb(userId), (db) => writeTaskSections(db, write)),
          Option.isNone,
        );

      const create = (workspaceId: string, title: string, id = randomUUID()): TaskSectionWrite => ({
        kind: TASK_SECTION_WRITE.CREATE,
        id,
        workspaceId,
        title,
      });

      const place = (
        taskId: string,
        sectionId: string | null,
        position?: string,
      ): TaskSectionWrite => ({
        kind: TASK_SECTION_WRITE.PLACE,
        taskId,
        sectionId,
        ...(position === undefined ? undefined : { position }),
      });

      const openManager = (userId: string, workspaceId: string) =>
        Effect.gen(function* () {
          const started = yield* createAgent(userId, {
            taskId: null,
            workspaceId,
            idempotencyKey: randomUUID(),
            model: "anthropic/claude-opus-5.5",
            effort: "high",
            repository: null,
            descriptionSnapshot: null,
            prompt: null,
            runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
            kind: AGENT_KIND.MANAGER,
          });

          return Option.getOrThrow(started).agent.id;
        });

      const placeAgent = (
        agentId: string,
        sectionId: string | null,
        position?: string,
      ): TaskSectionWrite => ({
        kind: TASK_SECTION_WRITE.PLACE_AGENT,
        agentId,
        sectionId,
        ...(position === undefined ? undefined : { position }),
      });

      it.effect("a section and the tasks in it are its maker's alone", () =>
        Effect.gen(function* () {
          const { dean, charles, workspace, first } = yield* openSharedWorkspace;
          const id = randomUUID();
          const madeAt = yield* Clock.currentTimeMillis;
          yield* written(dean, create(workspace, "Launch", id));

          const answer = yield* written(dean, place(first, id));

          assert.deepEqual(answer.sections, [
            { id, workspaceId: workspace, title: "Launch", createdAt: madeAt },
          ]);
          assert.deepEqual(answer.entries, [{ taskId: first, sectionId: id, addedAt: madeAt }]);
          assert.deepEqual(yield* listTaskSections(yield* memberDb(charles)), {
            sections: [],
            entries: [],
            agentEntries: [],
          });
          assert.equal(yield* refused(charles, place(first, id)), true);
          assert.equal(
            yield* refused(charles, { kind: TASK_SECTION_WRITE.MOVE, id, position: "a1" }),
            true,
          );
          assert.equal(
            (yield* Effect.flip(
              writeTaskSections(yield* memberDb(charles), create(workspace, "Mine", id)),
            ))._tag,
            "TaskSectionIdTaken",
          );
          yield* written(charles, { kind: TASK_SECTION_WRITE.DELETE, id });
          assert.equal((yield* listTaskSections(yield* memberDb(dean))).sections.length, 1);
        }),
      );

      it.effect(
        "a delete in a workspace answers the section it took and the tasks that went back, once, and takes none of another workspace's or another account's",
        () =>
          Effect.gen(function* () {
            const { dean, charles, workspace, first, second } = yield* openSharedWorkspace;
            const elsewhere = yield* openWorkspace(dean);
            const id = randomUUID();
            yield* written(dean, create(workspace, "Launch", id));
            yield* written(dean, place(first, id));
            yield* written(dean, place(second, id));

            assert.ok(
              Option.isNone(yield* deleteTaskSectionIn(yield* memberDb(dean), elsewhere, id)),
            );
            assert.ok(
              Option.isNone(yield* deleteTaskSectionIn(yield* memberDb(charles), workspace, id)),
            );
            const deleted = yield* deleteTaskSectionIn(yield* memberDb(dean), workspace, id);
            assert.deepEqual(
              Option.map(deleted, ({ section, returnedTasks }) => [
                section.id,
                section.title,
                returnedTasks,
              ]),
              Option.some([id, "Launch", 2]),
            );
            assert.ok(
              Option.isNone(yield* deleteTaskSectionIn(yield* memberDb(dean), workspace, id)),
              "a second delete takes nothing",
            );
            assert.deepEqual(yield* listTaskSections(yield* memberDb(dean)), {
              sections: [],
              entries: [],
              agentEntries: [],
            });
          }),
      );

      it.effect(
        "a Manager kept in a section is its keeper's alone, and nobody puts one in a section not theirs",
        () =>
          Effect.gen(function* () {
            const { dean, charles, workspace } = yield* openSharedWorkspace;
            const manager = yield* openManager(dean, workspace);
            const deans = randomUUID();
            const charless = randomUUID();
            yield* written(dean, create(workspace, "Launch", deans));
            yield* written(charles, create(workspace, "Mine", charless));
            const addedAt = yield* Clock.currentTimeMillis;

            const answer = yield* written(dean, placeAgent(manager, deans));

            assert.deepEqual(answer.agentEntries, [
              { agentId: manager, sectionId: deans, addedAt },
            ]);
            assert.deepEqual((yield* listTaskSections(yield* memberDb(charles))).agentEntries, []);
            assert.equal(yield* refused(charles, placeAgent(manager, deans)), true);
            yield* written(charles, placeAgent(manager, charless));
            assert.deepEqual(
              (yield* listTaskSections(yield* memberDb(dean))).agentEntries,
              answer.agentEntries,
            );
          }),
      );
    });

    describe("a task and an agent on their owner's own GitHub token", () => {
      const keepToken = (userId: string) =>
        Effect.gen(function* () {
          const now = yield* DateTime.nowAsDate;
          const sealedToken = `sealed-${randomUUID()}`;
          yield* saveGitHubToken(
            yield* memberDb(userId),
            { keyVersion: 1, sealedDataKey: "sealed-key", sealedToken },
            {
              hint: "fixture…abcd",
              githubUserId: "4242",
              githubLogin: "octo-member",
              expiresAt: null,
            },
            now,
          );

          return sealedToken;
        });

      const tokenWorkspace = Effect.gen(function* () {
        const owner = yield* openAccount;
        const workspace = yield* openWorkspace(owner);

        const tokenTask = yield* createTask(owner, {
          organizationId: workspace,
          repository: "Octo-Member/Side",
          githubAccess: GITHUB_ACCESS.TOKEN,
        });

        const appTask = yield* createTask(owner, {
          organizationId: workspace,
          repository: "acme/api",
        });

        const started = yield* createAgent(owner, {
          taskId: tokenTask.id,
          descriptionSnapshot: "# Side",
          prompt: null,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: "Octo-Member/Side",
          githubAccess: GITHUB_ACCESS.TOKEN,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        const agent = Option.getOrThrow(started).agent;

        return { owner, workspace, tokenTask, appTask, agent };
      });

      it.effect(
        "the owner and a teammate whose verified token reads the repository see them, a teammate without one sees only the App's task, and a token refused or replaced since sees them no more",
        () =>
          Effect.gen(function* () {
            const { owner, workspace, tokenTask, appTask, agent } = yield* tokenWorkspace;
            const reader = yield* openAccount;
            const tokenless = yield* openAccount;
            const refused = yield* openAccount;

            for (const each of [reader, tokenless, refused]) yield* joinWorkspace(workspace, each);
            const readerSeal = yield* keepToken(reader);
            const refusedSeal = yield* keepToken(refused);
            const now = yield* DateTime.nowAsDate;
            const side = (readable: boolean) => [{ repository: "octo-member/side", readable }];
            assert.equal(
              yield* recordRepositoryReads(yield* memberDb(reader), readerSeal, side(true), now),
              true,
            );
            assert.equal(
              yield* recordRepositoryReads(yield* memberDb(refused), refusedSeal, side(false), now),
              true,
            );
            assert.equal(
              yield* recordRepositoryReads(
                yield* memberDb(tokenless),
                "sealed-gone",
                side(true),
                now,
              ),
              false,
            );

            const taskIds = (userId: string) =>
              Effect.map(Effect.flatMap(memberDb(userId), listTasks), (tasks) =>
                tasks.map((each) => each.id).sort(),
              );

            const sees = (userId: string) =>
              Effect.gen(function* () {
                const listed = yield* listWorkspaceAgents(userId, workspace, { limit: 10 });

                return {
                  tasks: yield* taskIds(userId),
                  task: Option.isSome(yield* readTask(yield* memberDb(userId), tokenTask.id)),
                  agent: Option.isSome(yield* readAgent(userId, agent.id)),
                  listedAgents: listed.length,
                };
              });

            const both = [tokenTask.id, appTask.id].sort();
            const seesAll = { tasks: both, task: true, agent: true, listedAgents: 1 };
            const seesAppOnly = { tasks: [appTask.id], task: false, agent: false, listedAgents: 0 };

            assert.deepEqual(yield* sees(owner), seesAll);
            assert.deepEqual(yield* sees(reader), seesAll);
            assert.deepEqual(yield* sees(tokenless), seesAppOnly);
            assert.deepEqual(yield* sees(refused), seesAppOnly);
            assert.equal(
              Option.getOrThrow(yield* readTask(yield* memberDb(owner), tokenTask.id)).githubAccess,
              GITHUB_ACCESS.TOKEN,
            );

            const row = yield* readGitHubTokenRow(yield* memberDb(reader));
            assert.ok(row !== undefined);
            yield* setGitHubTokenStatus(
              yield* memberDb(reader),
              row.sealedToken,
              GITHUB_TOKEN_STATUS.INVALID,
              now,
            );
            assert.deepEqual(yield* sees(reader), seesAppOnly);
            const replaced = yield* keepToken(reader);
            assert.deepEqual(yield* sees(reader), seesAppOnly);
            assert.equal(
              yield* recordRepositoryReads(
                yield* memberDb(reader),
                row.sealedToken,
                side(true),
                now,
              ),
              false,
            );
            assert.deepEqual(yield* sees(reader), seesAppOnly);
            assert.equal(
              yield* recordRepositoryReads(yield* memberDb(reader), replaced, side(true), now),
              true,
            );
            assert.deepEqual(yield* sees(reader), seesAll);
          }),
      );
    });
  },
);
