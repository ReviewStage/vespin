import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { writePage } from "@repo/database/models/task-pages";
import {
  getTestDB,
  joinWorkspace,
  openAccount,
  openManagerAgent,
  openWorkspace,
} from "@repo/database/testing";
import { commentThreadPath, HOSTED_SERVICE_PATH, pageCommentsPath } from "@repo/features";
import {
  DESCRIPTION_COMMENT_ACTION,
  DESCRIPTION_COMMENT_STATUS,
  type DescriptionCommentActionRequest,
  type DescriptionCommentPageStart,
  type DescriptionCommentThread,
  descriptionCommentMediaCountsAnswerSchema,
  descriptionCommentsAnswerSchema,
  descriptionCommentThreadAnswerSchema,
} from "@repo/features/description-comment-wire";
import { agentPageOwner, PAGE_SHOWER } from "@repo/features/page-wire";
import { HTTP_METHOD } from "@repo/wire";
import { Clock, Effect, Layer, Option, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { keptAfterResponse } from "../http/after-response.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { sessionOfBearer } from "../testing/bearer-session.js";
import { memoryBlobStore } from "../testing/blob-store-fake.js";
import { hostedAnswer } from "../testing/hosted-route.js";
import { mediaCommentsProcedures } from "./media-comments-procedures.js";
import { pageCommentsProcedures } from "./page-comments-procedures.js";

const ORIGIN = "https://app.test";

const seams = {
  resolveUserId: sessionOfBearer,
};

const router = {
  pageComments: pageCommentsProcedures(seams),
  mediaComments: mediaCommentsProcedures(seams),
};

const blobs = memoryBlobStore();

const after = keptAfterResponse();

const servicesNow = Effect.gen(function* () {
  return Layer.mergeAll(
    blobs.layer,
    after.layer,
    Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
    Layer.succeed(Database, yield* Database),
    Layer.succeed(Clock.Clock, yield* Clock.Clock),
  );
});

type Sent =
  | DescriptionCommentPageStart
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

    const response = yield* hostedAnswer(router, yield* servicesNow, request);
    const text = yield* Effect.promise(() => response.text());

    return { status: response.status, text } satisfies Answered;
  });

const showManagerPage = (owner: string, workspace: string) =>
  Effect.gen(function* () {
    const manager = yield* openManagerAgent(owner, workspace);

    const written = yield* writePage(
      owner,
      agentPageOwner(manager.id),
      { title: "Rollout", html: "<h1>Rollout</h1><p>Ship it in three steps.</p>" },
      { kind: PAGE_SHOWER.AGENT, agentId: manager.id },
    );

    return Option.getOrThrow(written).id;
  });

const startOn = (pageId: string, words: string): DescriptionCommentPageStart => ({
  clientKey: randomUUID(),
  page: { id: pageId, version: 1 },
  words,
});

const threadIn = ({ text }: Answered): DescriptionCommentThread => {
  const read = Schema.decodeSync(Schema.fromJsonString(descriptionCommentThreadAnswerSchema))(text);

  if (!("thread" in read)) throw new Error(text);

  return read.thread;
};

const readIn = ({ text }: Answered) =>
  Schema.decodeSync(Schema.fromJsonString(descriptionCommentsAnswerSchema))(text);

const countsIn = ({ text }: Answered) =>
  Schema.decodeSync(Schema.fromJsonString(descriptionCommentMediaCountsAnswerSchema))(text).counts;

const act = (userId: string, threadId: string, action: DescriptionCommentActionRequest) =>
  asked(userId, HTTP_METHOD.POST, commentThreadPath(threadId), action);

