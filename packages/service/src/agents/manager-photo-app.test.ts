import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { readAttachmentBlobTombstones } from "@repo/database/models/attachment-blob-tombstones";
import { attachment } from "@repo/database/schemas/attachment";
import {
  getTestDB,
  joinWorkspace,
  openAgentOnOwnTask,
  openManagerAgent,
  openPrivateManager,
  openWorkspace,
  WORKSPACE_ROLE,
} from "@repo/database/testing";
import {
  MANAGER_BACKGROUND_KIND,
  MANAGER_PHOTO_REFUSAL,
  managerPhotoAnswerSchema,
} from "@repo/wire/agents";
import { attachmentUploadAnswerSchema } from "@repo/wire/messages";
import { eq } from "drizzle-orm";
import { Clock, Effect, Layer, Option } from "effect";
import { HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import sharp from "sharp";
import { CLIENT_UPLOAD_PURPOSE, presignClientUpload } from "../storage/client-uploads.js";
import {
  AGENT,
  fakeAgentSessions,
  readAnswer,
  request,
  standing,
} from "../testing/agents-app-support.js";
import { githubReaching, openGithubUser } from "../testing/github-app-fake.js";
import { managerPhotoApp } from "./manager-photo-app.js";
import { MANAGER_PHOTO_FUNCTION } from "./manager-photo-function.js";

const BACKGROUND = "/api/agents/background";
const NOT_FOUND = { status: 404, body: { error: "not-found" } };

const photoBytes = (color: string) =>
  Effect.promise(() =>
    sharp({ create: { width: 640, height: 480, channels: 3, background: color } })
      .jpeg()
      .toBuffer(),
  );

const opened = Effect.gen(function* () {
  const owner = yield* openGithubUser();
  const member = yield* openGithubUser();
  const stranger = yield* openGithubUser();
  const workspaceId = yield* openWorkspace(owner);
  yield* joinWorkspace(workspaceId, member, WORKSPACE_ROLE.MEMBER);
  yield* openWorkspace(stranger);
  const bearers = new Map([owner, member, stranger].map((id) => [`Bearer ${id}`, id]));
  const { ask, fetch, blobs } = yield* standing(bearers, githubReaching([]), fakeAgentSessions());

  const photos = HttpRouter.toWebHandler(
    managerPhotoApp({
      resolveUserId: (incoming) =>
        Effect.succeed(
          Option.fromNullishOr(bearers.get(incoming.headers.get("authorization") ?? "")),
        ),
    }).pipe(
      HttpRouter.provideRequest(
        Layer.mergeAll(
          blobs.layer,
          Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
          Layer.succeed(Database, yield* Database),
          Layer.succeed(Clock.Clock, yield* Clock.Clock),
        ),
      ),
    ),
    { disableLogger: true },
  );

  yield* Effect.addFinalizer(() => Effect.promise(() => photos.dispose()));

  const post = (path: string, by: string, id: string, body: Record<string, string | number>) =>
    Effect.promise(async () => {
      const answer = await photos.handler(request(path, by, { method: "POST", id, body }));

      return { status: answer.status, body: await answer.json() };
    });

  const asksUpload = (by: string, id: string, mediaType = "image/jpeg", byteCount = 1_000) =>
    post(MANAGER_PHOTO_FUNCTION.UPLOAD_PATH, by, id, { mediaType, byteCount });

  const lands = (by: string, id: string, bytes: Uint8Array) =>
    Effect.gen(function* () {
      const { upload, url } = readAnswer(
        attachmentUploadAnswerSchema,
        200,
        yield* asksUpload(by, id, "image/jpeg", bytes.byteLength),
      );

      blobs.acceptUpload(url, "image/jpeg", bytes);

      return { upload, original: new URL(url).pathname.slice(1) };
    });

  const keeps = (by: string, id: string, upload: string) =>
    post(MANAGER_PHOTO_FUNCTION.PHOTO_PATH, by, id, { upload, mediaType: "image/jpeg" });

  const sets = (by: string, id: string, color: string) =>
    Effect.gen(function* () {
      const { upload, original } = yield* lands(by, id, yield* photoBytes(color));

      const { background } = readAnswer(
        managerPhotoAnswerSchema,
        200,
        yield* keeps(by, id, upload),
      );

      expect(blobs.objects.has(original)).toBe(false);

      return background;
    });

  const serves = (by: string | undefined, id: string, picture: string) =>
    Effect.gen(function* () {
      const answer = yield* fetch(request(BACKGROUND, by, { id, picture }));
      yield* Effect.promise(() => answer.arrayBuffer());

      return [answer.status, answer.headers.get("content-type")];
    });

  const filesOf = (id: string) =>
    Effect.gen(function* () {
      const db = yield* Database;

      const rows = yield* db
        .select({ id: attachment.id })
        .from(attachment)
        .where(eq(attachment.backgroundManagerId, id));

      return rows.map((row) => row.id).sort();
    });

  return {
    owner,
    member,
    stranger,
    workspaceId,
    ask,
    blobs,
    post,
    asksUpload,
    lands,
    keeps,
    sets,
    serves,
    filesOf,
  };
});

it.layer(getTestDB())("a manager's photo background, over HTTP", (it) => {
  it.effect("is set and served to whoever reaches the manager, and to no one else", () =>
    Effect.gen(function* () {
      const { owner, member, stranger, workspaceId, ...at } = yield* opened;
      const manager = yield* openManagerAgent(owner, workspaceId);
      const other = yield* openManagerAgent(owner, workspaceId);
      const closed = yield* openPrivateManager(owner, workspaceId);

      const shared = yield* at.sets(member, manager.id, "#3366cc");
      const hidden = yield* at.sets(owner, closed.id, "#cc6633");

      const files = yield* Database.use((db) =>
        db
          .select({ workspaceId: attachment.organizationId })
          .from(attachment)
          .where(eq(attachment.backgroundManagerId, manager.id)),
      );

      expect(files).toEqual([{ workspaceId }, { workspaceId }]);

      const read = yield* at.ask(request(AGENT, owner, { id: manager.id }));
      expect(read.body).toMatchObject({ agent: { background: shared } });

      for (const picture of [shared.dark, shared.light]) {
        expect(yield* at.serves(owner, manager.id, picture)).toEqual([200, "image/webp"]);
        expect(yield* at.serves(member, manager.id, picture)).toEqual([200, "image/webp"]);
        expect((yield* at.serves(stranger, manager.id, picture))[0]).toBe(404);
        expect((yield* at.serves(undefined, manager.id, picture))[0]).toBe(401);
        expect((yield* at.serves(owner, other.id, picture))[0]).toBe(404);
      }

      expect((yield* at.serves(owner, closed.id, hidden.dark))[0]).toBe(200);
      expect((yield* at.serves(member, closed.id, hidden.dark))[0]).toBe(404);
      expect((yield* at.serves(member, manager.id, hidden.dark))[0]).toBe(404);
      expect(at.blobs.presigned.some(({ operation }) => operation === "presign-get")).toBe(false);
    }),
  );

  it.effect(
    "is not changed by an account that cannot reach the manager, nor with another's upload",
    () =>
      Effect.gen(function* () {
        const { owner, member, stranger, workspaceId, ...at } = yield* opened;
        const manager = yield* openManagerAgent(owner, workspaceId);
        const closed = yield* openPrivateManager(owner, workspaceId);
        const coder = yield* openAgentOnOwnTask(owner, workspaceId);
        const { upload } = yield* at.lands(owner, manager.id, yield* photoBytes("#3366cc"));

        expect(yield* at.asksUpload(stranger, manager.id)).toEqual(NOT_FOUND);
        expect(yield* at.asksUpload(member, closed.id)).toEqual(NOT_FOUND);
        expect(yield* at.keeps(stranger, manager.id, upload)).toEqual(NOT_FOUND);
        expect(yield* at.keeps(member, closed.id, upload)).toEqual(NOT_FOUND);
        expect((yield* at.asksUpload(owner, coder)).status).toBe(400);

        expect(yield* at.keeps(member, manager.id, upload)).toEqual({
          status: 409,
          body: { error: "upload-not-kept" },
        });
        expect(yield* at.filesOf(manager.id)).toEqual([]);
      }),
  );

  it.effect("does not take, or delete, a file uploaded as an attachment", () =>
    Effect.gen(function* () {
      const { owner, workspaceId, ...at } = yield* opened;
      const manager = yield* openManagerAgent(owner, workspaceId);
      const bytes = yield* photoBytes("#3366cc");

      const { upload, url } = yield* presignClientUpload(owner, {
        purpose: CLIENT_UPLOAD_PURPOSE.ATTACHMENT,
        mediaType: "image/jpeg",
        byteCount: bytes.byteLength,
      }).pipe(Effect.provide(at.blobs.layer));

      at.blobs.acceptUpload(url, "image/jpeg", bytes);

      expect(yield* at.keeps(owner, manager.id, upload)).toEqual({
        status: 409,
        body: { error: "upload-not-kept" },
      });
      expect(at.blobs.objects.has(new URL(url).pathname.slice(1))).toBe(true);
      expect(yield* at.filesOf(manager.id)).toEqual([]);
    }),
  );

  it.effect("replacing or removing it queues the old files for purge", () =>
    Effect.gen(function* () {
      const { owner, workspaceId, ...at } = yield* opened;
      const manager = yield* openManagerAgent(owner, workspaceId);

      const queued = Effect.map(readAttachmentBlobTombstones(100), (rows) =>
        rows.map(({ key }) => key),
      );

      const keysOf = (photo: { dark: string; light: string }) =>
        [photo.dark, photo.light].map((id) => `attachments/${id}`);

      const change = (background: { kind: string; dark?: string; light?: string } | null) =>
        at.ask(
          request(`${AGENT}`, owner, { method: "PATCH", id: manager.id, body: { background } }),
        );

      const first = yield* at.sets(owner, manager.id, "#3366cc");
      const second = yield* at.sets(owner, manager.id, "#cc6633");

      expect(yield* at.filesOf(manager.id)).toEqual([second.dark, second.light].sort());
      expect(yield* queued).toEqual(expect.arrayContaining(keysOf(first)));
      expect((yield* change({ ...first })).status).toBe(400);

      expect((yield* change({ kind: MANAGER_BACKGROUND_KIND.WASH })).status).toBe(200);
      expect(yield* at.filesOf(manager.id)).toEqual([]);
      expect(yield* queued).toEqual(expect.arrayContaining(keysOf(second)));

      const third = yield* at.sets(owner, manager.id, "#33cc66");
      expect((yield* change(null)).status).toBe(200);
      expect(yield* at.filesOf(manager.id)).toEqual([]);
      expect(yield* queued).toEqual(expect.arrayContaining(keysOf(third)));
    }),
  );

  it.effect(
    "a refused photo says why, leaves the background standing, and its original is deleted",
    () =>
      Effect.gen(function* () {
        const { owner, workspaceId, ...at } = yield* opened;
        const manager = yield* openManagerAgent(owner, workspaceId);
        const standingPhoto = yield* at.sets(owner, manager.id, "#3366cc");

        for (const [mediaType, byteCount, photoRefusal] of [
          ["image/heic", 1_000, MANAGER_PHOTO_REFUSAL.HEIC],
          ["image/avif", 1_000, MANAGER_PHOTO_REFUSAL.HEIC],
          ["image/svg+xml", 1_000, MANAGER_PHOTO_REFUSAL.TYPE],
          ["image/jpeg", 20_000_001, MANAGER_PHOTO_REFUSAL.BYTES],
        ] as const) {
          expect(yield* at.asksUpload(owner, manager.id, mediaType, byteCount)).toEqual({
            status: 400,
            body: { error: "photo-refused", photoRefusal, message: expect.any(String) },
          });
        }

        expect((yield* at.asksUpload(owner, manager.id, "image/gif")).status).toBe(200);

        const heic = Buffer.from("\0\0\0\u0018ftypheic", "latin1");
        const { upload, original } = yield* at.lands(owner, manager.id, heic);

        expect(yield* at.keeps(owner, manager.id, upload)).toEqual({
          status: 400,
          body: {
            error: "photo-refused",
            photoRefusal: MANAGER_PHOTO_REFUSAL.HEIC,
            message: "HEIC and AVIF photos aren't supported. Choose a JPEG, PNG, WebP, or GIF.",
          },
        });
        expect(at.blobs.objects.has(original)).toBe(false);
        expect(yield* at.filesOf(manager.id)).toEqual(
          [standingPhoto.dark, standingPhoto.light].sort(),
        );
      }),
  );
});
