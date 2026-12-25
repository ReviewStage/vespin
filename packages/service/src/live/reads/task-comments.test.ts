import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import type { LiveStatement } from "@repo/database/core/live-statement";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { createAgent } from "@repo/database/models/agent-store";
import type { DescriptionCommentWriterRef } from "@repo/database/models/comment-thread-rows";
import {
  DESCRIPTION_COMMENT_OUTCOME,
  type DescriptionCommentOutcome,
} from "@repo/database/models/comment-thread-writes";
import { readDescriptionCommentThreads } from "@repo/database/models/description-comments";
import { writePage } from "@repo/database/models/task-pages";
import { saveDescriptionText } from "@repo/database/models/task-store";
import { user } from "@repo/database/schemas/auth";
import { task } from "@repo/database/schemas/task";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { taskSync } from "@repo/database/sync/tables";
import { createTask, getTestDB, joinWorkspace, openWorkspace } from "@repo/database/testing";
import { AGENT_ATTACHMENT_TYPE } from "@repo/features/agent-wire";
import { TASK_COMMENTS_READ, threadsOfLiveRows } from "@repo/features/description-comment-live";
import {
  DESCRIPTION_COMMENT_ACTION,
  DESCRIPTION_COMMENT_ACTOR,
  DESCRIPTION_COMMENT_SCOPE,
  type DescriptionCommentThread,
} from "@repo/features/description-comment-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { PAGE_SHOWER, taskPageOwner } from "@repo/features/page-wire";
import { eq } from "drizzle-orm";
import { Duration, Effect, Layer, Option, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import type { SyncMoved } from "../../sync/live-query.js";
import {
  actOnDescriptionCommentThread,
  startDescriptionCommentThread,
} from "../../tasks/description-comment-writes.js";
import { memoryBlobStore } from "../../testing/blob-store-fake.js";
import { taskCommentsRead } from "./task-comments.js";

interface TaskCommentsSubject {
  readonly taskId: string;
  readonly pageId?: string;
  readonly mediaId?: string;
}

const DESCRIPTION_TEXT =
  "## Goal\n\nAn admin invites a teammate by email, and the invite lands as a single-use link that expires in seven days.\n";

const openAccount = (name: string) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const id = `user-${randomUUID()}`;
    yield* db.insert(user).values({ id, name, email: `${id}@app.test` });

    return id;
  });

const member = (userId: string): DescriptionCommentWriterRef => ({
  actor: DESCRIPTION_COMMENT_ACTOR.MEMBER,
  userId,
});

function threadOf(outcome: DescriptionCommentOutcome): DescriptionCommentThread {
  assert.ok(
    outcome.status === DESCRIPTION_COMMENT_OUTCOME.DONE && "thread" in outcome.answer,
    JSON.stringify(outcome),
  );

  return outcome.answer.thread;
}

const runLive = (statement: LiveStatement) =>
  Effect.flatMap(SqlClient.SqlClient, (sql) => sql.unsafe(statement.sql, [...statement.params]));

const liveThreadsOf = (reader: string, subject: TaskCommentsSubject) =>
  Effect.gen(function* () {
    const statements = Option.getOrThrow(
      taskCommentsRead.statements({
        userId: reader,
        id: subject.taskId,
        page: subject.pageId ?? "",
        media: subject.mediaId ?? "",
      }),
    );

    const rows = yield* Schema.decodeUnknownEffect(TASK_COMMENTS_READ.rows)({
      threads: yield* runLive(statements.threads),
      entries: yield* runLive(statements.entries),
      files: yield* runLive(statements.files),
    });

    return threadsOfLiveRows(rows);
  });

const blobs = memoryBlobStore();

