import { expect, it } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { shortlistItem } from "../../schemas/shortlist.js";
import { SHORTLIST_STATE, SHORTLIST_SUBJECT } from "../../shortlist-vocabulary.js";
import { TOPIC } from "../../sync/notification.js";
import {
  createTask,
  expectTopicsFire,
  getTestDB,
  joinWorkspace,
  openAccount,
  openManagerAgent,
  openTaskAgent,
  openWorkspace,
} from "../../testing/index.js";
import {
  createShortlistItem,
  listShortlist,
  readShortlistItem,
  removeShortlistItem,
  updateShortlistItem,
} from "../shortlist-store.js";

const openShortlist = Effect.gen(function* () {
  const owner = yield* openAccount;
  const teammate = yield* openAccount;
  const workspaceId = yield* openWorkspace(owner);
  yield* joinWorkspace(workspaceId, teammate);
  const manager = yield* openManagerAgent(owner, workspaceId);
  const task = yield* createTask(owner, { organizationId: workspaceId, name: "Ship" });
  const coder = yield* openTaskAgent(owner, workspaceId, task.id);

  return {
    workspaceId,
    manager,
    task,
    coder,
    db: yield* memberDb(owner),
    teammateDb: yield* memberDb(teammate),
  };
});

it.layer(getTestDB())("the Shortlist", (it) => {
  it.effect("an item is kept, edited by a teammate, filtered by Manager, and removed", () =>
    Effect.gen(function* () {
      const { workspaceId, manager, task, coder, db, teammateDb } = yield* openShortlist;
      const elsewhere = yield* openManagerAgent(db.userId, workspaceId);

      const pullRequest = {
        kind: SHORTLIST_SUBJECT.PULL_REQUEST,
        repository: "acme/api",
        number: 7,
      };

      const onAgent = { kind: SHORTLIST_SUBJECT.AGENT, agentId: coder };
      const onTask = { kind: SHORTLIST_SUBJECT.TASK, taskId: task.id };

      const { id } = Option.getOrThrow(
        yield* createShortlistItem(db, {
          workspaceId,
          title: "Launch",
          note: "By Friday",
          managerIds: [manager.id],
          links: [{ ...pullRequest, repository: "Acme/API" }, onAgent, onTask, onTask],
        }),
      );

      const [listed] = yield* listShortlist(teammateDb, workspaceId, manager.id);
      expect(listed).toMatchObject({
        id,
        workspaceId,
        title: "Launch",
        note: "By Friday",
        state: SHORTLIST_STATE.ACTIVE,
        position: null,
        managerIds: [manager.id],
      });
      expect(listed?.links.map(({ subject }) => subject)).toEqual([pullRequest, onAgent, onTask]);
      expect(yield* listShortlist(db, workspaceId, elsewhere.id)).toEqual([]);

      yield* updateShortlistItem(teammateDb, id, {
        note: null,
        state: SHORTLIST_STATE.QUEUED,
        position: "a0",
        managerIds: [elsewhere.id],
        byAgentId: elsewhere.id,
      });
      const edited = Option.getOrThrow(yield* readShortlistItem(db, id));
      expect(edited).toMatchObject({
        title: "Launch",
        note: null,
        state: SHORTLIST_STATE.QUEUED,
        position: "a0",
        managerIds: [elsewhere.id],
        links: listed?.links,
      });
      expect(yield* listShortlist(db, workspaceId, manager.id)).toEqual([]);

      const [bylines] = yield* Database.use((client) =>
        client.select().from(shortlistItem).where(eq(shortlistItem.id, id)),
      );

      expect(bylines).toMatchObject({
        createdByUserId: db.userId,
        createdByAgentId: null,
        updatedByUserId: null,
        updatedByAgentId: elsewhere.id,
      });

      expect(yield* removeShortlistItem(teammateDb, id)).toBeDefined();
      expect(yield* listShortlist(db, workspaceId)).toEqual([]);
    }),
  );

  it.effect("another workspace's member can neither read, change, nor link into it", () =>
    Effect.gen(function* () {
      const mine = yield* openShortlist;
      const theirs = yield* openShortlist;
      const { workspaceId, manager, task, coder, db } = mine;

      const { id } = Option.getOrThrow(
        yield* createShortlistItem(db, { workspaceId, title: "Launch", managerIds: [manager.id] }),
      );

      const untagged = Option.getOrThrow(
        yield* createShortlistItem(db, { workspaceId, title: "Hire" }),
      ).id;

      const before = yield* listShortlist(db, workspaceId);

      expect(yield* listShortlist(theirs.db, workspaceId)).toEqual([]);
      expect(yield* listShortlist(theirs.db, workspaceId, manager.id)).toEqual([]);
      expect(
        Option.isNone(yield* createShortlistItem(theirs.db, { workspaceId, title: "Taken" })),
      ).toBe(true);

      for (const itemId of [id, untagged]) {
        expect(Option.isNone(yield* readShortlistItem(theirs.db, itemId))).toBe(true);
        expect(
          Option.isNone(yield* updateShortlistItem(theirs.db, itemId, { title: "Taken" })),
        ).toBe(true);
        expect(yield* removeShortlistItem(theirs.db, itemId)).toBeUndefined();
      }

      for (const subjects of [
        { managerIds: [manager.id] },
        { links: [{ kind: SHORTLIST_SUBJECT.TASK, taskId: task.id }] },
        { links: [{ kind: SHORTLIST_SUBJECT.AGENT, agentId: coder }] },
      ]) {
        const refused = yield* Effect.flip(
          createShortlistItem(theirs.db, {
            workspaceId: theirs.workspaceId,
            title: "Theirs",
            ...subjects,
          }),
        );

        expect(refused._tag).toBe("ShortlistSubjectUnreached");
      }

      expect(yield* listShortlist(db, workspaceId)).toEqual(before);
      expect(yield* listShortlist(theirs.db, theirs.workspaceId)).toEqual([]);
    }),
  );

  it.effect("every write wakes the workspace", () =>
    Effect.gen(function* () {
      const { workspaceId, manager, task, db } = yield* openShortlist;
      const workspace = [[TOPIC.WORKSPACE, workspaceId]] as const;

      const made = yield* expectTopicsFire(
        createShortlistItem(db, { workspaceId, title: "Launch" }),
        workspace,
      );

      const { id } = Option.getOrThrow(made.value);
      yield* expectTopicsFire(
        updateShortlistItem(db, id, {
          managerIds: [manager.id],
          links: [{ kind: SHORTLIST_SUBJECT.TASK, taskId: task.id }],
        }),
        workspace,
      );
      yield* expectTopicsFire(removeShortlistItem(db, id), workspace);
    }),
  );
});
