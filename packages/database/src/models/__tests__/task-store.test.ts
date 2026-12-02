import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { TASK_PRIORITY, TASK_STATUS, type TaskSummary } from "@repo/features/task-wire";
import { eq, inArray } from "drizzle-orm";
import { Effect, Option, Result } from "effect";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { user } from "../../schemas/auth.js";
import { conversations } from "../../schemas/storage.js";
import {
  getTestDB,
  joinWorkspace,
  openManagerAgent,
  openTaskAgent,
  openWorkspace,
} from "../../testing/index.js";
import { archiveAgent } from "../agent-store.js";
import {
  beginTaskWork,
  createTask,
  createTaskCommittedOnce,
  createTaskOnce,
  deleteTask,
  listTasks,
  nameUntitledTask,
  readTask,
  readTaskDescription,
  readTaskHeader,
  readTaskWorkspace,
  saveDescriptionText,
  setTaskParent,
  TaskAssigneeNotMember,
  TaskIdTaken,
  TaskManagerRefused,
  updateTask,
} from "../task-store.js";

/**
 * A plan's pin is its reader's own: two members of one workspace read the
 * plan they share, and each reads only the pin they made, through the
 * store's public reads, over a real dialect. A pin made again keeps its first
 * instant, a settle leaves it standing, and it goes with its plan and its
 * account.
 *
 * Synthetic accounts, workspaces, and plans throughout.
 */

const SHARED_TASK = { name: "Teammate invitations" };

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

/** Dean's workspace with Charles a member of it, and a plan Dean started there. */
const openSharedTask = Effect.gen(function* () {
  const dean = yield* openAccount;
  const charles = yield* openAccount;
  const workspace = yield* openWorkspace(dean);
  yield* joinWorkspace(workspace, charles);
  const { id: taskId } = yield* createTask(dean, { ...SHARED_TASK, organizationId: workspace });

  return { dean, charles, taskId, workspace };
});

/** The plan's line in the account's list, failing the test where it has none. */
const listedTask = (userId: string, taskId: string) =>
  Effect.map(
    listTasks(userId),
    (tasks): TaskSummary =>
      tasks.find(({ id }) => id === taskId) ?? assert.fail("the plan is not in the list"),
  );

/** The plan's pin as the account reads it, in the list and opened alike, which must agree. */
const pinReadBy = (userId: string, taskId: string) =>
  Effect.gen(function* () {
    const listed = (yield* listedTask(userId, taskId)).pinnedAt;
    const opened = yield* readTask(userId, taskId);
    assert.equal(Option.isSome(opened), true);
    assert.equal(Option.getOrUndefined(opened)?.task.pinnedAt, listed);

    return listed;
  });

it.layer(getTestDB())("a plan's pin", (it) => {
  it.effect("an account outside the workspace can neither pin the plan nor read a pin of it", () =>
    Effect.gen(function* () {
      const { dean, charles, taskId } = yield* openSharedTask;
      const outsider = yield* openAccount;
      yield* updateTask(dean, taskId, { pinned: true });

      assert.equal(Option.isNone(yield* updateTask(outsider, taskId, { pinned: true })), true);
      assert.equal(Option.isNone(yield* updateTask(outsider, taskId, { pinned: false })), true);
      assert.equal(Option.isNone(yield* readTask(outsider, taskId)), true);
      assert.deepEqual(yield* listTasks(outsider), []);
      assert.notEqual(yield* pinReadBy(dean, taskId), undefined);
      assert.equal(yield* pinReadBy(charles, taskId), undefined);
    }),
  );

  it.effect("a plan's agents' conversations go with it at once, and another plan's stand", () =>
    Effect.gen(function* () {
      const { dean, taskId, workspace } = yield* openSharedTask;
      const other = yield* createTask(dean, { ...SHARED_TASK, organizationId: workspace });

      const agents = [
        yield* openTaskAgent(dean, workspace, taskId),
        yield* openTaskAgent(dean, workspace, other.id),
      ];

      const db = yield* Database;

      const owned = yield* db
        .select({ id: agentTable.id, conversationId: agentTable.conversationId })
        .from(agentTable)
        .where(inArray(agentTable.id, agents));

      const conversationOf = (agentId: string | undefined) =>
        owned.find(({ id }) => id === agentId)?.conversationId ?? assert.fail("no agent row");

      const deleted = conversationOf(agents[0]);
      const kept = conversationOf(agents[1]);

      assert.equal(yield* deleteTask(dean, taskId), true);

      assert.deepEqual(
        yield* db
          .select({ id: conversations.id })
          .from(conversations)
          .where(inArray(conversations.id, [deleted, kept])),
        [{ id: kept }],
      );
    }),
  );
});

