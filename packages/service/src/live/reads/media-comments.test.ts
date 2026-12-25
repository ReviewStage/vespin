import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import type { LiveStatement } from "@repo/database/core/live-statement";
import { memberDb } from "@repo/database/core/scoped-db";
import { COMMENT_READS_SINCE } from "@repo/database/models/comment-thread-reads";
import type { DescriptionCommentWriterRef } from "@repo/database/models/comment-thread-rows";
import { DESCRIPTION_COMMENT_OUTCOME } from "@repo/database/models/comment-thread-writes";
import { actOnCommentThread, markCommentThread } from "@repo/database/models/comment-threads";
import { keepConversationPicture } from "@repo/database/models/conversation-pictures";
import {
  readMediaCommentCounts,
  readMediaCommentThreads,
  startMediaCommentThread,
} from "@repo/database/models/media-comments";
import { TOPIC } from "@repo/database/sync/notification";
import {
  expectTopicsFire,
  getTestDB,
  joinWorkspace,
  openAccount,
  openChiefOfStaff,
  openManagerAgent,
  openWorkspace,
  storedAttachmentOf,
} from "@repo/database/testing";
import { CONVERSATION_MEDIA_TYPE } from "@repo/features/conversation-picture-wire";
import { MEDIA_COMMENTS_READ, threadsOfLiveRows } from "@repo/features/description-comment-live";
import {
  DESCRIPTION_COMMENT_ACTION,
  DESCRIPTION_COMMENT_ACTOR,
} from "@repo/features/description-comment-wire";
import { READ_MARK } from "@repo/features/read-mark";
import { Effect, Option, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { mediaCommentsRead } from "./media-comments.js";

const member = (userId: string): DescriptionCommentWriterRef => ({
  actor: DESCRIPTION_COMMENT_ACTOR.MEMBER,
  userId,
});

const keepPicture = (userId: string, conversationId: string) =>
  Effect.map(
    keepConversationPicture(
      { userId, conversationId },
      {
        stored: storedAttachmentOf(1_000),
        sha256: randomUUID().replaceAll("-", "").repeat(2),
        contentType: CONVERSATION_MEDIA_TYPE.PNG,
        width: 1200,
        height: 720,
      },
    ),
    (kept) => Option.getOrThrow(kept).id,
  );

const startedOn = (userId: string, mediaId: string, words: string) =>
  Effect.map(
    startMediaCommentThread(member(userId), {
      clientKey: randomUUID(),
      media: { id: mediaId, timestampMs: 1_500 },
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
    const statements = Option.getOrThrow(mediaCommentsRead.statements({ userId, id }));

    const rows = yield* Schema.decodeUnknownEffect(MEDIA_COMMENTS_READ.rows)({
      threads: yield* runLive(statements.threads),
      entries: yield* runLive(statements.entries),
      files: yield* runLive(statements.files),
    });

    return threadsOfLiveRows(rows);
  });

it.layer(getTestDB())("a picture's comments followed live", (it) => {
  it.effect(
    "a Manager chat picture's threads notify on the picture and read live as the model reads them, for whoever sees the Manager alone",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const teammate = yield* openAccount;
        const outsider = yield* openAccount;
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, teammate);
        const manager = yield* openManagerAgent(owner, workspace);
        const chief = yield* openChiefOfStaff(owner, workspace);
        const picture = yield* keepPicture(owner, manager.conversationId);
        const hidden = yield* keepPicture(owner, chief.conversationId);
        const onPicture = [TOPIC.ATTACHMENT, picture] as const;

        const { value: threadId } = yield* expectTopicsFire(
          startedOn(teammate, picture, "Why is this blurry?"),
          [onPicture, [TOPIC.ACCOUNT, teammate]],
        );

        yield* expectTopicsFire(
          actOnCommentThread(member(owner), threadId, {
            action: DESCRIPTION_COMMENT_ACTION.REPLY,
            clientKey: randomUUID(),
            words: "Retaken.",
          }),
          [onPicture, [TOPIC.ACCOUNT, owner]],
        );
        yield* startedOn(owner, hidden, "Only mine.");

        expect(yield* mediaCommentsRead.topics({ userId: teammate, id: picture })).toEqual(
          expect.arrayContaining([onPicture, [TOPIC.AGENT, manager.id]]),
        );
        expect(yield* liveThreadsOf(teammate, picture)).toEqual(
          Option.getOrThrow(yield* readMediaCommentThreads(yield* memberDb(teammate), picture)),
        );
        expect(
          (yield* liveThreadsOf(teammate, picture)).flatMap((thread) =>
            thread.entries.map((entry) => entry.words),
          ),
        ).toEqual(["Why is this blurry?", "Retaken."]);
        expect(yield* liveThreadsOf(outsider, picture)).toEqual([]);
        expect(yield* liveThreadsOf(teammate, hidden)).toEqual([]);
      }),
  );

  it.effect(
    "each reader sees only their own mark on a picture's threads, and its counts hold their unread open threads",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const teammate = yield* openAccount;
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, teammate);
        const manager = yield* openManagerAgent(owner, workspace);
        const picture = yield* keepPicture(owner, manager.conversationId);
        const startedAt = COMMENT_READS_SINCE.getTime() + 60_000;
        yield* TestClock.setTime(startedAt);
        const threadId = yield* startedOn(teammate, picture, "Why is this blurry?");

        const marksOf = (userId: string) =>
          Effect.map(liveThreadsOf(userId, picture), (threads) =>
            threads.map(({ readThrough, markedUnread }) => ({ readThrough, markedUnread })),
          );

        const countOf = (userId: string) =>
          Effect.map(
            Effect.flatMap(memberDb(userId), (db) => readMediaCommentCounts(db, [picture])),
            (counts) => counts[picture],
          );

        expect(yield* marksOf(teammate)).toEqual([{ readThrough: startedAt, markedUnread: false }]);
        expect(yield* marksOf(owner)).toEqual([
          { readThrough: COMMENT_READS_SINCE.getTime(), markedUnread: false },
        ]);
        expect(yield* countOf(owner)).toEqual({ open: 1, total: 1, unread: 1 });
        expect(yield* countOf(teammate)).toEqual({ open: 1, total: 1, unread: 0 });

        yield* TestClock.adjust(60_000);
        yield* markCommentThread(yield* memberDb(owner), threadId, READ_MARK.READ);
        expect(yield* countOf(owner)).toEqual({ open: 1, total: 1, unread: 0 });

        yield* markCommentThread(yield* memberDb(teammate), threadId, READ_MARK.UNREAD);
        expect(yield* marksOf(teammate)).toEqual([{ readThrough: startedAt, markedUnread: true }]);
        expect(yield* marksOf(owner)).toEqual([
          { readThrough: startedAt + 60_000, markedUnread: false },
        ]);
        expect(yield* liveThreadsOf(teammate, picture)).toEqual(
          Option.getOrThrow(yield* readMediaCommentThreads(yield* memberDb(teammate), picture)),
        );

        yield* markCommentThread(yield* memberDb(teammate), threadId, READ_MARK.READ);
        yield* TestClock.adjust(60_000);
        yield* actOnCommentThread(member(owner), threadId, {
          action: DESCRIPTION_COMMENT_ACTION.REPLY,
          clientKey: randomUUID(),
          words: "Retaken.",
        });
        expect(yield* countOf(teammate)).toEqual({ open: 1, total: 1, unread: 1 });
        expect(yield* countOf(owner)).toEqual({ open: 1, total: 1, unread: 0 });

        yield* actOnCommentThread(member(owner), threadId, {
          action: DESCRIPTION_COMMENT_ACTION.RESOLVE,
        });
        expect(yield* countOf(teammate)).toEqual({ open: 0, total: 1, unread: 0 });
      }),
  );
});
