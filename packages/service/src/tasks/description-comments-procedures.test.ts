import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { DESCRIPTION_COMMENT_OUTCOME } from "@repo/database/models/comment-thread-writes";
import { startDescriptionCommentThread } from "@repo/database/models/description-comments";
import { saveDescriptionText } from "@repo/database/models/task-store";
import {
  createTask,
  getTestDB,
  joinWorkspace,
  leaveWorkspace,
  openAccount,
  openWorkspace,
} from "@repo/database/testing";
import {
  DESCRIPTION_COMMENT_ACTION,
  DESCRIPTION_COMMENT_ACTOR,
  DESCRIPTION_COMMENT_REFUSAL,
  DESCRIPTION_COMMENT_SCOPE,
  type DescriptionCommentActionRequest,
  type DescriptionCommentStart,
  descriptionCommentMediaCountsAnswerSchema,
  descriptionCommentsAnswerSchema,
  descriptionCommentThreadAnswerSchema,
} from "@repo/features/description-comment-wire";
import { unparsedWire } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { Clock, Context, Duration, Effect, Layer, Queue, Result } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import type { WebServices } from "../runtime.js";
import { syncHub } from "../sync/hub.js";
import { Sync, type SyncService } from "../sync/watch.js";
import { sessionOfBearer } from "../testing/bearer-session.js";
import { announcingClock, driven } from "../testing/clock-driven.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
import { descriptionCommentsProcedures } from "./description-comments-procedures.js";

const ORIGIN = "https://app.test";

const COALESCE = Duration.millis(100);

const DESCRIPTION_TEXT = "## Goal\n\nAn admin invites a teammate by email.\n";

const WORDS = "An admin invites a teammate by email.";

const openSharedDescription = Effect.gen(function* () {
  const owner = yield* openAccount;
  const teammate = yield* openAccount;
  const workspace = yield* openWorkspace(owner);
  yield* joinWorkspace(workspace, teammate);
  const { id: taskId } = yield* createTask(owner, { organizationId: workspace, name: "Invites" });
  yield* saveDescriptionText(yield* memberDb(owner), taskId, DESCRIPTION_TEXT);

  return { owner, teammate, workspace, taskId };
});

const started = (userId: string, taskId: string) =>
  Effect.gen(function* () {
    const from = DESCRIPTION_TEXT.indexOf(WORDS);

    const outcome = yield* startDescriptionCommentThread(
      { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId },
      taskId,
      {
        clientKey: randomUUID(),
        scope: DESCRIPTION_COMMENT_SCOPE.WORDS,
        quote: WORDS,
        anchor: { from, to: from + WORDS.length },
        text: DESCRIPTION_TEXT,
        words: "Is this in v1?",
      },
    );

    if (outcome.status !== DESCRIPTION_COMMENT_OUTCOME.DONE || !("thread" in outcome.answer)) {
      return assert.fail("the thread was not started");
    }

    return outcome.answer.thread.id;
  });

const onHub = Effect.gen(function* () {
  const { clock, asleep } = yield* announcingClock;
  const looking = yield* Queue.unbounded<void>();
  const hub = Context.get(yield* Layer.build(syncHub), Sync);

  const announcing: SyncService = {
    watch: (topics, fallback) =>
      Effect.map(hub.watch(topics, fallback), (watch) => ({
        ...watch,
        next: Effect.andThen(Queue.offer(looking, undefined), watch.next),
      })),
  };

  const services = Layer.mergeAll(
    Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
    Layer.succeed(Database, yield* Database),
    Layer.succeed(Clock.Clock, clock),
    Layer.succeed(Sync, announcing),
  );

  // SAFETY: the read yields the database, the clock, and the hub alone, which is all a test provides of the web runtime's services.
  const context = (yield* Effect.context<SqlClient.SqlClient>().pipe(
    Effect.provide(services),
  )) as Context.Context<WebServices>;

  const handle = hostedFetchAsClient({
    descriptionComments: descriptionCommentsProcedures({
      resolveUserId: sessionOfBearer,
    }),
  });

  const read = (
    userId: string,
    taskId: string,
    after?: string,
    query?: { readonly page?: string; readonly media?: string },
  ) =>
    Effect.gen(function* () {
      const url = new URL(`/api/tasks/${taskId}/comments`, ORIGIN);

      if (after !== undefined) url.searchParams.set("after", after);

      if (query?.page !== undefined) url.searchParams.set("page", query.page);

      if (query?.media !== undefined) url.searchParams.set("media", query.media);

      const response = yield* Effect.promise(() =>
        handle(new Request(url, { headers: { authorization: `Bearer ${userId}` } }), context),
      );

      return { status: response.status, body: yield* Effect.promise(() => response.text()) };
    });

  const mediaCounts = (userId: string, taskId: string) =>
    Effect.gen(function* () {
      const url = new URL(`/api/tasks/${taskId}/comments/media-counts`, ORIGIN);

      const response = yield* Effect.promise(() =>
        handle(new Request(url, { headers: { authorization: `Bearer ${userId}` } }), context),
      );

      return { status: response.status, body: yield* Effect.promise(() => response.text()) };
    });

  const post = (
    userId: string,
    path: string,
    body: DescriptionCommentStart | DescriptionCommentActionRequest,
  ) =>
    Effect.gen(function* () {
      const url = new URL(path, ORIGIN);

      const response = yield* Effect.promise(() =>
        handle(
          new Request(url, {
            method: "POST",
            headers: {
              authorization: `Bearer ${userId}`,
              "content-type": "application/json",
            },
            body: JSON.stringify(body),
          }),
          context,
        ),
      );

      return { status: response.status, body: yield* Effect.promise(() => response.text()) };
    });

  return { read, mediaCounts, post, asleep, looking: Queue.asDequeue(looking) };
});