it.layer(getTestDB())("a task made under an id its maker chose", (it) => {
  it.effect(
    "stands under that id with the text given, and a second make under it, even at once, makes nothing",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const organizationId = yield* openWorkspace(owner);
        const id = randomUUID();

        const make = (name: string) =>
          createTaskOnce(owner, { id, organizationId, name, text: "## Goal\n\nBulk invites." });

        const [first, second] = yield* Effect.all([make("Bulk invites"), make("Again")], {
          concurrency: "unbounded",
        });

        assert.equal([first, second].filter(Option.isSome).length, 1, "one make took the id");
        const stored = Option.getOrThrow(yield* readTask(owner, id));
        assert.equal(stored.text, "## Goal\n\nBulk invites.");
        assert.ok(Option.isNone(yield* make("Later")), "a make under a taken id makes nothing");
      }),
  );

  it.effect(
    "a start under the id of another account's task is refused carrying nothing of it, and writes nothing",
    () =>
      Effect.gen(function* () {
        const dean = yield* openAccount;
        const eli = yield* openAccount;
        const deans = yield* openWorkspace(dean);
        const elis = yield* openWorkspace(eli);
        const { id } = yield* createTask(dean, { organizationId: deans, name: "Acquisition" });

        const refused = yield* Effect.flip(
          createTaskCommittedOnce(eli, { id, organizationId: elis, name: "Mine" }),
        );

        assert.deepEqual(refused, new TaskIdTaken());
        assert.deepEqual(yield* listTasks(eli), []);
        assert.equal(
          Option.getOrUndefined(yield* readTaskDescription(dean, id))?.name,
          "Acquisition",
        );
      }),
  );
});

it.layer(getTestDB())("an untitled plan's name", (it) => {
  it.effect("leaves a plan of a workspace the account is not in untitled", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const outsider = yield* openAccount;
      const organizationId = yield* openWorkspace(owner);
      const theirs = yield* createTask(owner, { organizationId });

      assert.equal(yield* nameUntitledTask(outsider, theirs.id, "Expire invitations"), false);

      assert.equal((yield* listedTask(owner, theirs.id)).name, "Untitled");
    }),
  );
});

it.layer(getTestDB())("a plan's workspace", (it) => {
  it.effect(
    "names the workspace the plan stands in to every member, follows a move, and names none to an account outside it",
    () =>
      Effect.gen(function* () {
        const { dean, charles, taskId } = yield* openSharedTask;
        const stranger = yield* openAccount;
        const workspace = Option.getOrUndefined(yield* readTask(dean, taskId))?.task.workspaceId;
        assert.ok(workspace);

        assert.deepEqual(yield* readTaskWorkspace(dean, taskId), Option.some(workspace));
        assert.deepEqual(yield* readTaskWorkspace(charles, taskId), Option.some(workspace));
        assert.deepEqual(yield* readTaskWorkspace(stranger, taskId), Option.none());

        const elsewhere = yield* openWorkspace(dean);
        yield* updateTask(dean, taskId, { organizationId: elsewhere });
        assert.deepEqual(yield* readTaskWorkspace(dean, taskId), Option.some(elsewhere));
        assert.deepEqual(yield* readTaskWorkspace(charles, taskId), Option.none());
      }),
  );

  it.effect(
    "a plan opened alone answers each member what the whole read does, its saved text and their own pin included, and nothing to an account outside it",
    () =>
      Effect.gen(function* () {
        const { dean, charles, taskId } = yield* openSharedTask;
        const stranger = yield* openAccount;
        yield* saveDescriptionText(dean, taskId, "# Plan\n\n## Goal\n\nInvite a teammate.\n");
        yield* updateTask(charles, taskId, { pinned: true });

        for (const member of [dean, charles]) {
          const whole = Option.getOrThrow(yield* readTask(member, taskId));
          assert.deepEqual(yield* readTaskDescription(member, taskId), Option.some(whole.task));
        }

        assert.notEqual(
          Option.getOrThrow(yield* readTaskDescription(charles, taskId)).pinnedAt,
          undefined,
        );
        assert.deepEqual(yield* readTaskDescription(stranger, taskId), Option.none());
        assert.deepEqual(yield* readTaskDescription(dean, randomUUID()), Option.none());
      }),
  );
});

