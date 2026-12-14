import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import {
  getTestDB,
  joinWorkspace,
  leaveWorkspace,
  openAccount,
  openWorkspace,
} from "@repo/database/testing";
import { HOSTED_API_ERROR, HOSTED_SERVICE_PATH } from "@repo/features";
import { COMPOSER_DRAFTS_READ } from "@repo/features/composer-draft-live";
import {
  COMPOSER_DRAFT_PLACE,
  COMPOSER_DRAFT_QUERY,
  composerDraftListedSchema,
  composerDraftRemovedSchema,
  composerDraftWrittenSchema,
} from "@repo/features/composer-draft-wire";
import { INBOX_REPLY } from "@repo/features/inbox-wire";
import { HTTP_METHOD, type WireRecord } from "@repo/wire";
import { Clock, Effect, Layer, Option, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { composerDraftsRead } from "../live/reads/composer-drafts.js";
import { memoryBlobStore } from "../testing/blob-store-fake.js";
import { hostedAnswer } from "../testing/hosted-route.js";
import { composerDraftsProcedures } from "./composer-drafts-procedures.js";

const ORIGIN = "https://app.test";

const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const T1 = new Date("2026-12-11T10:00:00.000Z").getTime();
const T2 = new Date("2026-12-11T10:05:00.000Z").getTime();
const T3 = new Date("2026-12-11T10:10:00.000Z").getTime();

const AGENT_PLACE = {
  kind: COMPOSER_DRAFT_PLACE.AGENT,
  taskId: "task-1",
  agentId: "agent-1",
  thread: "thread-1",
} as const;

const INBOX_PLACE = {
  kind: COMPOSER_DRAFT_PLACE.INBOX,
  taskId: null,
  agentId: "agent-2",
  itemId: "item-1",
} as const;

const procedures = composerDraftsProcedures({
  resolveUserId: (incoming) =>
    Effect.succeed(
      Option.fromNullishOr(incoming.headers.get("authorization")?.replace("Bearer ", "")),
    ),
});

const blobs = memoryBlobStore();

const asked = (userId: string, method: string, path: string, body?: WireRecord) =>
  Effect.gen(function* () {
    const services = Layer.mergeAll(
      blobs.layer,
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
    );

    const request = new Request(new URL(path, ORIGIN), {
      method,
      headers: { authorization: `Bearer ${userId}`, "content-type": "application/json" },
      ...(body === undefined ? undefined : { body: JSON.stringify(body) }),
    });

    const response = yield* hostedAnswer({ composerDrafts: procedures }, services, request);
    const answer: unknown = yield* Effect.promise(() => response.json());

    return { status: response.status, answer };
  });

const liveDraftsOf = (userId: string) =>
  Effect.gen(function* () {
    const statements = Option.getOrThrow(composerDraftsRead.statements({ userId }));
    const sqlClient = yield* SqlClient.SqlClient;
    const rows = yield* sqlClient.unsafe(statements.drafts.sql, [...statements.drafts.params]);

    const { drafts } = yield* Schema.decodeUnknownEffect(COMPOSER_DRAFTS_READ.rows)({
      drafts: rows,
    });

    return drafts;
  });

const queryPath = (params: Record<string, string>) =>
  `${HOSTED_SERVICE_PATH.COMPOSER_DRAFTS}?${new URLSearchParams(params).toString()}`;

it.layer(getTestDB())("composer drafts procedures and live read", (it) => {
  it.effect("list, upsert with LWW, delete, and stream over the live read", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const teammate = yield* openAccount;
      const outsider = yield* openAccount;
      const workspaceId = yield* openWorkspace(owner);
      yield* joinWorkspace(workspaceId, teammate);

      const saved = yield* asked(owner, HTTP_METHOD.PUT, HOSTED_SERVICE_PATH.COMPOSER_DRAFTS, {
        workspaceId,
        placeKey: "inbox:item-1",
        place: INBOX_PLACE,
        text: "Approve with note",
        choices: ["Ship"],
        values: [{ label: "Target", value: "main" }],
        steps: [1],
        press: INBOX_REPLY.APPROVED,
        revision: 2,
        updatedAt: T2,
      });

      expect(saved.status).toBe(HOSTED_HTTP_STATUS.OK);
      const written = Schema.decodeUnknownSync(composerDraftWrittenSchema)(saved.answer);
      expect(written.txid).toBeDefined();
      expect(written.draft).toMatchObject({
        workspaceId,
        placeKey: "inbox:item-1",
        place: INBOX_PLACE,
        text: "Approve with note",
        choices: ["Ship"],
        values: [{ label: "Target", value: "main" }],
        steps: [1],
        press: INBOX_REPLY.APPROVED,
        revision: 2,
        updatedAt: T2,
      });

      const stale = yield* asked(owner, HTTP_METHOD.PUT, HOSTED_SERVICE_PATH.COMPOSER_DRAFTS, {
        workspaceId,
        placeKey: "inbox:item-1",
        place: INBOX_PLACE,
        text: "Older text",
        updatedAt: T1,
      });

      expect(stale.status).toBe(HOSTED_HTTP_STATUS.OK);
      const staleDecoded = Schema.decodeUnknownSync(composerDraftWrittenSchema)(stale.answer);
      expect(staleDecoded.txid).toBeUndefined();
      expect(staleDecoded.draft.text).toBe("Approve with note");

      const agentSaved = yield* asked(owner, HTTP_METHOD.PUT, HOSTED_SERVICE_PATH.COMPOSER_DRAFTS, {
        workspaceId,
        placeKey: "agent:agent-1:thread-1",
        place: AGENT_PLACE,
        text: "Check the logs",
        updatedAt: T3,
      });

      expect(agentSaved.status).toBe(HOSTED_HTTP_STATUS.OK);

      const listed = yield* asked(
        owner,
        HTTP_METHOD.GET,
        queryPath({ [COMPOSER_DRAFT_QUERY.WORKSPACE_ID]: workspaceId }),
      );

      expect(listed.status).toBe(HOSTED_HTTP_STATUS.OK);
      expect(
        Schema.decodeUnknownSync(composerDraftListedSchema)(listed.answer).drafts.map(
          (row) => row.placeKey,
        ),
      ).toEqual(["agent:agent-1:thread-1", "inbox:item-1"]);

      const live = yield* liveDraftsOf(owner);
      expect(live.map((row) => row.placeKey)).toEqual(["agent:agent-1:thread-1", "inbox:item-1"]);
      expect(yield* liveDraftsOf(teammate)).toEqual([]);

      const outsiderList = yield* asked(
        outsider,
        HTTP_METHOD.GET,
        queryPath({ [COMPOSER_DRAFT_QUERY.WORKSPACE_ID]: workspaceId }),
      );

      expect(outsiderList.status).toBe(HOSTED_HTTP_STATUS.NOT_FOUND);

      const outsiderPut = yield* asked(
        outsider,
        HTTP_METHOD.PUT,
        HOSTED_SERVICE_PATH.COMPOSER_DRAFTS,
        {
          workspaceId,
          placeKey: "inbox:item-1",
          place: INBOX_PLACE,
          text: "Blocked",
          updatedAt: T3,
        },
      );

      expect(outsiderPut.status).toBe(HOSTED_HTTP_STATUS.NOT_FOUND);

      const staleRemove = yield* asked(
        owner,
        HTTP_METHOD.DELETE,
        queryPath({
          [COMPOSER_DRAFT_QUERY.WORKSPACE_ID]: workspaceId,
          [COMPOSER_DRAFT_QUERY.PLACE_KEY]: "inbox:item-1",
          [COMPOSER_DRAFT_QUERY.UPDATED_AT]: String(T1),
        }),
      );

      expect(staleRemove.status).toBe(HOSTED_HTTP_STATUS.OK);
      expect(
        Schema.decodeUnknownSync(composerDraftRemovedSchema)(staleRemove.answer).txid,
      ).toBeUndefined();

      const removed = yield* asked(
        owner,
        HTTP_METHOD.DELETE,
        queryPath({
          [COMPOSER_DRAFT_QUERY.WORKSPACE_ID]: workspaceId,
          [COMPOSER_DRAFT_QUERY.PLACE_KEY]: "inbox:item-1",
          [COMPOSER_DRAFT_QUERY.UPDATED_AT]: String(T2),
        }),
      );

      expect(removed.status).toBe(HOSTED_HTTP_STATUS.OK);
      expect(
        Schema.decodeUnknownSync(composerDraftRemovedSchema)(removed.answer).txid,
      ).toBeDefined();

      expect((yield* liveDraftsOf(owner)).map((row) => row.placeKey)).toEqual([
        "agent:agent-1:thread-1",
      ]);
    }),
  );

  it.effect("hide drafts from list and live read once a member leaves the workspace", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const teammate = yield* openAccount;
      const workspaceId = yield* openWorkspace(owner);
      yield* joinWorkspace(workspaceId, teammate);

      const saved = yield* asked(teammate, HTTP_METHOD.PUT, HOSTED_SERVICE_PATH.COMPOSER_DRAFTS, {
        workspaceId,
        placeKey: "agent:agent-1",
        place: AGENT_PLACE,
        text: "Working note",
        updatedAt: T1,
      });

      expect(saved.status).toBe(HOSTED_HTTP_STATUS.OK);
      expect((yield* liveDraftsOf(teammate)).length).toBe(1);

      yield* leaveWorkspace(workspaceId, teammate);

      const allListed = yield* asked(
        teammate,
        HTTP_METHOD.GET,
        HOSTED_SERVICE_PATH.COMPOSER_DRAFTS,
      );

      expect(allListed.status).toBe(HOSTED_HTTP_STATUS.OK);
      expect(Schema.decodeUnknownSync(composerDraftListedSchema)(allListed.answer).drafts).toEqual(
        [],
      );
      expect(yield* liveDraftsOf(teammate)).toEqual([]);

      const deleteAfterLeave = yield* asked(
        teammate,
        HTTP_METHOD.DELETE,
        queryPath({
          [COMPOSER_DRAFT_QUERY.WORKSPACE_ID]: workspaceId,
          [COMPOSER_DRAFT_QUERY.PLACE_KEY]: "agent:agent-1",
        }),
      );

      expect(deleteAfterLeave.status).toBe(HOSTED_HTTP_STATUS.NOT_FOUND);
    }),
  );

  it.effect("keep a draft's pictures for its owner alone and read each back by its id", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const teammate = yield* openAccount;
      const workspaceId = yield* openWorkspace(owner);
      yield* joinWorkspace(workspaceId, teammate);
      const picture = { name: "Picture 1", mediaType: "image/png", data: PNG_BASE64 };

      const put = yield* asked(owner, HTTP_METHOD.PUT, HOSTED_SERVICE_PATH.COMPOSER_DRAFTS, {
        workspaceId,
        placeKey: "agent:agent-1:thread-1",
        place: AGENT_PLACE,
        text: "Like this [Picture 1]",
        files: [picture],
        updatedAt: T1,
      });

      expect(put.status).toBe(HOSTED_HTTP_STATUS.OK);
      const written = Schema.decodeUnknownSync(composerDraftWrittenSchema)(put.answer);
      const [file] = written.draft.files ?? [];
      const fileId = file?.id ?? "";
      expect(file).toMatchObject({ name: "Picture 1", mediaType: "image/png" });

      const filePath = (fileId: string) =>
        `${HOSTED_SERVICE_PATH.COMPOSER_DRAFT_FILE}?${new URLSearchParams({
          [COMPOSER_DRAFT_QUERY.WORKSPACE_ID]: workspaceId,
          [COMPOSER_DRAFT_QUERY.FILE_ID]: fileId,
        }).toString()}`;

      const read = yield* asked(owner, HTTP_METHOD.GET, filePath(fileId));
      expect(read).toEqual({ status: HOSTED_HTTP_STATUS.OK, answer: picture });

      const theirs = yield* asked(teammate, HTTP_METHOD.GET, filePath(fileId));
      expect(theirs.status).toBe(HOSTED_HTTP_STATUS.NOT_FOUND);

      const malformed = yield* asked(owner, HTTP_METHOD.GET, filePath("not-a-file-id"));
      expect(malformed.status).toBe(HOSTED_HTTP_STATUS.BAD_REQUEST);

      const [live] = yield* liveDraftsOf(owner);
      expect(live?.files).toEqual(written.draft.files);

      const keeping = (files: WireRecord[]) =>
        asked(owner, HTTP_METHOD.PUT, HOSTED_SERVICE_PATH.COMPOSER_DRAFTS, {
          workspaceId,
          placeKey: "agent:agent-1:thread-1",
          place: AGENT_PLACE,
          text: "Like this [Picture 1]",
          files,
          updatedAt: T2,
        });

      const twice = yield* keeping([{ id: fileId }, { id: fileId }]);
      expect(twice.status).toBe(HOSTED_HTTP_STATUS.BAD_REQUEST);

      const stale = yield* keeping([{ id: crypto.randomUUID() }, { id: fileId }]);
      expect(stale).toEqual({
        status: HOSTED_HTTP_STATUS.CONFLICT,
        answer: expect.objectContaining({ error: HOSTED_API_ERROR.UPLOAD_NOT_KEPT }),
      });

      const outsider = yield* openAccount;
      const storedBefore = blobs.objects.size;

      const intruding = yield* asked(
        outsider,
        HTTP_METHOD.PUT,
        HOSTED_SERVICE_PATH.COMPOSER_DRAFTS,
        {
          workspaceId,
          placeKey: "agent:agent-1:thread-1",
          place: AGENT_PLACE,
          text: "",
          files: [picture],
          updatedAt: T2,
        },
      );

      expect(intruding.status).toBe(HOSTED_HTTP_STATUS.NOT_FOUND);
      expect(blobs.objects.size).toBe(storedBefore);

      yield* asked(
        owner,
        HTTP_METHOD.DELETE,
        queryPath({
          [COMPOSER_DRAFT_QUERY.WORKSPACE_ID]: workspaceId,
          [COMPOSER_DRAFT_QUERY.PLACE_KEY]: "agent:agent-1:thread-1",
        }),
      );

      const gone = yield* asked(owner, HTTP_METHOD.GET, filePath(fileId));
      expect(gone.status).toBe(HOSTED_HTTP_STATUS.NOT_FOUND);
    }),
  );
});
