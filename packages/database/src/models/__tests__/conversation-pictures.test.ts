import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { CONVERSATION_PICTURE_BOUNDS } from "@repo/features/conversation-picture-wire";
import { INBOX_IMAGE_TYPE } from "@repo/features/inbox-wire";
import { RECORDING_MARK_KIND, type RecordingMark } from "@repo/features/recording-wire";
import { MAX_MEDIA_FILE_BYTES, WEBM_TYPE } from "@repo/features/video-signature";
import { eq } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { organization } from "../../schemas/auth.js";
import { messages } from "../../schemas/storage.js";
import {
  getTestDB,
  openAccount,
  openAgentConversation,
  openAgentOnOwnTask,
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
  listShownAgentPictures,
  type PictureToKeep,
  readConversationPicture,
  readConversationPictureMarks,
  readOwnConversationPicture,
  readShownAgentPicture,
  readWorkspaceShownPicture,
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
  const userId = yield* openAccount;
  const organizationId = yield* openWorkspace(userId);

  const target: ConversationTarget = {
    userId,
    conversationId: yield* openAgentConversation(userId, organizationId),
  };

  return { ...target, organizationId };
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

  it.effect("goes with its agent's workspace, its stored object left for the sweep", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const { organizationId, ...target } = yield* openConversation;
      const shown = picture(20_000, 6);
      yield* keepConversationPicture(target, shown);

      yield* db.delete(organization).where(eq(organization.id, organizationId));

      expect(yield* readConversationPicture(target.conversationId, shown.stored.id)).toEqual(
        Option.none(),
      );
      expect((yield* readAttachmentBlobTombstones(10)).map(({ key }) => key)).toEqual([
        shown.stored.blobKey,
      ]);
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

  it.effect(
    "lists the pictures an agent showed, by when it last showed them, within the calls named, to members of its workspace only",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const owner = yield* openAccount;
        const other = yield* openAccount;
        const ownerOrg = yield* openWorkspace(owner);
        const otherOrg = yield* openWorkspace(other);
        const agentId = yield* openAgentOnOwnTask(owner, ownerOrg);

        const [row] = yield* db
          .select({ conversationId: agentTable.conversationId })
          .from(agentTable)
          .where(eq(agentTable.id, agentId));

        expect(row).toBeDefined();

        if (row === undefined) return;
        const conversationId = row.conversationId;
        const target: ConversationTarget = { userId: owner, conversationId };
        let seq = 0;

        const keep = (mark: number) =>
          Effect.gen(function* () {
            yield* TestClock.adjust("1 second");

            return Option.getOrThrow(yield* keepConversationPicture(target, picture(mark, 100))).id;
          });

        const showPart = (callId: string, pictureId: string) => ({
          type: `tool-${AGENT_TOOL.SHOW_MEDIA}` as const,
          toolCallId: callId,
          state: "output-available" as const,
          input: { images: [{ path: "shot.png", caption: "Shot" }] },
          output: { pictures: [{ id: pictureId }] },
        });

        const say = (parts: (typeof messages.$inferInsert)["parts"]) =>
          Effect.gen(function* () {
            const messageId = randomUUID();
            seq += 1;

            yield* db.insert(messages).values({
              id: messageId,
              userId: owner,
              conversationId,
              seq,
              clientId: randomUUID(),
              placedAt: yield* DateTime.nowAsDate,
              role: "assistant",
              parts,
            });

            return messageId;
          });

        const first = yield* keep(50_000);
        const second = yield* keep(50_001);
        const beside = yield* keep(50_002);
        const third = yield* keep(50_003);
        const firstMessage = yield* say([showPart("call", first)]);
        const secondMessage = yield* say([showPart("call", second), showPart("other", beside)]);
        yield* say([showPart("call", third)]);
        yield* keep(50_100);
        const reader = { userId: owner, organizationId: ownerOrg, agentId };
        const ids = (lines: readonly { readonly id: string }[]) => lines.map(({ id }) => id);
        const newest = Effect.map(listShownAgentPictures({ ...reader, limit: 1 }), ids);

        expect(ids(yield* listShownAgentPictures({ ...reader, limit: 10 }))).toHaveLength(4);
        expect(yield* newest).toEqual([third]);

        expect(
          ids(
            yield* listShownAgentPictures({
              ...reader,
              calls: [{ messageId: secondMessage, callId: "call" }],
              limit: 10,
            }),
          ),
        ).toEqual([second]);

        expect(
          ids(
            yield* listShownAgentPictures({
              ...reader,
              calls: [{ messageId: firstMessage, callId: "other" }],
              limit: 10,
            }),
          ),
        ).toEqual([]);

        yield* keep(50_000);
        expect(yield* newest).toEqual([third]);
        yield* say([showPart("again", first)]);
        expect(yield* newest).toEqual([first]);

        expect(
          yield* listShownAgentPictures({
            userId: other,
            organizationId: otherOrg,
            agentId,
            limit: 5,
          }),
        ).toEqual([]);

        expect(
          yield* listShownAgentPictures({
            userId: other,
            organizationId: ownerOrg,
            agentId,
            limit: 5,
          }),
        ).toEqual([]);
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

  it.effect(
    "reads a video's last show_media comparison from assistant messages, and none for an image",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const owner = yield* openAccount;
        const orgId = yield* openWorkspace(owner);
        const agentId = yield* openAgentOnOwnTask(owner, orgId);

        const [row] = yield* db
          .select({ conversationId: agentTable.conversationId })
          .from(agentTable)
          .where(eq(agentTable.id, agentId));

        expect(row).toBeDefined();

        if (row === undefined) return;
        const conversationId = row.conversationId;
        const target: ConversationTarget = { userId: owner, conversationId };

        const before = yield* keepConversationPicture(target, picture(60_001, 4096, WEBM_TYPE));
        const after = yield* keepConversationPicture(target, picture(60_002, 4096, WEBM_TYPE));

        const image = yield* keepConversationPicture(
          target,
          picture(60_003, 4096, INBOX_IMAGE_TYPE.PNG),
        );

        expect(Option.isSome(before) && Option.isSome(after) && Option.isSome(image)).toBe(true);

        if (Option.isNone(before) || Option.isNone(after) || Option.isNone(image)) return;

        const comparison = { beforeId: before.value.id, beforeLabel: "main", afterLabel: "pr" };
        const staleComparison = { beforeId: image.value.id, beforeLabel: "stale" };
        const userComparison = { beforeId: before.value.id, beforeLabel: "user" };

        yield* db.insert(messages).values([
          {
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
                toolCallId: "show-stale",
                state: "output-available",
                input: {},
                output: { pictures: [{ id: after.value.id, comparison: staleComparison }] },
              },
              {
                type: `tool-${AGENT_TOOL.SHOW_MEDIA}`,
                toolCallId: "show-1",
                state: "output-available",
                input: {},
                output: {
                  pictures: [
                    { id: after.value.id, comparison },
                    { id: image.value.id, comparison },
                  ],
                },
              },
            ],
          },
          {
            id: randomUUID(),
            userId: owner,
            conversationId,
            seq: 2,
            clientId: randomUUID(),
            placedAt: yield* DateTime.nowAsDate,
            role: "user",
            parts: [
              {
                type: `tool-${AGENT_TOOL.SHOW_MEDIA}`,
                toolCallId: "show-user",
                state: "output-available",
                input: {},
                output: {
                  pictures: [{ id: after.value.id, comparison: userComparison }],
                },
              },
            ],
          },
        ]);

        const reader = { userId: owner, organizationId: orgId };
        const ownVideo = yield* readOwnConversationPicture(conversationId, after.value.id);
        const ownImage = yield* readOwnConversationPicture(conversationId, image.value.id);
        const shownVideo = yield* readShownAgentPicture(reader, after.value.id);
        const shownImage = yield* readShownAgentPicture(reader, image.value.id);
        const workspaceVideo = yield* readWorkspaceShownPicture(reader, after.value.id);
        const workspaceImage = yield* readWorkspaceShownPicture(reader, image.value.id);

        expect(Option.isSome(ownVideo) && ownVideo.value.comparison).toEqual(comparison);
        expect(Option.isSome(ownImage) && ownImage.value.comparison).toBeUndefined();
        expect(Option.isSome(shownVideo) && shownVideo.value.comparison).toEqual(comparison);
        expect(Option.isSome(shownImage) && shownImage.value.comparison).toBeUndefined();
        expect(Option.isSome(workspaceVideo) && workspaceVideo.value.comparison).toEqual(
          comparison,
        );
        expect(Option.isSome(workspaceImage) && workspaceImage.value.comparison).toBeUndefined();
      }),
  );
});
