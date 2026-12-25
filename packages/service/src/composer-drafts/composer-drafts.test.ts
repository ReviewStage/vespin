import { expect, it } from "@effect/vitest";
import { readAttachmentBlobTombstones } from "@repo/database/models/attachment-blob-tombstones";
import {
  deleteComposerDraft,
  readComposerDraftFile,
  upsertComposerDraft,
} from "@repo/database/models/composer-drafts";
import {
  getTestDB,
  joinWorkspace,
  leaveWorkspace,
  openAccount,
  openWorkspace,
} from "@repo/database/testing";
import { AGENT_ATTACHMENT_TYPE, AGENT_BOUNDS } from "@repo/features/agent-wire";
import { COMPOSER_DRAFT_PLACE } from "@repo/features/composer-draft-wire";
import { INBOX_REPLY } from "@repo/features/inbox-wire";
import { Effect, Option } from "effect";
import { listComposerDrafts } from "../live/reads/composer-drafts.js";

const T1 = new Date("2026-12-11T10:00:00.000Z");
const T2 = new Date("2026-12-11T10:05:00.000Z");
const T3 = new Date("2026-12-11T10:10:00.000Z");
const T4 = new Date("2026-12-11T10:15:00.000Z");
const BEFORE_FAR_FUTURE = new Date("2099-01-01T00:00:00.000Z");
const FAR_FUTURE = new Date("2100-01-01T00:00:00.000Z");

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

function storedPicture(name: string) {
  const id = crypto.randomUUID();

  return {
    stored: { id, blobKey: `attachments/${id}`, byteCount: 5 },
    name,
    contentType: AGENT_ATTACHMENT_TYPE.PNG,
  };
}

