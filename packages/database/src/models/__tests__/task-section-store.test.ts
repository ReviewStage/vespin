import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { AGENT_KIND } from "@repo/features/agent-wire";
import {
  TASK_SECTION_WRITE,
  type TaskSections,
  type TaskSectionWrite,
} from "@repo/features/task-section-wire";
import { Clock, Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import { CONVERSATION_RUNTIME } from "../../storage-vocabulary.js";
import { getTestDB, joinWorkspace, openWorkspace } from "../../testing/index.js";
import { createAgent } from "../agent-store.js";
import { deleteTaskSectionIn, listTaskSections, writeTaskSections } from "../task-section-store.js";
import { createTask, updateTask } from "../task-store.js";

/**
 * A section is its maker's own: two members of one workspace share its
 * tasks, and each reads only the sections they made and the tasks they put
 * in them, through the store's public reads and writes, over a real
 * dialect. A task stands in one section at a time, deleting a section
 * deletes none of its tasks, and nobody puts a task in a section that is
 * not theirs or a task of another workspace in one. A Manager is kept in a
 * section on the same terms as a task.
 *
 * Synthetic accounts, workspaces, sections, and tasks throughout.
 */

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

/** Dean's workspace with Charles a member of it, and two tasks Dean started there. */
const openSharedWorkspace = Effect.gen(function* () {
  const dean = yield* openAccount;
  const charles = yield* openAccount;
  const workspace = yield* openWorkspace(dean);
  yield* joinWorkspace(workspace, charles);
  const { id: first } = yield* createTask(dean, { name: "Invites", organizationId: workspace });
  const { id: second } = yield* createTask(dean, { name: "Billing", organizationId: workspace });

  return { dean, charles, workspace, first, second };
});

/** A write the test expects taken, answering the sections as they then stand and the transaction it wrote them in. */
const writtenWithTxid = (userId: string, write: TaskSectionWrite) =>
  Effect.map(writeTaskSections(userId, write), (answer) =>
    Option.getOrElse(answer, () => assert.fail("the write was refused")),
  );

/** A write the test expects taken, answering the sections as they then stand. */
const written = (userId: string, write: TaskSectionWrite) =>
  Effect.map(
    writtenWithTxid(userId, write),
    ({ txid: _txid, ...sections }): TaskSections => sections,
  );

const refused = (userId: string, write: TaskSectionWrite) =>
  Effect.map(writeTaskSections(userId, write), Option.isNone);

const create = (workspaceId: string, title: string, id = randomUUID()): TaskSectionWrite => ({
  kind: TASK_SECTION_WRITE.CREATE,
  id,
  workspaceId,
  title,
});

const place = (taskId: string, sectionId: string | null, position?: string): TaskSectionWrite => ({
  kind: TASK_SECTION_WRITE.PLACE,
  taskId,
  sectionId,
  ...(position === undefined ? undefined : { position }),
});

/** A Manager the member started in the workspace, on no task; its id. */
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

it.layer(getTestDB())("an account's task sections", (it) => {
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
      assert.deepEqual(yield* listTaskSections(charles), {
        sections: [],
        entries: [],
        agentEntries: [],
      });
      assert.equal(yield* refused(charles, place(first, id)), true);
      assert.equal(
        yield* refused(charles, { kind: TASK_SECTION_WRITE.MOVE, id, position: "a1" }),
        true,
      );
      yield* written(charles, { kind: TASK_SECTION_WRITE.DELETE, id });
      assert.equal((yield* listTaskSections(dean)).sections.length, 1);
    }),
  );

  it.effect("deleting a section puts its tasks back and deletes none of them", () =>
    Effect.gen(function* () {
      const { dean, workspace, first, second } = yield* openSharedWorkspace;
      const id = randomUUID();
      yield* written(dean, create(workspace, "Launch", id));
      yield* written(dean, place(first, id));
      yield* written(dean, place(second, id));

      const answer = yield* written(dean, { kind: TASK_SECTION_WRITE.DELETE, id });

      assert.deepEqual(answer, { sections: [], entries: [], agentEntries: [] });
      assert.equal(Option.isSome(yield* updateTask(dean, first, { name: "Invites" })), true);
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

        assert.ok(Option.isNone(yield* deleteTaskSectionIn(dean, elsewhere, id)));
        assert.ok(Option.isNone(yield* deleteTaskSectionIn(charles, workspace, id)));
        const deleted = yield* deleteTaskSectionIn(dean, workspace, id);
        assert.deepEqual(
          Option.map(deleted, ({ section, returnedTasks }) => [
            section.id,
            section.title,
            returnedTasks,
          ]),
          Option.some([id, "Launch", 2]),
        );
        assert.ok(
          Option.isNone(yield* deleteTaskSectionIn(dean, workspace, id)),
          "a second delete takes nothing",
        );
        assert.deepEqual(yield* listTaskSections(dean), {
          sections: [],
          entries: [],
          agentEntries: [],
        });
      }),
  );

  it.effect("a section is made only in a workspace its maker is a member of", () =>
    Effect.gen(function* () {
      const { workspace } = yield* openSharedWorkspace;
      const outsider = yield* openAccount;

      assert.equal(yield* refused(outsider, create(workspace, "Not mine")), true);
      assert.deepEqual(yield* listTaskSections(outsider), {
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
        const outsider = yield* openAccount;
        const manager = yield* openManager(dean, workspace);
        const deans = randomUUID();
        const charless = randomUUID();
        yield* written(dean, create(workspace, "Launch", deans));
        yield* written(charles, create(workspace, "Mine", charless));
        const addedAt = yield* Clock.currentTimeMillis;

        const answer = yield* written(dean, placeAgent(manager, deans));

        assert.deepEqual(answer.agentEntries, [{ agentId: manager, sectionId: deans, addedAt }]);
        assert.deepEqual((yield* listTaskSections(charles)).agentEntries, []);
        assert.equal(yield* refused(charles, placeAgent(manager, deans)), true);
        assert.equal(yield* refused(outsider, placeAgent(manager, deans)), true);
        // Charles keeps the same Manager in a section of his own, which leaves Dean's entry as it stands.
        yield* written(charles, placeAgent(manager, charless));
        assert.deepEqual((yield* listTaskSections(dean)).agentEntries, answer.agentEntries);
      }),
  );
});
