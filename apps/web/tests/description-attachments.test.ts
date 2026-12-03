import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { DESCRIPTION_ATTACHMENT_KEEP } from "@repo/database/models/description-attachments";
import { DESCRIPTION_COMMENT_OUTCOME } from "@repo/database/models/description-comments";
import { createTask, saveDescriptionText } from "@repo/database/models/task-store";
import { user } from "@repo/database/schemas/auth";
import { getTestDB, joinWorkspace, openWorkspace } from "@repo/database/testing";
import { AGENT_ATTACHMENT_TYPE } from "@repo/features/agent-wire";
import {
  DESCRIPTION_FILE_TYPE,
  type DescriptionFile,
} from "@repo/features/description-attachment-wire";
import {
  DESCRIPTION_COMMENT_ACTOR,
  DESCRIPTION_COMMENT_SCOPE,
} from "@repo/features/description-comment-wire";
import { PICTURE_TYPE } from "@repo/features/picture-wire";
import { HOSTED_HTTP_STATUS } from "@repo/service/http/http";
import type { UserIdResolver } from "@repo/service/http/http-effect";
import { modelCatalogOf } from "@repo/service/providers/model-catalog";
import type { WebServices } from "@repo/service/runtime";
import { attachmentBlobPath } from "@repo/service/storage/attachment-blob-paths";
import { keepDescriptionFileBytes } from "@repo/service/storage/attachment-keeps";
import { startDescriptionCommentThread } from "@repo/service/tasks/description-comment-writes";
import { taskFilesProcedures } from "@repo/service/tasks/task-files-procedures";
import { tasksApp } from "@repo/service/tasks/tasks-app";
import { type MemoryBlobStore, memoryBlobStore } from "@repo/service/testing/blob-store-fake";
import {
  type OpenedPagePolicy,
  openedPagePolicy,
  SANDBOXED_PAGE,
} from "@repo/service/testing/content-policy";
import { NO_GITHUB } from "@repo/service/testing/github-app-fake";
import { hostedFetchAsClient } from "@repo/service/testing/hosted-client";
import {
  CONNECTOR_ASKED_NOTHING,
  integrationConnectOf,
} from "@repo/service/testing/integration-connect";
import { Clock, type Context, Effect, Layer, Option } from "effect";
import { HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";

/**
 * A description's pictures through the routes a desktop calls, over a real
 * dialect: a member keeps a picture on a teammate's description and every member
 * of the workspace reads its bytes back under the type they were sniffed
 * to be, never cached on the way; an account outside the workspace keeps
 * and reads nothing, exactly as for a plan that does not exist; bytes that
 * are not the image their label names are refused; a recording is kept as
 * it was sent and served as a video, up to a sent video's bound and the
 * description's count of videos; and a description at its bound refuses in band. An upload is answered by the hosted oRPC router at the
 * plan's public path, and refuses exactly as the old route did. A file a
 * comment on the description carries is served at the same path, under the type
 * it traveled as, to the same members alone.
 *
 * Synthetic accounts, bearers, and pictures throughout.
 */

const ORIGIN = "https://app.test";
const ATTACHMENT = "/api/tasks/attachment";

/** A PNG's signature and a few bytes more: all the service reads of a picture. */
const PNG_BYTES = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7, 7]);

/** What a route answered: its status, type, cache rule, and body as bytes. */
interface Answered {
  readonly status: number;
  readonly contentType: string | null;
  readonly cache: string | null;
  readonly policy: OpenedPagePolicy;
  readonly bytes: Uint8Array;
  /** Where a redirect sends the reader; none for any other answer. */
  readonly location: string | null;
}

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

/** The Blob store the suite's requests keep files in and read them from, where a test names none of its own. */
const SUITE_BLOBS = memoryBlobStore();

/** The plan routes over the test's own database and the Blob store given, every bearer `Bearer <account>`, answering one request. */
const ask = (request: Request, blobs: MemoryBlobStore = SUITE_BLOBS) =>
  Effect.gen(function* () {
    const services = Layer.mergeAll(
      blobs.layer,
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
      NO_GITHUB,
      modelCatalogOf([]),
      integrationConnectOf(() => CONNECTOR_ASKED_NOTHING),
    );

    const resolveUserId: UserIdResolver = (incoming) =>
      Effect.succeed(
        Option.fromNullishOr(incoming.headers.get("authorization")?.replace("Bearer ", "")),
      );

    const { handler, dispose } = HttpRouter.toWebHandler(
      tasksApp({ resolveUserId }).pipe(HttpRouter.provideRequest(services)),
      { disableLogger: true },
    );

    const keep = hostedFetchAsClient({ taskFiles: taskFilesProcedures({ resolveUserId }) });

    // SAFETY: the upload yields the services provided above alone, which is all a test provides of the web runtime's services.
    const webServices = (yield* Effect.scoped(
      Layer.build(services),
    )) as Context.Context<WebServices>;

    const response = yield* Effect.promise(() =>
      request.method === "POST" ? keep(request, webServices) : handler(request),
    );

    const bytes = new Uint8Array(yield* Effect.promise(() => response.arrayBuffer()));
    yield* Effect.promise(() => dispose());

    return {
      status: response.status,
      contentType: response.headers.get("content-type"),
      cache: response.headers.get("cache-control"),
      policy: openedPagePolicy(response.headers),
      bytes,
      location: response.headers.get("location"),
    } satisfies Answered;
  });

