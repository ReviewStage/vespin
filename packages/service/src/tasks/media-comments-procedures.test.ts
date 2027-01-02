import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { Redis } from "@repo/database/core/redis";
import { keepConversationPicture } from "@repo/database/models/conversation-pictures";
import {
  getTestDB,
  joinWorkspace,
  openAccount,
  openChiefOfStaff,
  openManagerAgent,
  openWorkspace,
  storedAttachmentOf,
} from "@repo/database/testing";
import { commentThreadPath, HOSTED_SERVICE_PATH, mediaCommentsPath } from "@repo/features";
import { AGENT_ATTACHMENT_TYPE } from "@repo/features/agent-wire";
import { CONVERSATION_MEDIA_TYPE } from "@repo/features/conversation-picture-wire";
import {
  DESCRIPTION_COMMENT_ACTION,
  DESCRIPTION_COMMENT_STATUS,
  type DescriptionCommentActionRequest,
  type DescriptionCommentMediaStart,
  type DescriptionCommentThread,
  descriptionCommentMediaCountsAnswerSchema,
  descriptionCommentThreadAnswerSchema,
  mediaCommentsAnswerSchema,
} from "@repo/features/description-comment-wire";
import { HTTP_METHOD } from "@repo/wire";
import { Clock, Effect, Layer, Option, Schema } from "effect";
import { HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { sessionOfBearer } from "../testing/bearer-session.js";
import { memoryBlobStore } from "../testing/blob-store-fake.js";
import { hostedAnswer } from "../testing/hosted-route.js";
import { COMMENT_FILE_QUERY, COMMENT_FILE_ROUTE, commentFilesApp } from "./comment-files-app.js";
import { mediaCommentsProcedures } from "./media-comments-procedures.js";

const ORIGIN = "https://app.test";

const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const seams = {
  resolveUserId: sessionOfBearer,
};

const procedures = mediaCommentsProcedures(seams);

const blobs = memoryBlobStore();

const servicesNow = Effect.gen(function* () {
  return Layer.mergeAll(
    blobs.layer,
    Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
    Layer.succeed(Redis, yield* Redis),
    Layer.succeed(Database, yield* Database),
    Layer.succeed(Clock.Clock, yield* Clock.Clock),
  );
});

type Sent =
  | DescriptionCommentMediaStart
  | DescriptionCommentActionRequest
  | { readonly ids: readonly string[] };

interface Answered {
  readonly status: number;
  readonly text: string;
}

const asked = (userId: string, method: string, path: string, body?: Sent) =>
  Effect.gen(function* () {
    const request = new Request(new URL(path, ORIGIN), {
      method,
      headers: { authorization: `Bearer ${userId}`, "content-type": "application/json" },
      ...(body === undefined ? undefined : { body: JSON.stringify(body) }),
    });

    const response = yield* hostedAnswer(
      { mediaComments: procedures },
      yield* servicesNow,
      request,
    );

    const text = yield* Effect.promise(() => response.text());

    return { status: response.status, text } satisfies Answered;
  });

const fileAsked = (userId: string, fileId: string) =>
  Effect.gen(function* () {
    const app = HttpRouter.toWebHandler(
      commentFilesApp(seams).pipe(HttpRouter.provideRequest(yield* servicesNow)),
      { disableLogger: true },
    );

    const url = new URL(COMMENT_FILE_ROUTE, ORIGIN);
    url.searchParams.set(COMMENT_FILE_QUERY, fileId);

    const response = yield* Effect.promise(() =>
      app.handler(new Request(url, { headers: { authorization: `Bearer ${userId}` } })),
    );

    yield* Effect.promise(() => app.dispose());

    return response.status;
  });

const commentsPath = mediaCommentsPath;

const threadPath = commentThreadPath;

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

const startOn = (mediaId: string, words: string): DescriptionCommentMediaStart => ({
  clientKey: randomUUID(),
  media: { id: mediaId, region: { x: 0.25, y: 0.5, width: 0, height: 0 } },
  words,
  attachments: [{ name: "crop.png", mediaType: AGENT_ATTACHMENT_TYPE.PNG, data: PNG_BASE64 }],
});

const threadIn = ({ text }: Answered): DescriptionCommentThread => {
  const read = Schema.decodeSync(Schema.fromJsonString(descriptionCommentThreadAnswerSchema))(text);

  if (!("thread" in read)) throw new Error(text);

  return read.thread;
};

const threadIdsIn = ({ text }: Answered) =>
  Schema.decodeSync(Schema.fromJsonString(mediaCommentsAnswerSchema))(text).threads.map(
    (thread) => thread.id,
  );

const countsIn = ({ text }: Answered) =>
  Schema.decodeSync(Schema.fromJsonString(descriptionCommentMediaCountsAnswerSchema))(text).counts;

const act = (userId: string, threadId: string, action: DescriptionCommentActionRequest) =>
  asked(userId, HTTP_METHOD.POST, threadPath(threadId), action);

it.layer(getTestDB())("comments on a picture by its attachment", (it) => {
  it.effect(
    "a Manager chat picture with no task takes, reads, counts, and settles threads for whoever sees the Manager",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const teammate = yield* openAccount;
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, teammate);
        const manager = yield* openManagerAgent(owner, workspace);
        const picture = yield* keepPicture(owner, manager.conversationId);

        const started = yield* asked(
          teammate,
          HTTP_METHOD.POST,
          commentsPath(picture),
          startOn(picture, "Crop the header."),
        );

        expect(started.status).toBe(HOSTED_HTTP_STATUS.CREATED);
        const thread = threadIn(started);
        expect(thread.media).toEqual({
          id: picture,
          region: { x: 0.25, y: 0.5, width: 0, height: 0 },
        });

        const read = yield* asked(owner, HTTP_METHOD.GET, commentsPath(picture));
        expect(read.status).toBe(HOSTED_HTTP_STATUS.OK);
        expect(threadIdsIn(read)).toEqual([thread.id]);

        const replied = yield* act(owner, thread.id, {
          action: DESCRIPTION_COMMENT_ACTION.REPLY,
          clientKey: randomUUID(),
          words: "Cropped.",
        });

        expect(replied.status).toBe(HOSTED_HTTP_STATUS.OK);
        expect(threadIn(replied).entries.map((entry) => entry.words)).toEqual([
          "Crop the header.",
          "Cropped.",
        ]);

        const entry = thread.entries[0]?.id ?? "";

        const press = (kind: string, reacted: boolean) =>
          act(teammate, thread.id, {
            action: DESCRIPTION_COMMENT_ACTION.REACT,
            entry,
            kind,
            reacted,
          });

        const given = {
          kind: "thumbsup::skin-tone-4",
          emoji: "👍🏽",
          by: expect.objectContaining({ userId: teammate }),
        };

        expect(threadIn(yield* press("+1::skin-tone-4", true)).entries[0]?.reactions).toEqual([
          given,
        ]);
        expect(threadIn(yield* press(given.kind, true)).entries[0]?.reactions).toEqual([given]);
        expect(threadIn(yield* press(given.kind, false)).entries[0]?.reactions).toBeUndefined();
        expect((yield* press("no-such-emoji", true)).status).toBe(HOSTED_HTTP_STATUS.BAD_REQUEST);

        const counted = yield* asked(
          teammate,
          HTTP_METHOD.POST,
          HOSTED_SERVICE_PATH.MEDIA_COMMENT_COUNTS,
          { ids: [picture, randomUUID()] },
        );

        expect(countsIn(counted)).toEqual({ [picture]: { open: 1, total: 1, unread: 0 } });

        const resolved = yield* act(teammate, thread.id, {
          action: DESCRIPTION_COMMENT_ACTION.RESOLVE,
        });

        expect(threadIn(resolved).status).toBe(DESCRIPTION_COMMENT_STATUS.RESOLVED);

        const fileId = thread.entries[0]?.files?.[0]?.attachmentId ?? "";
        expect(yield* fileAsked(owner, fileId)).toBe(HOSTED_HTTP_STATUS.FOUND);
      }),
  );

  it.effect(
    "a member kept from a Chief of Staff's chat, or outside the workspace, reads, starts, counts, acts on, and opens the files of none of its picture's threads",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const teammate = yield* openAccount;
        const outsider = yield* openAccount;
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, teammate);
        const chief = yield* openChiefOfStaff(owner, workspace);
        const picture = yield* keepPicture(owner, chief.conversationId);

        const started = yield* asked(
          owner,
          HTTP_METHOD.POST,
          commentsPath(picture),
          startOn(picture, "Only mine."),
        );

        const thread = threadIn(started);
        const fileId = thread.entries[0]?.files?.[0]?.attachmentId ?? "";

        for (const stranger of [teammate, outsider]) {
          expect((yield* asked(stranger, HTTP_METHOD.GET, commentsPath(picture))).status).toBe(
            HOSTED_HTTP_STATUS.NOT_FOUND,
          );
          expect(
            (yield* asked(
              stranger,
              HTTP_METHOD.POST,
              commentsPath(picture),
              startOn(picture, "Let me in."),
            )).status,
          ).toBe(HOSTED_HTTP_STATUS.NOT_FOUND);
          expect(
            (yield* act(stranger, thread.id, {
              action: DESCRIPTION_COMMENT_ACTION.REPLY,
              clientKey: randomUUID(),
              words: "Hello?",
            })).status,
          ).toBe(HOSTED_HTTP_STATUS.NOT_FOUND);
          expect(
            (yield* act(stranger, thread.id, {
              action: DESCRIPTION_COMMENT_ACTION.REACT,
              entry: thread.entries[0]?.id ?? "",
              kind: "eyes",
              reacted: true,
            })).status,
          ).toBe(HOSTED_HTTP_STATUS.NOT_FOUND);
          expect(
            countsIn(
              yield* asked(stranger, HTTP_METHOD.POST, HOSTED_SERVICE_PATH.MEDIA_COMMENT_COUNTS, {
                ids: [picture],
              }),
            ),
          ).toEqual({});
          expect(yield* fileAsked(stranger, fileId)).toBe(HOSTED_HTTP_STATUS.NOT_FOUND);
        }

        expect(threadIdsIn(yield* asked(owner, HTTP_METHOD.GET, commentsPath(picture)))).toEqual([
          thread.id,
        ]);
      }),
  );

  it.effect(
    "a review on a picture holds its threads, then sends them along from the thread's own route",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const workspace = yield* openWorkspace(owner);
        const manager = yield* openManagerAgent(owner, workspace);
        const picture = yield* keepPicture(owner, manager.conversationId);

        const held = yield* asked(owner, HTTP_METHOD.POST, commentsPath(picture), {
          ...startOn(picture, "Crop the header."),
          held: true,
        });

        expect(held.status).toBe(HOSTED_HTTP_STATUS.CREATED);
        const first = threadIn(held);

        const second = threadIn(
          yield* asked(owner, HTTP_METHOD.POST, commentsPath(picture), {
            ...startOn(picture, "Darken the footer."),
            held: true,
          }),
        );

        const sent = yield* act(owner, second.id, {
          action: DESCRIPTION_COMMENT_ACTION.REPLY,
          clientKey: randomUUID(),
          words: "That's all.",
          along: [first.id],
        });

        expect(sent.status).toBe(HOSTED_HTTP_STATUS.OK);
        expect(threadIn(sent).entries.map((entry) => entry.words)).toEqual([
          "Darken the footer.",
          "That's all.",
        ]);
      }),
  );

  it.effect("a start naming another picture in its body than its path is refused", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const manager = yield* openManagerAgent(owner);
      const picture = yield* keepPicture(owner, manager.conversationId);
      const other = yield* keepPicture(owner, manager.conversationId);

      const started = yield* asked(
        owner,
        HTTP_METHOD.POST,
        commentsPath(picture),
        startOn(other, "Which one?"),
      );

      expect(started.status).toBe(HOSTED_HTTP_STATUS.BAD_REQUEST);
      expect(threadIdsIn(yield* asked(owner, HTTP_METHOD.GET, commentsPath(other)))).toEqual([]);
    }),
  );
});
