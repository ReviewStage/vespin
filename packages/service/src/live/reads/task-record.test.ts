import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import type { LiveStatement } from "@repo/database/core/live-statement";
import { Database, type DatabaseServices } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { writePage } from "@repo/database/models/task-pages";
import { readTaskDescription, saveDescriptionText } from "@repo/database/models/task-store";
import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import {
  getTestDB,
  joinWorkspace,
  openChiefOfStaff,
  openTaskAgent,
  openWorkspace,
  startTask,
  updateTask,
} from "@repo/database/testing";
import { PAGE_SHOWER, taskPageOwner } from "@repo/features/page-wire";
import { TASK_RECORD_READ, type TaskRecordLiveRows } from "@repo/features/task-record-live";
import { DESCRIPTION_ACTOR, UNKNOWN_AGENT_LABEL } from "@repo/features/task-wire";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import { Duration, Effect, Layer, Option, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { saveNotes } from "../../tasks/description-notes.js";
import { createTaskAsked } from "../../tasks/task-create-relation.js";
import { GITHUB_APP_WITH_TOKENS, overNoGitHub } from "../../testing/github-app-fake.js";
import { added } from "../../testing/task-contents.js";
import { taskPagesServed } from "./pages.js";
import { taskRecordRead } from "./task-record.js";

const PARTS = ["description", "pages", "code"] as const;

type Part = (typeof PARTS)[number];

const HELD_PARTS = ["description", "pages"] as const;

const openUser = Effect.gen(function* () {
  const db = yield* Database;
  const userId = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });

  return userId;
});

const runLive = (statement: LiveStatement) =>
  Effect.flatMap(SqlClient.SqlClient, (sql) => sql.unsafe(statement.sql, [...statement.params]));

const liveRecordOf = (reader: string, taskId: string) =>
  Effect.gen(function* () {
    const statements = Option.getOrThrow(taskRecordRead.statements({ userId: reader, id: taskId }));

    return yield* Schema.decodeUnknownEffect(TASK_RECORD_READ.rows)({
      description: yield* runLive(statements.description),
      pages: yield* runLive(statements.pages),
      calls: yield* runLive(statements.calls),
      code: yield* runLive(statements.code),
    });
  });

const heldRecordOf = (reader: string, taskId: string) =>
  Effect.gen(function* () {
    return {
      description: yield* readTaskDescription(yield* memberDb(reader), taskId),
      pages: yield* taskPagesServed.read({ userId: reader, input: taskId }),
    };
  });

type HeldRecord = Effect.Success<ReturnType<typeof heldRecordOf>>;

function describedOf(held: HeldRecord) {
  const opened = Option.getOrThrow(held.description);
  const { fileTypes, agentEdits, lastEdit, sectionEdits } = opened;

  const edits = Object.fromEntries(
    Object.entries({ fileTypes, agentEdits, lastEdit, sectionEdits }).filter(
      ([, value]) => value !== undefined,
    ),
  );

  return { taskId: opened.id, savedAt: opened.updatedAt, body: opened.description.body, edits };
}

function movedParts(before: TaskRecordLiveRows, after: TaskRecordLiveRows): readonly Part[] {
  return PARTS.filter((part) => JSON.stringify(before[part]) !== JSON.stringify(after[part]));
}

function movedHeld(before: HeldRecord, after: HeldRecord): readonly Part[] {
  return HELD_PARTS.filter((part) => JSON.stringify(before[part]) !== JSON.stringify(after[part]));
}

function heldOf(expected: readonly Part[]): readonly Part[] {
  return expected.filter((part) => part !== "code");
}

