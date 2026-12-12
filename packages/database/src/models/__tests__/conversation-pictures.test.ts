import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { CONVERSATION_PICTURE_BOUNDS } from "@repo/features/conversation-picture-wire";
import { INBOX_IMAGE_TYPE } from "@repo/features/inbox-wire";
import { RECORDING_MARK_KIND, type RecordingMark } from "@repo/features/recording-wire";
import { MAX_MEDIA_FILE_BYTES, WEBM_TYPE } from "@repo/features/video-signature";
import { DateTime, Effect, Option } from "effect";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import { conversations, messages } from "../../schemas/storage.js";
import { CONVERSATION_KIND } from "../../storage-vocabulary.js";
import {
  getTestDB,
  openAccount,
  openAgentConversation,
  openWorkspace,
} from "../../testing/index.js";
import {
  appendRecordingMark,
  startRecordingSession,
  takeRecordingSessionMarks,
} from "../agent-recording-sessions.js";
import { readAttachmentBlobTombstones } from "../attachment-blob-tombstones.js";
import {
  keepConversationPicture,
  keepConversationPictures,
  type PictureToKeep,
  readConversationPicture,
  readConversationPictureMarks,
  readShownAgentPicture,
} from "../conversation-pictures.js";
import type { ConversationTarget } from "../writer.js";

const IMAGE_BYTES = CONVERSATION_PICTURE_BOUNDS.MAX_IMAGE_BYTES;

function picture(
  mark: number,
  byteCount: number,
  contentType: PictureToKeep["contentType"] = INBOX_IMAGE_TYPE.PNG,
): PictureToKeep {
  const id = randomUUID();

  return {
    stored: { id, blobKey: `attachments/${id}`, byteCount },
    sha256: mark.toString(16).padStart(64, "0"),
    contentType,
    width: 1200,
    height: 720,
  };
}

const openConversation = Effect.gen(function* () {
  const db = yield* Database;
  const userId = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });

  const [row] = yield* db
    .insert(conversations)
    .values({ userId, kind: CONVERSATION_KIND.AGENT })
    .returning({ id: conversations.id });

  expect(row).toBeDefined();
  const target: ConversationTarget = { userId, conversationId: row!.id };

  return target;
});

const OLD_BUDGET_BYTES = 200_000_000;