it.layer(Layer.merge(getTestDB(), blobs.layer))("a task's comments followed live", (it) => {
  it.effect(
    "answers what readDescriptionCommentThreads answers for a description and for a page as threads are started, replied to, resolved, edited and deleted, files among them, and nothing to a stranger",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount("Dean Stratakos");
        const teammate = yield* openAccount("Charles Pan");
        const stranger = yield* openAccount("Someone Else");
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, teammate);

        const { id: taskId } = yield* createTask(owner, {
          organizationId: workspace,
          name: "Invites",
        });

        yield* saveDescriptionText(yield* memberDb(owner), taskId, DESCRIPTION_TEXT);

        const agent = yield* createAgent(owner, {
          taskId,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          descriptionSnapshot: "# Invites",
          prompt: null,
          repository: "acme/relay",
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        const agentId = Option.getOrThrow(agent).agent.id;

        const page = (write: { readonly pageId?: string; readonly html: string }) =>
          Effect.map(
            writePage(
              owner,
              taskPageOwner(taskId),
              { title: "Invite funnel", ...write },
              { kind: PAGE_SHOWER.AGENT, agentId },
            ),
            Option.getOrThrow,
          );

        const shown = yield* page({ html: "<h1>Invites</h1><p>12 sent</p>" });
        const mediaId = randomUUID();
        const onPlan = { taskId };
        const onPage = { taskId, pageId: shown.id };
        const onMedia = { taskId, mediaId };

        const agrees = (subject: TaskCommentsSubject) =>
          Effect.gen(function* () {
            const held = Option.getOrThrow(
              yield* readDescriptionCommentThreads(
                yield* memberDb(owner),
                taskId,
                subject.pageId !== undefined
                  ? { pageId: subject.pageId }
                  : subject.mediaId !== undefined
                    ? { mediaId: subject.mediaId }
                    : undefined,
              ),
            );

            assert.deepEqual(yield* liveThreadsOf(owner, subject), held);

            return held;
          });

        const later = TestClock.adjust(Duration.minutes(1));

        assert.deepEqual(yield* agrees(onPlan), []);
        assert.deepEqual(yield* agrees(onPage), []);
        assert.deepEqual(yield* agrees(onMedia), []);

        const from = DESCRIPTION_TEXT.indexOf("seven days");

        const started = threadOf(
          yield* startDescriptionCommentThread(member(teammate), taskId, {
            clientKey: randomUUID(),
            scope: DESCRIPTION_COMMENT_SCOPE.WORDS,
            quote: "seven days",
            anchor: { from, to: from + "seven days".length },
            text: DESCRIPTION_TEXT,
            words: "See the attached.",
            attachments: [
              {
                name: "expiry.txt",
                mediaType: AGENT_ATTACHMENT_TYPE.TEXT,
                data: Buffer.from("expiry: 7 days\n").toString("base64"),
              },
              {
                name: "flow.pdf",
                mediaType: AGENT_ATTACHMENT_TYPE.PDF,
                data: Buffer.from("%PDF-1.4\n").toString("base64"),
              },
            ],
          }),
        );

        const onElement = threadOf(
          yield* startDescriptionCommentThread(member(teammate), taskId, {
            clientKey: randomUUID(),
            page: { id: shown.id, version: 1 },
            element: { path: "body > p:nth-of-type(1)", quote: "12 sent", section: "Invites" },
            words: "Is this a week's worth?",
          }),
        );

        yield* startDescriptionCommentThread(member(owner), taskId, {
          clientKey: randomUUID(),
          page: { id: shown.id, version: 1 },
          words: "Add a chart.",
        });
        yield* later;
        yield* page({ pageId: shown.id, html: "<h1>Invites</h1><p>14 sent</p>" });
        yield* startDescriptionCommentThread(member(owner), taskId, {
          clientKey: randomUUID(),
          page: { id: shown.id, version: 2 },
          words: "Better.",
        });

        const onImage = threadOf(
          yield* startDescriptionCommentThread(member(teammate), taskId, {
            clientKey: randomUUID(),
            media: {
              id: mediaId,
              region: { x: 0.1, y: 0.2, width: 0.3, height: 0.4 },
              timestampMs: 4_500,
            },
            quote: "demo.mp4",
            words: "Check the frame alignment here.",
          }),
        );

        yield* later;

        const reply = threadOf(
          yield* actOnDescriptionCommentThread(member(owner), taskId, started.id, {
            action: DESCRIPTION_COMMENT_ACTION.REPLY,
            clientKey: randomUUID(),
            words: "No files here.",
          }),
        ).entries.at(-1);

        yield* actOnDescriptionCommentThread(
          { actor: DESCRIPTION_COMMENT_ACTOR.AGENT, userId: owner, agentId },
          taskId,
          started.id,
          {
            action: DESCRIPTION_COMMENT_ACTION.REPLY,
            clientKey: randomUUID(),
            words: "Seven it is.",
          },
        );
        yield* actOnDescriptionCommentThread(member(owner), taskId, started.id, {
          action: DESCRIPTION_COMMENT_ACTION.ASK,
          clientKey: randomUUID(),
          to: { actor: DESCRIPTION_COMMENT_ACTOR.AGENT, agentId },
        });
        yield* actOnDescriptionCommentThread(member(teammate), taskId, onElement.id, {
          action: DESCRIPTION_COMMENT_ACTION.RESOLVE,
        });
        const written = yield* agrees(onPlan);
        assert.equal(written.length, 1);
        assert.equal(written[0]?.entries[0]?.files?.length, 2);
        assert.equal((yield* agrees(onPage)).length, 3);
        const mediaThreads = yield* agrees(onMedia);
        assert.equal(mediaThreads.length, 1);
        assert.deepEqual(mediaThreads[0]?.media, {
          id: mediaId,
          region: { x: 0.1, y: 0.2, width: 0.3, height: 0.4 },
          timestampMs: 4_500,
        });

        yield* later;
        assert.ok(reply !== undefined);
        yield* actOnDescriptionCommentThread(member(owner), taskId, started.id, {
          action: DESCRIPTION_COMMENT_ACTION.EDIT,
          entry: reply.id,
          words: "Still no files.",
        });
        yield* actOnDescriptionCommentThread(member(owner), taskId, started.id, {
          action: DESCRIPTION_COMMENT_ACTION.RESOLVE,
        });
        yield* actOnDescriptionCommentThread(member(owner), taskId, started.id, {
          action: DESCRIPTION_COMMENT_ACTION.REOPEN,
        });
        yield* actOnDescriptionCommentThread(member(owner), taskId, started.id, {
          action: DESCRIPTION_COMMENT_ACTION.DELETE,
          entry: reply.id,
        });
        yield* actOnDescriptionCommentThread(member(teammate), taskId, onElement.id, {
          action: DESCRIPTION_COMMENT_ACTION.DELETE_THREAD,
        });
        yield* actOnDescriptionCommentThread(member(owner), taskId, onImage.id, {
          action: DESCRIPTION_COMMENT_ACTION.RESOLVE,
        });
        assert.equal((yield* agrees(onPlan))[0]?.entries.length, 5);
        assert.equal((yield* agrees(onPage)).length, 2);
        assert.equal((yield* agrees(onMedia)).length, 1);

        assert.deepEqual(yield* liveThreadsOf(stranger, onPlan), []);
        assert.deepEqual(yield* liveThreadsOf(stranger, onPage), []);
        assert.deepEqual(yield* liveThreadsOf(stranger, onMedia), []);
      }),
  );

  it.effect(
    "answers a delta reader whole where the task moved and shut it out, and never where the reader still reaches it or the task did not move",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount("Dean Stratakos");
        const teammate = yield* openAccount("Charles Pan");
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, teammate);

        const { id: taskId } = yield* createTask(owner, {
          organizationId: workspace,
          name: "Invites",
        });

        const db = yield* Database;
        yield* db
          .update(task)
          .set({ githubAccess: GITHUB_ACCESS.TOKEN })
          .where(eq(task.id, taskId));

        const movedTasks = (ids: readonly string[]): SyncMoved => ({
          keys: (table) => (table === taskSync ? ids : []),
          topics: () => [],
          named: () => [],
        });

        const lost = (reader: string, moved: SyncMoved) =>
          Effect.gen(function* () {
            const statement = taskCommentsRead.delta?.lost?.(
              { userId: reader, id: taskId, page: "", media: "" },
              moved,
            );

            if (statement === undefined) return false;

            return (yield* runLive(Option.getOrThrow(statement))).length > 0;
          });

        assert.equal(yield* lost(teammate, movedTasks([taskId])), true);
        assert.equal(yield* lost(owner, movedTasks([taskId])), false);
        assert.equal(yield* lost(teammate, movedTasks([])), false);
      }),
  );
});