function readIn(answered: { readonly body: string }) {
  const read = readEither(descriptionCommentsAnswerSchema)(unparsedWire(JSON.parse(answered.body)));

  if (Result.isFailure(read)) return assert.fail(answered.body);

  return read.success;
}

const heldThrough = <A, E, R>(
  hub: Effect.Success<typeof onHub>,
  reader: string,
  taskId: string,
  write: Effect.Effect<A, E, R>,
) =>
  Effect.gen(function* () {
    const { cursor: after } = readIn(yield* hub.read(reader, taskId));

    const fiber = yield* Effect.forkChild(hub.read(reader, taskId, after), {
      startImmediately: true,
    });

    yield* Queue.take(hub.looking);
    yield* Queue.clear(hub.asleep);
    const from = yield* Clock.currentTimeMillis;
    const value = yield* write;
    const answered = yield* driven({ fiber, asleep: hub.asleep }, COALESCE);
    assert.ok(
      (yield* Clock.currentTimeMillis) - from <= Duration.toMillis(COALESCE),
      "the read answered within a coalesce window of the write",
    );

    return { value, answered };
  });

it.layer(getTestDB())("a description's comments read held on Vespin Sync", (it) => {
  it.effect(
    "a member who leaves the workspace has their held read answered not found at once",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const hub = yield* onHub;
          const { owner, teammate, workspace, taskId } = yield* openSharedDescription;
          yield* started(owner, taskId);

          const left = yield* heldThrough(
            hub,
            teammate,
            taskId,
            leaveWorkspace(workspace, teammate),
          );

          assert.equal(left.answered.status, HOSTED_HTTP_STATUS.NOT_FOUND);
        }),
      ),
  );

  it.effect(
    "media comment procedures start, list, count, act, reject ambiguous subject queries, and isolate workspaces",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const hub = yield* onHub;
          const { owner, teammate, taskId } = yield* openSharedDescription;
          const outsider = yield* openAccount;
          yield* started(owner, taskId);
          const mediaId = `media-${randomUUID()}`;

          const created = yield* hub.post(teammate, `/api/tasks/${taskId}/comments`, {
            clientKey: randomUUID(),
            media: {
              id: mediaId,
              region: { x: 0.2, y: 0.3, width: 0.4, height: 0.1 },
              timestampMs: 2_500,
            },
            quote: "clip.mp4",
            words: "Check this frame.",
          });

          expect(created.status).toBe(HOSTED_HTTP_STATUS.CREATED);

          const createdAnswer = readEither(descriptionCommentThreadAnswerSchema)(
            unparsedWire(JSON.parse(created.body)),
          );

          expect(Result.isSuccess(createdAnswer)).toBe(true);

          if (Result.isFailure(createdAnswer) || !("thread" in createdAnswer.success)) {
            return assert.fail("expected thread answer");
          }

          const mediaThreadId = createdAnswer.success.thread.id;

          const descriptionRead = readIn(yield* hub.read(owner, taskId));
          expect(descriptionRead.threads).toHaveLength(1);
          expect(descriptionRead.threads[0]?.media).toBeUndefined();

          const mediaRead = readIn(yield* hub.read(owner, taskId, undefined, { media: mediaId }));
          expect(mediaRead.threads).toHaveLength(1);
          expect(mediaRead.threads[0]?.id).toBe(mediaThreadId);
          expect(mediaRead.threads[0]?.media).toEqual({
            id: mediaId,
            region: { x: 0.2, y: 0.3, width: 0.4, height: 0.1 },
            timestampMs: 2_500,
          });

          const ambiguous = yield* hub.read(owner, taskId, undefined, {
            page: randomUUID(),
            media: mediaId,
          });

          expect(ambiguous.status).toBe(HOSTED_HTTP_STATUS.BAD_REQUEST);

          const counts = yield* hub.mediaCounts(owner, taskId);
          expect(counts.status).toBe(HOSTED_HTTP_STATUS.OK);

          const countsParsed = readEither(descriptionCommentMediaCountsAnswerSchema)(
            unparsedWire(JSON.parse(counts.body)),
          );

          expect(Result.isSuccess(countsParsed) && countsParsed.success).toEqual({
            counts: { [mediaId]: { open: 1, total: 1, unread: 0 } },
          });

          const resolved = yield* hub.post(
            owner,
            `/api/tasks/${taskId}/comments/${mediaThreadId}`,
            { action: DESCRIPTION_COMMENT_ACTION.RESOLVE },
          );

          expect(resolved.status).toBe(HOSTED_HTTP_STATUS.OK);

          const countsAfterResolve = yield* hub.mediaCounts(owner, taskId);

          const parsedAfter = readEither(descriptionCommentMediaCountsAnswerSchema)(
            unparsedWire(JSON.parse(countsAfterResolve.body)),
          );

          expect(Result.isSuccess(parsedAfter) && parsedAfter.success).toEqual({
            counts: { [mediaId]: { open: 0, total: 1, unread: 0 } },
          });

          const outsiderRead = yield* hub.read(outsider, taskId, undefined, { media: mediaId });
          expect(outsiderRead.status).toBe(HOSTED_HTTP_STATUS.NOT_FOUND);

          const outsiderCounts = yield* hub.mediaCounts(outsider, taskId);
          expect(outsiderCounts.status).toBe(HOSTED_HTTP_STATUS.NOT_FOUND);
        }),
      ),
  );

  it.effect(
    "a member gives and takes back only their own reaction to a comment, and nobody outside the workspace reads or changes one",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const hub = yield* onHub;
          const { owner, teammate, taskId } = yield* openSharedDescription;
          const outsider = yield* openAccount;
          yield* started(owner, taskId);
          const [thread] = readIn(yield* hub.read(owner, taskId)).threads;
          const entry = thread?.entries[0]?.id ?? "";

          const press = (userId: string, reacted: boolean, on = entry) =>
            hub.post(userId, `/api/tasks/${taskId}/comments/${thread?.id}`, {
              action: DESCRIPTION_COMMENT_ACTION.REACT,
              entry: on,
              kind: "wave::skin-tone-6",
              reacted,
            });

          const givers = Effect.map(hub.read(owner, taskId), (answered) =>
            (readIn(answered).threads[0]?.entries[0]?.reactions ?? []).map(({ emoji, by }) => [
              emoji,
              by.userId,
            ]),
          );

          yield* press(owner, true);
          yield* TestClock.adjust(Duration.millis(1));
          yield* press(teammate, true);
          expect(yield* givers).toEqual([
            ["👋🏿", owner],
            ["👋🏿", teammate],
          ]);

          expect((yield* press(outsider, true)).status).toBe(HOSTED_HTTP_STATUS.NOT_FOUND);
          expect((yield* press(outsider, false)).status).toBe(HOSTED_HTTP_STATUS.NOT_FOUND);
          expect((yield* hub.read(outsider, taskId)).status).toBe(HOSTED_HTTP_STATUS.NOT_FOUND);
          expect(JSON.parse((yield* press(owner, true, randomUUID())).body)).toEqual({
            refused: DESCRIPTION_COMMENT_REFUSAL.NO_ENTRY,
          });

          yield* press(teammate, false);
          expect(yield* givers).toEqual([["👋🏿", owner]]);
        }),
      ),
  );
});
