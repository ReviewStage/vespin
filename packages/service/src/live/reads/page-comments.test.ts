import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import type { LiveStatement } from "@repo/database/core/live-statement";
import {
  actOnCommentThread,
  DESCRIPTION_COMMENT_OUTCOME,
  type DescriptionCommentWriterRef,
  readPageCommentThreads,
  startPageCommentThread,
} from "@repo/database/models/description-comments";
import { writePage } from "@repo/database/models/task-pages";
import { createTask } from "@repo/database/models/task-store";
import { TOPIC } from "@repo/database/sync/notification";
import {
  expectTopicsFire,
  getTestDB,
  joinWorkspace,
  openAccount,
  openManagerAgent,
  openWorkspace,
} from "@repo/database/testing";
import { PAGE_COMMENTS_READ, threadsOfLiveRows } from "@repo/features/description-comment-live";
import {
  DESCRIPTION_COMMENT_ACTION,
  DESCRIPTION_COMMENT_ACTOR,
} from "@repo/features/description-comment-wire";
import {
  agentPageOwner,
  PAGE_SHOWER,
  type PageOwner,
  taskPageOwner,
} from "@repo/features/page-wire";
import { Effect, Option, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { pageCommentsRead } from "./page-comments.js";

const member = (userId: string): DescriptionCommentWriterRef => ({
  actor: DESCRIPTION_COMMENT_ACTOR.MEMBER,
  userId,
});

const showPage = (userId: string, home: PageOwner, agentId: string) =>
  Effect.map(
    writePage(
      userId,
      home,
      { title: "Rollout", html: "<h1>Rollout</h1><p>Ship it in three steps.</p>" },
      { kind: PAGE_SHOWER.AGENT, agentId },
    ),
    (written) => Option.getOrThrow(written).id,
  );

const startedOn = (userId: string, pageId: string, words: string) =>
  Effect.map(
    startPageCommentThread(member(userId), {
      clientKey: randomUUID(),
      page: { id: pageId, version: 1 },
      words,
    }),
    (outcome) => {
      if (outcome.status !== DESCRIPTION_COMMENT_OUTCOME.DONE || !("thread" in outcome.answer)) {
        throw new Error(JSON.stringify(outcome));
      }

      return outcome.answer.thread.id;
    },
  );

const runLive = (statement: LiveStatement) =>
  Effect.flatMap(SqlClient.SqlClient, (sql) => sql.unsafe(statement.sql, [...statement.params]));

const liveThreadsOf = (userId: string, id: string) =>
  Effect.gen(function* () {
    const statements = Option.getOrThrow(pageCommentsRead.statements({ userId, id }));

    const rows = yield* Schema.decodeUnknownEffect(PAGE_COMMENTS_READ.rows)({
      threads: yield* runLive(statements.threads),
      entries: yield* runLive(statements.entries),
      files: yield* runLive(statements.files),
    });

    return threadsOfLiveRows(rows);
  });

it.layer(getTestDB())("a page's comments followed live", (it) => {
  it.effect(
    "a Manager's page's threads notify on the page and read live as the model reads them, for members of its workspace alone",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const teammate = yield* openAccount;
        const outsider = yield* openAccount;
        const workspace = yield* openWorkspace(owner);
        yield* openWorkspace(outsider);
        yield* joinWorkspace(workspace, teammate);
        const manager = yield* openManagerAgent(owner, workspace);
        const page = yield* showPage(owner, agentPageOwner(manager.id), manager.id);
        const other = yield* showPage(owner, agentPageOwner(manager.id), manager.id);
        const onPage = [TOPIC.PAGE, page] as const;

        const { value: threadId } = yield* expectTopicsFire(
          startedOn(teammate, page, "Why three steps?"),
          [onPage],
        );

        yield* expectTopicsFire(
          actOnCommentThread(member(owner), threadId, {
            action: DESCRIPTION_COMMENT_ACTION.REPLY,
            clientKey: randomUUID(),
            words: "One per region.",
          }),
          [onPage],
        );
        yield* startedOn(owner, other, "Another page.");

        expect(yield* pageCommentsRead.topics({ userId: teammate, id: page })).toEqual(
          expect.arrayContaining([onPage, [TOPIC.ACCOUNT, teammate]]),
        );
        expect(yield* liveThreadsOf(teammate, page)).toEqual(
          Option.getOrThrow(yield* readPageCommentThreads(teammate, page)),
        );
        expect(
          (yield* liveThreadsOf(teammate, page)).flatMap((thread) =>
            thread.entries.map((entry) => entry.words),
          ),
        ).toEqual(["Why three steps?", "One per region."]);
        expect(yield* liveThreadsOf(outsider, page)).toEqual([]);
        expect(Option.isNone(yield* readPageCommentThreads(outsider, page))).toBe(true);
      }),
  );

  it.effect("a task's page reads live on its task, as the model reads it", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const outsider = yield* openAccount;
      const workspace = yield* openWorkspace(owner);
      yield* openWorkspace(outsider);
      const manager = yield* openManagerAgent(owner, workspace);
      const { id: taskId } = yield* createTask(owner, { organizationId: workspace, name: "Ship" });
      const page = yield* showPage(owner, taskPageOwner(taskId), manager.id);
      yield* startedOn(owner, page, "On the task.");

      expect(yield* pageCommentsRead.topics({ userId: owner, id: page })).toEqual(
        expect.arrayContaining([
          [TOPIC.PAGE, page],
          [TOPIC.TASK, taskId],
        ]),
      );
      expect(yield* liveThreadsOf(owner, page)).toEqual(
        Option.getOrThrow(yield* readPageCommentThreads(owner, page)),
      );
      expect((yield* liveThreadsOf(owner, page)).length).toBe(1);
      expect(yield* liveThreadsOf(outsider, page)).toEqual([]);
    }),
  );
});