it.layer(getTestDB())("comments on a page with no task by its page", (it) => {
  it.effect(
    "a Manager's page takes, reads, counts, and settles threads for every member of its workspace",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const teammate = yield* openAccount;
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, teammate);
        const page = yield* showManagerPage(owner, workspace);

        const started = yield* asked(
          teammate,
          HTTP_METHOD.POST,
          pageCommentsPath(page),
          startOn(page, "Why three steps?"),
        );

        expect(started.status).toBe(HOSTED_HTTP_STATUS.CREATED);
        const thread = threadIn(started);
        expect(thread.page).toEqual({ id: page, version: 1 });

        const read = yield* asked(owner, HTTP_METHOD.GET, pageCommentsPath(page));
        expect(read.status).toBe(HOSTED_HTTP_STATUS.OK);
        expect(readIn(read).threads.map((each) => each.id)).toEqual([thread.id]);

        const replied = yield* act(owner, thread.id, {
          action: DESCRIPTION_COMMENT_ACTION.REPLY,
          clientKey: randomUUID(),
          words: "One per region.",
        });

        expect(replied.status).toBe(HOSTED_HTTP_STATUS.OK);
        expect(threadIn(replied).entries.map((entry) => entry.words)).toEqual([
          "Why three steps?",
          "One per region.",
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
          HOSTED_SERVICE_PATH.PAGE_COMMENT_COUNTS,
          { ids: [page, randomUUID()] },
        );

        expect(countsIn(counted)).toEqual({ [page]: { open: 1, total: 1, unread: 0 } });

        const resolved = yield* act(teammate, thread.id, {
          action: DESCRIPTION_COMMENT_ACTION.RESOLVE,
        });

        expect(threadIn(resolved).status).toBe(DESCRIPTION_COMMENT_STATUS.RESOLVED);
      }),
  );

  it.effect(
    "a member outside the page's workspace reads, starts, counts, and acts on none of its threads",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const outsider = yield* openAccount;
        const workspace = yield* openWorkspace(owner);
        yield* openWorkspace(outsider);
        const page = yield* showManagerPage(owner, workspace);

        const thread = threadIn(
          yield* asked(owner, HTTP_METHOD.POST, pageCommentsPath(page), startOn(page, "Mine.")),
        );

        expect((yield* asked(outsider, HTTP_METHOD.GET, pageCommentsPath(page))).status).toBe(
          HOSTED_HTTP_STATUS.NOT_FOUND,
        );
        expect(
          (yield* asked(
            outsider,
            HTTP_METHOD.POST,
            pageCommentsPath(page),
            startOn(page, "Let me in."),
          )).status,
        ).toBe(HOSTED_HTTP_STATUS.NOT_FOUND);
        expect(
          (yield* act(outsider, thread.id, {
            action: DESCRIPTION_COMMENT_ACTION.REPLY,
            clientKey: randomUUID(),
            words: "Hello?",
          })).status,
        ).toBe(HOSTED_HTTP_STATUS.NOT_FOUND);

        const press = (userId: string, reacted: boolean) =>
          act(userId, thread.id, {
            action: DESCRIPTION_COMMENT_ACTION.REACT,
            entry: thread.entries[0]?.id ?? "",
            kind: "eyes",
            reacted,
          });

        expect((yield* press(owner, true)).status).toBe(HOSTED_HTTP_STATUS.OK);
        expect((yield* press(outsider, true)).status).toBe(HOSTED_HTTP_STATUS.NOT_FOUND);
        expect((yield* press(outsider, false)).status).toBe(HOSTED_HTTP_STATUS.NOT_FOUND);
        expect(
          readIn(
            yield* asked(owner, HTTP_METHOD.GET, pageCommentsPath(page)),
          ).threads[0]?.entries[0]?.reactions?.map(({ by }) => by.userId),
        ).toEqual([owner]);
        expect(
          countsIn(
            yield* asked(outsider, HTTP_METHOD.POST, HOSTED_SERVICE_PATH.PAGE_COMMENT_COUNTS, {
              ids: [page],
            }),
          ),
        ).toEqual({});
        expect(
          readIn(yield* asked(owner, HTTP_METHOD.GET, pageCommentsPath(page))).threads.map(
            (each) => each.id,
          ),
        ).toEqual([thread.id]);
      }),
  );

  it.effect(
    "a review on a page with no task holds its threads, then sends them along from the thread's own route",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const workspace = yield* openWorkspace(owner);
        const page = yield* showManagerPage(owner, workspace);

        const held = yield* asked(owner, HTTP_METHOD.POST, pageCommentsPath(page), {
          ...startOn(page, "Why three steps?"),
          held: true,
        });

        expect(held.status).toBe(HOSTED_HTTP_STATUS.CREATED);
        const first = threadIn(held);

        const second = threadIn(
          yield* asked(owner, HTTP_METHOD.POST, pageCommentsPath(page), {
            ...startOn(page, "Name the owner."),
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
          "Name the owner.",
          "That's all.",
        ]);
      }),
  );

  it.effect("a start naming another page in its body than its path is refused", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const workspace = yield* openWorkspace(owner);
      const page = yield* showManagerPage(owner, workspace);
      const other = yield* showManagerPage(owner, workspace);

      const started = yield* asked(
        owner,
        HTTP_METHOD.POST,
        pageCommentsPath(page),
        startOn(other, "Which one?"),
      );

      expect(started.status).toBe(HOSTED_HTTP_STATUS.BAD_REQUEST);
      expect(readIn(yield* asked(owner, HTTP_METHOD.GET, pageCommentsPath(other))).threads).toEqual(
        [],
      );
    }),
  );
});