it.layer(getTestDB())("composer drafts", (it) => {
  it.effect(
    "keep a draft's files with the put that wins, read them only as their owner, and let them go with the draft",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const teammate = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);
        yield* joinWorkspace(workspaceId, teammate);
        const first = storedPicture("Picture 1");
        const second = storedPicture("Picture 2");

        const put = (files: Parameters<typeof upsertComposerDraft>[1]["files"], updatedAt: Date) =>
          upsertComposerDraft(owner, {
            organizationId: workspaceId,
            placeKey: "agent:agent-1:thread-1",
            place: AGENT_PLACE,
            text: "Like this [Picture 1]",
            files,
            updatedAt,
          });

        const created = Option.getOrThrow(yield* put([first, second], T1));
        expect(created.draft.files).toEqual([
          { id: first.stored.id, name: "Picture 1", mediaType: "image/png", byteCount: 5 },
          { id: second.stored.id, name: "Picture 2", mediaType: "image/png", byteCount: 5 },
        ]);

        const textOnly = Option.getOrThrow(
          yield* upsertComposerDraft(owner, {
            organizationId: workspaceId,
            placeKey: "agent:agent-1:thread-1",
            place: AGENT_PLACE,
            text: "Like this, please [Picture 1]",
            updatedAt: T2,
          }),
        );

        expect(textOnly.draft.files?.map((file) => file.id)).toEqual([
          first.stored.id,
          second.stored.id,
        ]);

        const stale = Option.getOrThrow(yield* put([], T1));
        expect(stale.draft.files?.length).toBe(2);

        const trimmed = Option.getOrThrow(yield* put([{ id: second.stored.id }], T3));
        expect(trimmed.draft.files?.map((file) => file.id)).toEqual([second.stored.id]);
        expect(
          Option.isNone(yield* readComposerDraftFile(owner, workspaceId, first.stored.id)),
        ).toBe(true);

        const gone = yield* Effect.flip(
          put([{ id: first.stored.id }, { id: second.stored.id }], T4),
        );

        expect(gone._tag).toBe("ComposerDraftFileGone");

        const huge = storedPicture("Huge");

        const oversized = yield* Effect.flip(
          put(
            [
              {
                ...huge,
                stored: { ...huge.stored, byteCount: AGENT_BOUNDS.MAX_ATTACHMENTS_BYTES },
              },
              { id: second.stored.id },
            ],
            T4,
          ),
        );

        expect(oversized._tag).toBe("ComposerDraftFilesTooLarge");

        const [kept] = yield* listComposerDrafts(owner, workspaceId);
        expect(kept?.updatedAt).toBe(T3.getTime());
        expect(kept?.files?.map((file) => file.id)).toEqual([second.stored.id]);

        const read = yield* readComposerDraftFile(owner, workspaceId, second.stored.id);
        expect(Option.getOrThrow(read)).toMatchObject({
          name: "Picture 2",
          contentType: "image/png",
          body: { blobKey: second.stored.blobKey },
        });
        expect(
          Option.isNone(yield* readComposerDraftFile(teammate, workspaceId, second.stored.id)),
        ).toBe(true);

        yield* deleteComposerDraft(owner, workspaceId, "agent:agent-1:thread-1");
        expect(
          Option.isNone(yield* readComposerDraftFile(owner, workspaceId, second.stored.id)),
        ).toBe(true);

        const tombstoned = (yield* readAttachmentBlobTombstones(100)).map((each) => each.key);
        expect(tombstoned).toEqual(
          expect.arrayContaining([first.stored.blobKey, second.stored.blobKey]),
        );
      }),
  );

  it.effect(
    "upsert agent and inbox drafts with staged ask picks and enforce last-write-wins by updatedAt",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);

        const created = Option.getOrThrow(
          yield* upsertComposerDraft(owner, {
            organizationId: workspaceId,
            placeKey: "inbox:item-1",
            place: INBOX_PLACE,
            text: "Looks good, ship it",
            choices: ["Option A"],
            values: [{ label: "Env", value: "prod" }],
            steps: [0, 2],
            press: INBOX_REPLY.CHOSE,
            revision: 3,
            updatedAt: T2,
          }),
        );

        expect(created.txid).toBeDefined();
        expect(created.draft).toMatchObject({
          organizationId: workspaceId,
          placeKey: "inbox:item-1",
          place: INBOX_PLACE,
          text: "Looks good, ship it",
          choices: ["Option A"],
          values: [{ label: "Env", value: "prod" }],
          steps: [0, 2],
          press: INBOX_REPLY.CHOSE,
          revision: 3,
          updatedAt: T2,
        });

        const stale = Option.getOrThrow(
          yield* upsertComposerDraft(owner, {
            organizationId: workspaceId,
            placeKey: "inbox:item-1",
            place: INBOX_PLACE,
            text: "Stale edit",
            updatedAt: T1,
          }),
        );

        expect(stale.txid).toBeUndefined();
        expect(stale.draft.id).toBe(created.draft.id);
        expect(stale.draft.text).toBe("Looks good, ship it");
        expect(stale.draft.updatedAt).toEqual(T2);

        const newer = Option.getOrThrow(
          yield* upsertComposerDraft(owner, {
            organizationId: workspaceId,
            placeKey: "inbox:item-1",
            place: INBOX_PLACE,
            text: "Updated edit",
            choices: ["Option B"],
            values: null,
            steps: null,
            press: INBOX_REPLY.ANSWERED,
            revision: 4,
            updatedAt: T3,
          }),
        );

        expect(newer.txid).toBeDefined();
        expect(newer.draft.id).toBe(created.draft.id);
        expect(newer.draft.text).toBe("Updated edit");
        expect(newer.draft.choices).toEqual(["Option B"]);
        expect(newer.draft.values).toBeNull();
        expect(newer.draft.updatedAt).toEqual(T3);

        const agentDraft = Option.getOrThrow(
          yield* upsertComposerDraft(owner, {
            organizationId: workspaceId,
            placeKey: "agent:agent-1:thread-1",
            place: AGENT_PLACE,
            text: "Hey [@Dean](https://vespin.dev/stage/person/1)",
            updatedAt: T1,
          }),
        );

        expect(agentDraft.txid).toBeDefined();

        const listed = yield* listComposerDrafts(owner, workspaceId);
        expect(listed.map((row) => row.placeKey)).toEqual([
          "inbox:item-1",
          "agent:agent-1:thread-1",
        ]);
      }),
  );

  it.effect(
    "delete unconditionally or with an updatedAt guard that refuses an older put after it",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);

        yield* upsertComposerDraft(owner, {
          organizationId: workspaceId,
          placeKey: "agent:agent-1",
          place: AGENT_PLACE,
          text: "Draft",
          updatedAt: T2,
        });

        const staleDelete = Option.getOrThrow(
          yield* deleteComposerDraft(owner, workspaceId, "agent:agent-1", T1),
        );

        expect(staleDelete.txid).toBeUndefined();
        expect((yield* listComposerDrafts(owner, workspaceId)).length).toBe(1);

        const currentDelete = Option.getOrThrow(
          yield* deleteComposerDraft(owner, workspaceId, "agent:agent-1", T2),
        );

        expect(currentDelete.txid).toBeDefined();
        expect(yield* listComposerDrafts(owner, workspaceId)).toEqual([]);

        const missingDelete = Option.getOrThrow(
          yield* deleteComposerDraft(owner, workspaceId, "agent:agent-1"),
        );

        expect(missingDelete.txid).toBeUndefined();

        const putLandingAfterSend = yield* Effect.flip(
          upsertComposerDraft(owner, {
            organizationId: workspaceId,
            placeKey: "agent:agent-1",
            place: AGENT_PLACE,
            text: "Dra",
            updatedAt: T1,
          }),
        );

        expect(putLandingAfterSend._tag).toBe("ComposerDraftCleared");
        expect(yield* listComposerDrafts(owner, workspaceId)).toEqual([]);

        const nextDraft = Option.getOrThrow(
          yield* upsertComposerDraft(owner, {
            organizationId: workspaceId,
            placeKey: "agent:agent-1",
            place: AGENT_PLACE,
            text: "Next draft",
            updatedAt: T3,
          }),
        );

        expect(nextDraft.draft.text).toBe("Next draft");

        yield* deleteComposerDraft(owner, workspaceId, "agent:agent-1", FAR_FUTURE);

        const afterFastClockClear = Option.getOrThrow(
          yield* upsertComposerDraft(owner, {
            organizationId: workspaceId,
            placeKey: "agent:agent-1",
            place: AGENT_PLACE,
            text: "Typed after a fast clock's clear",
            updatedAt: BEFORE_FAR_FUTURE,
          }),
        );

        expect(afterFastClockClear.draft.text).toBe("Typed after a fast clock's clear");
      }),
  );

  it.effect("isolate drafts across users in the same workspace and across workspaces", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const teammate = yield* openAccount;
      const outsider = yield* openAccount;
      const orgA = yield* openWorkspace(owner);
      const orgB = yield* openWorkspace(owner);
      yield* joinWorkspace(orgA, teammate);

      const ownerInA = Option.getOrThrow(
        yield* upsertComposerDraft(owner, {
          organizationId: orgA,
          placeKey: "agent:shared",
          place: AGENT_PLACE,
          text: "Owner in A",
          updatedAt: T1,
        }),
      );

      yield* upsertComposerDraft(owner, {
        organizationId: orgB,
        placeKey: "agent:shared",
        place: AGENT_PLACE,
        text: "Owner in B",
        updatedAt: T2,
      });

      expect(yield* listComposerDrafts(teammate)).toEqual([]);
      expect(yield* listComposerDrafts(outsider)).toEqual([]);

      const outsiderWrite = yield* upsertComposerDraft(outsider, {
        organizationId: orgA,
        placeKey: "agent:shared",
        place: AGENT_PLACE,
        text: "Outsider",
        updatedAt: T3,
      });

      expect(Option.isNone(outsiderWrite)).toBe(true);

      const outsiderDelete = yield* deleteComposerDraft(outsider, orgA, "agent:shared");
      expect(Option.isNone(outsiderDelete)).toBe(true);

      const teammateWrite = Option.getOrThrow(
        yield* upsertComposerDraft(teammate, {
          organizationId: orgA,
          placeKey: "agent:shared",
          place: AGENT_PLACE,
          text: "Teammate in A",
          updatedAt: T3,
        }),
      );

      expect(teammateWrite.draft.id).not.toBe(ownerInA.draft.id);
      expect((yield* listComposerDrafts(owner, orgA)).map((row) => row.text)).toEqual([
        "Owner in A",
      ]);
      expect((yield* listComposerDrafts(owner, orgB)).map((row) => row.text)).toEqual([
        "Owner in B",
      ]);
      expect((yield* listComposerDrafts(owner)).map((row) => row.text)).toEqual([
        "Owner in B",
        "Owner in A",
      ]);
      expect((yield* listComposerDrafts(teammate, orgA)).map((row) => row.text)).toEqual([
        "Teammate in A",
      ]);

      yield* leaveWorkspace(orgA, teammate);
      expect(yield* listComposerDrafts(teammate)).toEqual([]);
      expect(Option.isNone(yield* deleteComposerDraft(teammate, orgA, "agent:shared"))).toBe(true);
    }),
  );
});