/** The task's number, status, and priority as the account opens it, failing the test where it reaches none. */
const standingOf = (userId: string, taskId: string) =>
  Effect.map(readTask(userId, taskId), (read) => {
    const { number, status, priority } = Option.getOrElse(read, () =>
      assert.fail("the task is not read"),
    ).task;

    return { number, status, priority };
  });

/** The task's parent as the account reads it, failing the test where it reaches none. */
const parentOf = (userId: string, taskId: string) =>
  Effect.map(
    readTaskHeader(userId, taskId),
    (header) => Option.getOrElse(header, () => assert.fail("the task is not read")).parentTaskId,
  );

it.layer(getTestDB())("a task's parent", (it) => {
  it.effect(
    "refuses a parent under which the task would descend from itself, through a task the writer does not reach among them, and the task itself",
    () =>
      Effect.gen(function* () {
        const { dean, charles, workspace } = yield* openSharedTask;
        const tree = { organizationId: workspace, repository: "dean/side" };
        const { id: top } = yield* createTask(dean, { ...tree, name: "Top" });

        // Dean's own token reached this repository, which Charles's never read.
        const { id: hidden } = yield* createTask(dean, {
          ...tree,
          name: "Hidden",
          githubAccess: GITHUB_ACCESS.TOKEN,
        });

        const { id: leaf } = yield* createTask(dean, { ...tree, name: "Leaf" });
        yield* setTaskParent(dean, hidden, top);
        yield* setTaskParent(dean, leaf, hidden);

        const closing = yield* Effect.flip(setTaskParent(charles, top, leaf));
        const self = yield* Effect.flip(setTaskParent(dean, top, top));

        assert.deepEqual([closing._tag, self._tag], ["TaskParentCycle", "TaskParentCycle"]);
        assert.equal(yield* parentOf(dean, top), null);
        assert.equal(yield* parentOf(dean, leaf), hidden);
      }),
  );

  it.effect(
    "is set on no task the account does not reach, and to no parent it does not reach or of another workspace",
    () =>
      Effect.gen(function* () {
        const { dean, charles, taskId, workspace } = yield* openSharedTask;
        const outsider = yield* openAccount;
        const elsewhere = yield* openWorkspace(dean);
        const { id: other } = yield* createTask(dean, { name: "Other", organizationId: elsewhere });

        // Dean's own token reached this repository, which Charles's never read.
        const { id: hidden } = yield* createTask(dean, {
          name: "Hidden",
          organizationId: workspace,
          githubAccess: GITHUB_ACCESS.TOKEN,
        });

        const byOutsider = yield* setTaskParent(outsider, taskId, other);
        const across = yield* Effect.flip(setTaskParent(dean, taskId, other));
        const toHidden = yield* Effect.flip(setTaskParent(charles, taskId, hidden));
        const ofHidden = yield* setTaskParent(charles, hidden, taskId);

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

it.layer(getTestDB())("a task's number", (it) => {
  it.effect("counts a workspace's tasks from one, apart from every other workspace's", () =>
    Effect.gen(function* () {
      const dean = yield* openAccount;
      const acme = yield* openWorkspace(dean);
      const initech = yield* openWorkspace(dean);

      const first = yield* createTask(dean, { organizationId: acme });
      const second = yield* createTask(dean, { organizationId: acme });
      const elsewhere = yield* createTask(dean, { organizationId: initech });

      const third = yield* createTaskOnce(dean, {
        organizationId: acme,
        id: randomUUID(),
        text: "",
      });

      assert.deepEqual(
        [first.number, second.number, Option.getOrUndefined(third)?.number],
        [1, 2, 3],
      );
      assert.equal(elsewhere.number, 1);
      assert.equal((yield* listedTask(dean, second.id)).number, 2);
    }),
  );

  it.effect("never hands out again the number of a task deleted or moved away", () =>
    Effect.gen(function* () {
      const dean = yield* openAccount;
      const acme = yield* openWorkspace(dean);
      const initech = yield* openWorkspace(dean);
      yield* createTask(dean, { organizationId: initech });
      yield* createTask(dean, { organizationId: acme });
      const deleted = yield* createTask(dean, { organizationId: acme });
      const moving = yield* createTask(dean, { organizationId: acme });

      yield* deleteTask(dean, deleted.id);
      const moved = yield* updateTask(dean, moving.id, { organizationId: initech });
      const next = yield* createTask(dean, { organizationId: acme });

      assert.equal(Option.getOrUndefined(moved)?.number, 2);
      assert.equal(next.number, 4);
    }),
  );
});

it.layer(getTestDB())("a task's status and priority", (it) => {
  it.effect("change for every member, and not at all for an outsider", () =>
    Effect.gen(function* () {
      const { dean, charles, taskId } = yield* openSharedTask;
      const outsider = yield* openAccount;

      const changed = yield* updateTask(charles, taskId, {
        status: TASK_STATUS.DONE,
        priority: TASK_PRIORITY.URGENT,
      });

      assert.deepEqual(
        [Option.getOrUndefined(changed)?.status, Option.getOrUndefined(changed)?.priority],
        [TASK_STATUS.DONE, TASK_PRIORITY.URGENT],
      );
      assert.equal(
        Option.isNone(yield* updateTask(outsider, taskId, { status: TASK_STATUS.CANCELED })),
        true,
      );
      assert.deepEqual(yield* standingOf(dean, taskId), {
        number: 1,
        status: TASK_STATUS.DONE,
        priority: TASK_PRIORITY.URGENT,
      });
    }),
  );
});

/** Who the task is assigned to, by id, as the account reads it in the list and opened alike, which must agree. */
const assigneeReadBy = (userId: string, taskId: string) =>
  Effect.gen(function* () {
    const listed = (yield* listedTask(userId, taskId)).assignee?.userId;
    const opened = yield* readTask(userId, taskId);
    assert.equal(Option.getOrUndefined(opened)?.task.assignee?.userId, listed);

    return listed;
  });

/** The Manager the task is under, as the account reads it in the list and opened alike, which must agree. */
const managerReadBy = (userId: string, taskId: string) =>
  Effect.gen(function* () {
    const listed = (yield* listedTask(userId, taskId)).manager;
    const opened = yield* readTask(userId, taskId);
    assert.deepEqual(Option.getOrUndefined(opened)?.task.manager, listed);

    return listed?.agentId;
  });

/** Whether the effect failed refusing its Manager. */
const refusedManager = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.map(
    Effect.result(effect),
    (result) => Result.isFailure(result) && result.failure instanceof TaskManagerRefused,
  );

it.layer(getTestDB())("a task's Manager", (it) => {
  it.effect(
    "refuses a Manager of another workspace, a coder, and an archived Manager, writing nothing",
    () =>
      Effect.gen(function* () {
        const { dean, taskId, workspace: organizationId } = yield* openSharedTask;
        const elsewhere = yield* openManagerAgent(dean);
        const coder = yield* openTaskAgent(dean, organizationId, taskId);
        const archived = yield* openManagerAgent(dean, organizationId);
        yield* archiveAgent(dean, archived.id, true);

        for (const managerAgentId of [elsewhere.id, coder, archived.id]) {
          assert.ok(yield* refusedManager(createTask(dean, { organizationId, managerAgentId })));
          assert.ok(yield* refusedManager(updateTask(dean, taskId, { managerAgentId })));
        }

        assert.equal((yield* listTasks(dean)).length, 1);
        assert.equal(yield* managerReadBy(dean, taskId), undefined);
      }),
  );
});

it.layer(getTestDB())("a task's assignee", (it) => {
  it.effect("refuses a start that names someone who is no member of the workspace", () =>
    Effect.gen(function* () {
      const dean = yield* openAccount;
      const outsider = yield* openAccount;
      const organizationId = yield* openWorkspace(dean);

      const refused = yield* Effect.result(
        createTask(dean, { organizationId, name: "Refused", assigneeId: outsider }),
      );

      const refusedOnce = yield* Effect.result(
        createTaskOnce(dean, { organizationId, id: randomUUID(), text: "", assigneeId: outsider }),
      );

      assert.ok(Result.isFailure(refused) && refused.failure instanceof TaskAssigneeNotMember);
      assert.ok(
        Result.isFailure(refusedOnce) && refusedOnce.failure instanceof TaskAssigneeNotMember,
      );
      assert.deepEqual(yield* listTasks(dean), []);
    }),
  );

  it.effect("changes for every member, clears with null, and refuses an outsider as assignee", () =>
    Effect.gen(function* () {
      const { dean, charles, taskId } = yield* openSharedTask;
      const outsider = yield* openAccount;

      yield* updateTask(charles, taskId, { assigneeId: dean });
      assert.equal(yield* assigneeReadBy(charles, taskId), dean);

      const refused = yield* Effect.result(updateTask(dean, taskId, { assigneeId: outsider }));
      assert.ok(Result.isFailure(refused) && refused.failure instanceof TaskAssigneeNotMember);
      assert.equal(yield* assigneeReadBy(dean, taskId), dean);
      assert.equal(
        Option.isNone(yield* updateTask(outsider, taskId, { assigneeId: outsider })),
        true,
      );

      yield* updateTask(dean, taskId, { assigneeId: null });
      assert.equal(yield* assigneeReadBy(dean, taskId), undefined);
    }),
  );

  it.effect("goes unassigned, and the task stands, when the assignee's account is deleted", () =>
    Effect.gen(function* () {
      const { dean, charles, taskId } = yield* openSharedTask;
      yield* updateTask(dean, taskId, { assigneeId: charles });

      yield* Database.use((db) => db.delete(user).where(eq(user.id, charles)));

      assert.equal(yield* assigneeReadBy(dean, taskId), undefined);
    }),
  );
});

it.layer(getTestDB())("a task's work beginning", (it) => {
  it.effect(
    "reopens a settled task, done or canceled, and moves none of a workspace the account is not in",
    () =>
      Effect.gen(function* () {
        const dean = yield* openAccount;
        const outsider = yield* openAccount;
        const organizationId = yield* openWorkspace(dean);
        const done = yield* createTask(dean, { organizationId, status: TASK_STATUS.DONE });
        const canceled = yield* createTask(dean, { organizationId, status: TASK_STATUS.CANCELED });
        const todo = yield* createTask(dean, { organizationId });

        assert.equal(yield* beginTaskWork(dean, done.id), true);
        assert.equal(yield* beginTaskWork(dean, canceled.id), true);
        assert.equal(yield* beginTaskWork(outsider, todo.id), false);
        assert.equal((yield* standingOf(dean, done.id)).status, TASK_STATUS.IN_PROGRESS);
        assert.equal((yield* standingOf(dean, canceled.id)).status, TASK_STATUS.IN_PROGRESS);
        assert.equal((yield* standingOf(dean, todo.id)).status, TASK_STATUS.TODO);
      }),
  );
});