/** A read as a native client sends it, or as a browser does where it names its Fetch Metadata mode. */
function read(taskId: string, attachmentId: string, userId: string, fetchMode?: string): Request {
  const url = new URL(ATTACHMENT, ORIGIN);
  url.searchParams.set("id", taskId);
  url.searchParams.set("attachment", attachmentId);

  return new Request(url, {
    headers: {
      authorization: `Bearer ${userId}`,
      ...(fetchMode === undefined ? undefined : { "sec-fetch-mode": fetchMode }),
    },
  });
}

/** A plan in a workspace the owner made and the teammate joined, and an account in neither. */
const openSharedTask = Effect.gen(function* () {
  const owner = yield* openAccount;
  const teammate = yield* openAccount;
  const outsider = yield* openAccount;
  const workspace = yield* openWorkspace(owner);
  yield* joinWorkspace(workspace, teammate);
  const { id: taskId } = yield* createTask(owner, { organizationId: workspace, name: "Invites" });

  return { owner, teammate, outsider, taskId: taskId };
});

it.layer(getTestDB())("a description's picture routes", (it) => {
  it.effect(
    "a file a teammate's comment carries is served to every member as its bytes, and to nobody else",
    () =>
      Effect.gen(function* () {
        const { owner, teammate, outsider, taskId } = yield* openSharedTask;
        const text = "## Goal\n\nInvites expire in seven days.\n";
        yield* saveDescriptionText(owner, taskId, text);
        const pdf = new TextEncoder().encode("%PDF-1.4\n");
        const from = text.indexOf("seven days");

        const started = yield* startDescriptionCommentThread(
          { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId: teammate },
          taskId,
          {
            clientKey: randomUUID(),
            scope: DESCRIPTION_COMMENT_SCOPE.WORDS,
            quote: "seven days",
            anchor: { from, to: from + "seven days".length },
            text,
            words: "The flow is attached.",
            attachments: [
              {
                name: "flow.pdf",
                mediaType: AGENT_ATTACHMENT_TYPE.PDF,
                data: Buffer.from(pdf).toString("base64"),
              },
            ],
          },
        ).pipe(Effect.provide(SUITE_BLOBS.layer));

        assert.ok(
          started.status === DESCRIPTION_COMMENT_OUTCOME.DONE && "thread" in started.answer,
        );
        const fileId = started.answer.thread.entries[0]?.files?.[0]?.attachmentId;
        assert.ok(fileId !== undefined);

        const served = yield* ask(read(taskId, fileId, owner));
        assert.equal(served.status, HOSTED_HTTP_STATUS.OK);
        assert.equal(served.contentType, AGENT_ATTACHMENT_TYPE.PDF);
        assert.equal(served.cache, "private, no-store");
        assert.deepEqual(served.policy, SANDBOXED_PAGE);
        assert.deepEqual([...served.bytes], [...pdf]);
        assert.equal(
          (yield* ask(read(taskId, fileId, outsider))).status,
          HOSTED_HTTP_STATUS.NOT_FOUND,
        );
      }),
  );

  it.effect(
    "a picture whose bytes stand in the Blob store sends a native reader to them and pipes them to a browser's tab, a PDF there is piped to every reader under its own type, and neither is served to an outsider",
    () =>
      Effect.gen(function* () {
        const { owner, outsider, taskId } = yield* openSharedTask;
        const blobs = memoryBlobStore();
        const pdf = new TextEncoder().encode("%PDF-1.4\n");

        const stored = (file: DescriptionFile) =>
          Effect.gen(function* () {
            const kept = yield* keepDescriptionFileBytes(owner, taskId, file).pipe(
              Effect.provide(blobs.layer),
            );

            assert.ok(kept.status === DESCRIPTION_ATTACHMENT_KEEP.KEPT);
            const blobKey = attachmentBlobPath(kept.id);

            return { id: kept.id, blobKey };
          });

        const picture = yield* stored({ contentType: PICTURE_TYPE.PNG, bytes: PNG_BYTES });
        const native = yield* ask(read(taskId, picture.id, owner), blobs);
        assert.equal(native.status, HOSTED_HTTP_STATUS.FOUND);
        assert.equal(new URL(native.location ?? "").pathname, `/${picture.blobKey}`);

        const tab = yield* ask(read(taskId, picture.id, owner, "navigate"), blobs);
        assert.equal(tab.status, HOSTED_HTTP_STATUS.OK);
        assert.equal(tab.contentType, PICTURE_TYPE.PNG);
        assert.deepEqual(tab.policy, SANDBOXED_PAGE);
        assert.deepEqual([...tab.bytes], [...PNG_BYTES]);

        const spec = yield* stored({ contentType: DESCRIPTION_FILE_TYPE.PDF, bytes: pdf });
        const piped = yield* ask(read(taskId, spec.id, owner), blobs);
        assert.equal(piped.status, HOSTED_HTTP_STATUS.OK);
        assert.equal(piped.contentType, DESCRIPTION_FILE_TYPE.PDF);
        assert.deepEqual([...piped.bytes], [...pdf]);

        for (const id of [picture.id, spec.id]) {
          assert.equal(
            (yield* ask(read(taskId, id, outsider), blobs)).status,
            HOSTED_HTTP_STATUS.NOT_FOUND,
          );
        }
      }),
  );
});