it.layer(getTestDB())("a task's record followed live", (it) => {
  it.effect(
    "each part moves exactly when its held read would answer something new, as a page is shown; and a stranger reads no rows",
    () =>
      Effect.gen(function* () {
        const owner = yield* openUser;
        const stranger = yield* openUser;
        const task = yield* startTask(owner, { name: "Teammate invitations" });
        const other = yield* startTask(owner, { name: "Billing" });

        let live = yield* liveRecordOf(owner, task.id);
        let held = yield* heldRecordOf(owner, task.id);

        const step = (
          expected: readonly Part[],
          write: Effect.Effect<unknown, unknown, DatabaseServices>,
        ) =>
          Effect.gen(function* () {
            yield* Effect.orDie(write);
            const nextLive = yield* liveRecordOf(owner, task.id);
            const nextHeld = yield* heldRecordOf(owner, task.id);
            assert.deepEqual(movedHeld(held, nextHeld), heldOf(expected), "the held reads moved");
            assert.deepEqual(movedParts(live, nextLive), expected, "the live marks moved");
            live = nextLive;
            held = nextHeld;
          });

        assert.deepEqual(live, {
          description: [describedOf(held)],
          pages: [],
          calls: [],
          code: [],
        });

        const shower = {
          kind: PAGE_SHOWER.AGENT,
          agentId: yield* openTaskAgent(owner, task.workspaceId, task.id),
        } as const;

        const otherShower = {
          kind: PAGE_SHOWER.AGENT,
          agentId: yield* openTaskAgent(owner, other.workspaceId, other.id),
        } as const;

        const shown = Option.getOrThrow(
          yield* writePage(
            owner,
            taskPageOwner(task.id),
            { title: "Invite funnel", html: "<p>One</p>" },
            shower,
          ),
        );

        live = yield* liveRecordOf(owner, task.id);
        held = yield* heldRecordOf(owner, task.id);
        assert.deepEqual(live.pages, [{ pageId: shown.id, version: 1 }]);
        yield* step(
          ["pages"],
          writePage(
            owner,
            taskPageOwner(task.id),
            { pageId: shown.id, title: "Invite funnel", html: "<p>Two</p>" },
            shower,
          ),
        );

        yield* step(
          [],
          writePage(
            owner,
            taskPageOwner(other.id),
            { title: "Billing funnel", html: "<p>One</p>" },
            otherShower,
          ),
        );
        assert.deepEqual(yield* liveRecordOf(stranger, task.id), {
          description: [],
          pages: [],
          calls: [],
          code: [],
        });
      }),
  );

  it.effect(
    "the description moves for a teammate as anyone saves its text, carrying the open document as last saved, and not as it is renamed; a stranger reads none",
    () =>
      Effect.gen(function* () {
        const owner = yield* openUser;
        const teammate = yield* openUser;
        const stranger = yield* openUser;
        const task = yield* startTask(owner, { name: "Teammate invitations" });
        yield* joinWorkspace(task.workspaceId, teammate);

        let live = yield* liveRecordOf(teammate, task.id);

        const step = (
          expected: readonly Part[],
          write: Effect.Effect<unknown, unknown, DatabaseServices>,
        ) =>
          Effect.gen(function* () {
            yield* TestClock.adjust(Duration.seconds(1));
            yield* Effect.orDie(write);
            const nextLive = yield* liveRecordOf(teammate, task.id);
            const nextHeld = yield* heldRecordOf(teammate, task.id);
            assert.deepEqual(movedParts(live, nextLive), expected, "the live marks moved");
            assert.deepEqual(
              nextLive.description,
              [describedOf(nextHeld)],
              "the description is the open document as last saved",
            );
            live = nextLive;
          });

        yield* step(
          ["description"],
          saveDescriptionText(yield* memberDb(owner), task.id, "## Invites\n\nThey expire."),
        );
        yield* step(
          ["description"],
          saveDescriptionText(yield* memberDb(teammate), task.id, "## Invites\n\nA week."),
        );
        yield* step([], updateTask(owner, task.id, { name: "Invitations" }));
        assert.deepEqual((yield* liveRecordOf(stranger, task.id)).description, []);
      }),
  );

  it.effect(
    "a task created with text answers no edits until its first full read, which fills them with its first revision",
    () =>
      Effect.gen(function* () {
        const owner = yield* openUser;
        const organizationId = yield* openWorkspace(owner);

        const created = yield* createTaskAsked(yield* memberDb(owner), {
          name: "Teammate invitations",
          organizationId,
          text: "## Invites\n\nThey expire.",
          relations: [],
          writer: { actor: DESCRIPTION_ACTOR.DEVELOPER },
        });

        const taskId = created.task.task.id;
        const [before] = (yield* liveRecordOf(owner, taskId)).description;
        assert.equal(before?.edits, null);

        const held = yield* heldRecordOf(owner, taskId);
        assert.ok(Option.getOrThrow(held.description).lastEdit !== undefined);
        assert.deepEqual((yield* liveRecordOf(owner, taskId)).description, [describedOf(held)]);
      }).pipe(
        Effect.provide(
          Layer.merge(
            overNoGitHub(GITHUB_APP_WITH_TOKENS),
            fakeHttpClientLayer(() => {
              throw new Error("this test reaches no GitHub");
            }),
          ),
        ),
      ),
  );

  it.effect(
    "names the agents behind an edit only to a member who can open them, whoever read the task first",
    () =>
      Effect.gen(function* () {
        const owner = yield* openUser;
        const teammate = yield* openUser;
        const task = yield* startTask(owner, { name: "Teammate invitations" });
        yield* joinWorkspace(task.workspaceId, teammate);

        const chief = yield* openChiefOfStaff(owner, task.workspaceId);
        const coder = yield* openTaskAgent(owner, task.workspaceId, task.id);

        for (const [agentId, title] of [
          [chief.id, "Runway plan"],
          [coder, "Invite links"],
        ] as const) {
          yield* Database.use((db) =>
            db.update(agentTable).set({ title }).where(eq(agentTable.id, agentId)),
          );
        }

        const save = (agentId: string, heading: string) =>
          Effect.andThen(
            TestClock.adjust(Duration.hours(1)),
            saveNotes({ userId: owner, taskId: task.id }, [added(heading, "Links expire.")], {
              actor: DESCRIPTION_ACTOR.AGENT,
              agentId,
            }),
          );

        yield* save(coder, "Context");
        yield* save(chief.id, "Hard parts");

        const labelsRead = (reader: string) =>
          Effect.gen(function* () {
            const held = yield* heldRecordOf(reader, task.id);
            const live = (yield* liveRecordOf(reader, task.id)).description;
            assert.deepEqual(live, [describedOf(held)], "the live row is the open document");
            const { agentEdits, lastEdit, sectionEdits } = Option.getOrThrow(held.description);

            return {
              agents: agentEdits?.map(({ label }) => label),
              last: lastEdit?.label,
              sections: sectionEdits?.map(({ label }) => label),
            };
          });

        const named = {
          agents: ["Invite links", "Runway plan"],
          last: "Runway plan",
          sections: ["Invite links", "Runway plan"],
        };

        const unnamed = {
          agents: ["Invite links", UNKNOWN_AGENT_LABEL],
          last: UNKNOWN_AGENT_LABEL,
          sections: ["Invite links", UNKNOWN_AGENT_LABEL],
        };

        assert.deepEqual(yield* labelsRead(owner), named);
        assert.deepEqual(yield* labelsRead(teammate), unnamed);
        assert.deepEqual(yield* labelsRead(owner), named);
      }),
  );
});
