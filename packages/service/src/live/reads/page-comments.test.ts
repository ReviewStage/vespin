import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import type { DescriptionCommentWriterRef } from "@repo/database/models/comment-thread-rows";
import { DESCRIPTION_COMMENT_OUTCOME } from "@repo/database/models/comment-thread-writes";
import { actOnCommentThread } from "@repo/database/models/comment-threads";
import {
  readPageCommentThreads,
  startPageCommentThread,
} from "@repo/database/models/page-comments";
import { writePage } from "@repo/database/models/task-pages";
import { task } from "@repo/database/schemas/task";
import { TOPIC } from "@repo/database/sync/notification";
import { descriptionCommentReactionSync, taskSync } from "@repo/database/sync/tables";
import {
  createTask,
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
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import {
  agentPageOwner,
  PAGE_SHOWER,
  type PageOwner,
  taskPageOwner,
} from "@repo/features/page-wire";
import { eq } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import type { SyncMoved } from "../../sync/live-query.js";
import { runLive } from "../../testing/live-statement.js";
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
          [onPage, [TOPIC.ACCOUNT, teammate], [TOPIC.ACCOUNT_INBOX, teammate]],
        );

        yield* expectTopicsFire(
          actOnCommentThread(member(owner), threadId, {
            action: DESCRIPTION_COMMENT_ACTION.REPLY,
            clientKey: randomUUID(),
            words: "One per region.",
          }),
          [onPage, [TOPIC.ACCOUNT, owner], [TOPIC.ACCOUNT_INBOX, owner]],
        );
        yield* startedOn(owner, other, "Another page.");

        const [first] = Option.getOrThrow(
          yield* readPageCommentThreads(yield* memberDb(owner), page),
        );

        const entry = first?.entries[0]?.id ?? "";

        for (const reacted of [true, false, true]) {
          yield* expectTopicsFire(
            actOnCommentThread(member(owner), threadId, {
              action: DESCRIPTION_COMMENT_ACTION.REACT,
              entry,
              kind: "eyes",
              emoji: "👀",
              reacted,
            }),
            [onPage],
          );
        }

        const reactedOnly: SyncMoved = {
          keys: (table) => (table === descriptionCommentReactionSync ? [entry] : []),
          topics: () => [],
          named: () => [],
        };

        const moved = Option.getOrThrow(
          pageCommentsRead.delta?.statements({ userId: teammate, id: page }, reactedOnly) ??
            Option.none(),
        );

        expect(yield* runLive(moved.entries)).toEqual([
          expect.objectContaining({
            id: entry,
            reactions: [expect.objectContaining({ kind: "eyes", emoji: "👀" })],
          }),
        ]);

        expect(yield* pageCommentsRead.topics({ userId: teammate, id: page })).toEqual(
          expect.arrayContaining([
            onPage,
            [TOPIC.ACCOUNT, teammate],
            [TOPIC.ACCOUNT_INBOX, teammate],
            [TOPIC.AGENT, manager.id],
          ]),
        );
        expect(yield* liveThreadsOf(teammate, page)).toEqual(
          Option.getOrThrow(yield* readPageCommentThreads(yield* memberDb(teammate), page)),
        );
        expect(
          (yield* liveThreadsOf(teammate, page)).flatMap((thread) =>
            thread.entries.map((entry) => entry.words),
          ),
        ).toEqual(["Why three steps?", "One per region."]);
        expect(yield* liveThreadsOf(outsider, page)).toEqual([]);
        expect(Option.isNone(yield* readPageCommentThreads(yield* memberDb(outsider), page))).toBe(
          true,
        );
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
        Option.getOrThrow(yield* readPageCommentThreads(yield* memberDb(owner), page)),
      );
      expect((yield* liveThreadsOf(owner, page)).length).toBe(1);
      expect(yield* liveThreadsOf(outsider, page)).toEqual([]);
    }),
  );

  it.effect(
    "a task's page is lost whole to a teammate once its task turns token-only, and kept by whoever still reaches it",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const teammate = yield* openAccount;
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, teammate);
        const manager = yield* openManagerAgent(owner, workspace);

        const { id: taskId } = yield* createTask(owner, {
          organizationId: workspace,
          name: "Invites",
          repository: "acme/relay",
        });

        const page = yield* showPage(owner, taskPageOwner(taskId), manager.id);
        yield* startedOn(owner, page, "On the task.");
        expect((yield* liveThreadsOf(teammate, page)).length).toBe(1);

        const db = yield* Database;
        yield* db
          .update(task)
          .set({ githubAccess: GITHUB_ACCESS.TOKEN })
          .where(eq(task.id, taskId));

        const moved: SyncMoved = {
          keys: (table) => (table === taskSync ? [taskId] : []),
          topics: () => [],
          named: () => [],
        };

        const lostTo = (userId: string) =>
          Effect.gen(function* () {
            const statement = pageCommentsRead.delta?.lost?.({ userId, id: page }, moved);

            if (statement === undefined || Option.isNone(statement)) return 0;

            return (yield* runLive(statement.value)).length;
          });

        expect(yield* liveThreadsOf(teammate, page)).toEqual([]);
        expect(yield* lostTo(teammate)).toBe(1);
        expect(yield* lostTo(owner)).toBe(0);
      }),
  );
});