it.layer(getTestDB())("a transcript's pictures", (it) => {
  it.effect("past 200 MB, keeps a video of tens of MB and rolls no picture off", () =>
    Effect.gen(function* () {
      const target = yield* openConversation;

      const filled = yield* keepConversationPictures(
        target,
        Array.from({ length: OLD_BUDGET_BYTES / IMAGE_BYTES + 1 }, (_, index) =>
          picture(index, IMAGE_BYTES),
        ),
      );

      yield* TestClock.adjust("1 minute");

      const video = yield* keepConversationPicture(
        target,
        picture(9999, MAX_MEDIA_FILE_BYTES / 2, WEBM_TYPE),
      );

      expect(Option.isSome(filled) && Option.isSome(video)).toBe(true);

      if (Option.isNone(filled) || Option.isNone(video)) return;

      const kept = yield* Effect.forEach([...filled.value, video.value], ({ id }) =>
        Effect.map(readConversationPicture(target.conversationId, id), Option.isSome),
      );

      expect(kept.every(Boolean)).toBe(true);
      expect(yield* readAttachmentBlobTombstones(10)).toEqual([]);
    }),
  );

  it.effect("keeps a video up to the media file bound", () =>
    Effect.gen(function* () {
      const target = yield* openConversation;

      const kept = yield* keepConversationPicture(
        target,
        picture(30_000, MAX_MEDIA_FILE_BYTES, WEBM_TYPE),
      );

      expect(Option.isSome(kept)).toBe(true);
    }),
  );

  it.effect("stores recording marks on the attachment and isolates reads across accounts", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const owner = yield* openAccount;
      const other = yield* openAccount;
      const ownerOrg = yield* openWorkspace(owner);
      const otherOrg = yield* openWorkspace(other);
      const conversationId = yield* openAgentConversation(owner, ownerOrg);
      const target: ConversationTarget = { userId: owner, conversationId };

      const marks: readonly RecordingMark[] = [
        { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 0, text: "Sign in" },
        {
          kind: RECORDING_MARK_KIND.STEP,
          timeMs: 1200,
          text: "Submit form",
          note: "Validation passes",
        },
      ];

      const pic = picture(40_000, 10_000, WEBM_TYPE);

      const kept = yield* keepConversationPicture(target, {
        ...pic,
        marks,
      });

      expect(Option.isSome(kept)).toBe(true);

      if (Option.isNone(kept)) return;
      expect(kept.value.marks).toEqual(marks);

      const stored = yield* readConversationPicture(conversationId, kept.value.id);
      expect(Option.isSome(stored)).toBe(true);

      if (Option.isSome(stored)) expect(stored.value.marks).toEqual(marks);

      yield* db.insert(messages).values({
        id: randomUUID(),
        userId: owner,
        conversationId,
        seq: 1,
        clientId: randomUUID(),
        placedAt: yield* DateTime.nowAsDate,
        role: "assistant",
        parts: [
          {
            type: `tool-${AGENT_TOOL.SHOW_MEDIA}`,
            toolCallId: "call-1",
            state: "output-available",
            input: { images: [{ path: "recording.webm", caption: "Flow" }] },
            output: { pictures: [{ id: kept.value.id }] },
          },
        ],
      });

      const ownerRead = yield* readShownAgentPicture(
        { userId: owner, organizationId: ownerOrg },
        kept.value.id,
      );

      expect(Option.isSome(ownerRead)).toBe(true);

      if (Option.isSome(ownerRead)) expect(ownerRead.value.marks).toEqual(marks);

      const otherRead = yield* readShownAgentPicture(
        { userId: other, organizationId: otherOrg },
        kept.value.id,
      );

      expect(Option.isNone(otherRead)).toBe(true);

      const otherConversation = yield* openAgentConversation(other, otherOrg);
      expect(yield* readConversationPictureMarks(conversationId, pic.sha256)).toEqual(marks);
      expect(yield* readConversationPictureMarks(otherConversation, pic.sha256)).toEqual([]);
    }),
  );

  it.effect("tracks active recording session marks with elapsed time", () =>
    Effect.gen(function* () {
      const target = yield* openConversation;
      const startedAt = yield* DateTime.nowAsDate;

      expect(
        Option.isNone(
          yield* appendRecordingMark(
            target.conversationId,
            { kind: RECORDING_MARK_KIND.CHAPTER, text: "No session" },
            startedAt,
          ),
        ),
      ).toBe(true);

      yield* startRecordingSession(target.conversationId, "mac-1", startedAt);
      yield* TestClock.adjust("1500 millis");
      const atStep = yield* DateTime.nowAsDate;

      const added = yield* appendRecordingMark(
        target.conversationId,
        { kind: RECORDING_MARK_KIND.STEP, text: "Click save", note: "Toast shown" },
        atStep,
      );

      expect(Option.isSome(added)).toBe(true);

      if (Option.isSome(added)) {
        expect(added.value).toEqual({
          kind: RECORDING_MARK_KIND.STEP,
          timeMs: 1500,
          text: "Click save",
          note: "Toast shown",
        });
      }

      const taken = yield* takeRecordingSessionMarks(target.conversationId, "mac-1");
      expect(taken).toEqual([
        {
          kind: RECORDING_MARK_KIND.STEP,
          timeMs: 1500,
          text: "Click save",
          note: "Toast shown",
        },
      ]);

      expect(yield* takeRecordingSessionMarks(target.conversationId, "mac-1")).toEqual([]);
    }),
  );
});
