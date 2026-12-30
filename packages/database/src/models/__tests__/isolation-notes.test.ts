import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "@effect/vitest";
import { AGENT_ATTACHMENT_TYPE, AGENT_KIND } from "@repo/features/agent-wire";
import { CONVERSATION_MEDIA_TYPE } from "@repo/features/conversation-picture-wire";
import type { DescriptionFile } from "@repo/features/description-attachment-wire";
import {
  DESCRIPTION_COMMENT_ACTION,
  DESCRIPTION_COMMENT_ACTOR,
  DESCRIPTION_COMMENT_ENTRY,
  DESCRIPTION_COMMENT_REFUSAL,
  DESCRIPTION_COMMENT_SCOPE,
  DESCRIPTION_COMMENT_STATUS,
  type DescriptionCommentStartRequest,
  type DescriptionCommentThread,
} from "@repo/features/description-comment-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { MEMORY_BOUNDS, MEMORY_RECALL_WINDOW_DAYS } from "@repo/features/memory-wire";
import {
  agentPageOwner,
  PAGE_SHOWER,
  type PageOwner,
  taskPageOwner,
} from "@repo/features/page-wire";
import { PICTURE_TYPE, type Picture } from "@repo/features/picture-wire";
import { READ_MARK } from "@repo/features/read-mark";
import { asc, eq } from "drizzle-orm";
import { Clock, Duration, Effect, Option } from "effect";
import { TestClock } from "effect/testing";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { agentTable } from "../../schemas/agent.js";
import { attachment, descriptionCommentThread } from "../../schemas/attachment.js";
import { user } from "../../schemas/auth.js";
import { memory, memoryRecall } from "../../schemas/memory.js";
import { task } from "../../schemas/task.js";
import { CONVERSATION_RUNTIME } from "../../storage-vocabulary.js";
import {
  createTask,
  getTestDB,
  joinWorkspace,
  openAccount,
  openAgentOnOwnTask,
  openChiefOfStaff,
  openManagerAgent,
  openTaskAgent,
  openWorkspace,
  startTask,
  storedAttachmentOf,
  updateTask,
  WORKSPACE_ROLE,
  workspaceDb,
} from "../../testing/index.js";
import { THREAD_KIND } from "../../thread-read-vocabulary.js";
import { markAgentRead } from "../agent-chat-reads.js";
import { createAgent, deleteAgent } from "../agent-store.js";
import type { DescriptionCommentWriterRef } from "../comment-thread-rows.js";
import {
  DESCRIPTION_COMMENT_OUTCOME,
  type DescriptionCommentOutcome,
} from "../comment-thread-writes.js";
import {
  actOnCommentThread,
  markCommentThread,
  readCommentThread,
  readCommentThreadFile,
  readCommentThreadHome,
  readCommentVersions,
} from "../comment-threads.js";
import { keepConversationPicture } from "../conversation-pictures.js";
import {
  DESCRIPTION_ATTACHMENT_KEEP,
  type DescriptionAttachmentToKeep,
  keepDescriptionAttachment as keepStored,
  readDescriptionAttachment,
} from "../description-attachments.js";
import {
  actOnDescriptionCommentThread,
  moveDescriptionCommentAnchors,
  readDescriptionCommentFile,
  readDescriptionCommentThreads,
  readTaskMediaCommentCounts,
  startDescriptionCommentThread,
} from "../description-comments.js";
import {
  deleteDroppedManagerChat,
  editManagerChatMessage,
  MANAGER_CHAT_OUTCOME,
  type ManagerChatOutcome,
  type ManagerChatWrite,
  readManagerChatMessage,
  readManagerChatPage,
  writeManagerChatMessage,
} from "../manager-chat-messages.js";
import {
  readCommentedPicture,
  readMediaCommentCounts,
  readMediaCommentThreads,
  readMediaCopiesCommentThreads,
  startMediaCommentThread,
} from "../media-comments.js";
import {
  logMemoryRecalls,
  MEMORY_RECALL_PRUNE,
  pruneMemoryRecalls,
  tallyMemoryRecalls,
} from "../memory-recall-store.js";
import {
  countMemoriesIn,
  forgetMemory,
  listMemories,
  MEMORY_FORGET,
  MEMORY_OUTCOME,
  MEMORY_SCOPE,
  type MemoryOutcome,
  readMemorySources,
  rememberMemory,
} from "../memory-store.js";
import { deleteWorkspaceRows } from "../organization-store.js";
import {
  pageCommentStamps,
  readPageCommentCounts,
  readPageCommentThreads,
  startPageCommentThread,
} from "../page-comments.js";
import { readPageById, writePage } from "../task-pages.js";
import { saveDescriptionText } from "../task-store.js";
import { markThreadUnread, readThreadMarks } from "../thread-reads.js";

it.layer(getTestDB())(
  "a description's notes, a Manager's chat, and a workspace's memory, which no account outside them reads or writes",
  (it) => {
    describe("a description's pictures", () => {
      const PICTURE: Picture = {
        contentType: PICTURE_TYPE.PNG,
        bytes: Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]),
      };

      const openSharedTask = Effect.gen(function* () {
        const owner = yield* openAccount;
        const teammate = yield* openAccount;
        const outsider = yield* openAccount;
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, teammate);

        const { id: taskId } = yield* createTask(owner, {
          organizationId: workspace,
          name: "Invites",
        });

        return { owner, teammate, outsider, taskId };
      });

      function keepDescriptionAttachment(
        userId: string,
        taskId: string,
        file: DescriptionFile,
        phoneCopy?: Uint8Array,
      ) {
        const toKeep: DescriptionAttachmentToKeep = {
          contentType: file.contentType,
          stored: storedAttachmentOf(file.bytes.length, phoneCopy?.length),
        };

        return Effect.flatMap(memberDb(userId), (db) => keepStored(db, taskId, toKeep));
      }

      function keptId(kept: { readonly status: string; readonly id?: string }): string {
        assert.equal(kept.status, DESCRIPTION_ATTACHMENT_KEEP.KEPT);
        assert.ok(kept.id);

        return kept.id;
      }

      it.effect(
        "a picture a teammate pasted reads for every member of the plan's workspace, and as nothing for anyone else",
        () =>
          Effect.gen(function* () {
            const { owner, teammate, outsider, taskId } = yield* openSharedTask;

            const id = keptId(yield* keepDescriptionAttachment(teammate, taskId, PICTURE));

            const read = yield* readDescriptionAttachment(owner, taskId, id);
            assert.ok(Option.isSome(read));
            assert.equal(read.value.contentType, PICTURE_TYPE.PNG);
            assert.equal(read.value.body.blobKey, `attachments/${id}`);
            assert.ok(Option.isNone(yield* readDescriptionAttachment(outsider, taskId, id)));
            assert.equal(
              (yield* keepDescriptionAttachment(outsider, taskId, PICTURE)).status,
              DESCRIPTION_ATTACHMENT_KEEP.NO_TASK,
            );
          }),
      );
    });

    describe("a description's comment threads", () => {
      const DESCRIPTION_TEXT =
        "## Goal\n\nAn admin invites a teammate by email, and the invite lands as a single-use link that expires in seven days.\n\n## Approach\n\nAdmins can withdraw an invite from the members page. A withdrawn link never grants access again.\n";

      const openAccount = (name: string) =>
        Effect.gen(function* () {
          const db = yield* Database;
          const id = `user-${randomUUID()}`;
          yield* db.insert(user).values({ id, name, email: `${id}@app.test` });

          return id;
        });

      const openSharedTask = Effect.gen(function* () {
        const owner = yield* openAccount("Dean Stratakos");
        const teammate = yield* openAccount("Charles Pan");
        const outsider = yield* openAccount("Someone Else");
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, teammate);

        const { id: taskId } = yield* createTask(owner, {
          organizationId: workspace,
          name: "Invites",
        });

        yield* saveDescriptionText(yield* memberDb(owner), taskId, DESCRIPTION_TEXT);

        return { owner, teammate, outsider, taskId, workspace };
      });

      const openAgent = (owner: string, taskId: string) =>
        Effect.map(
          createAgent(owner, {
            taskId,
            idempotencyKey: randomUUID(),
            model: "anthropic/claude-opus-5.5",
            effort: "high",
            descriptionSnapshot: DESCRIPTION_TEXT,
            prompt: null,
            repository: null,
            runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          }),
          (created) => Option.getOrThrow(created).agent.id,
        );

      const member = (userId: string): DescriptionCommentWriterRef => ({
        actor: DESCRIPTION_COMMENT_ACTOR.MEMBER,
        userId,
      });

      function startOn(
        text: string,
        words: string,
        comment: string,
      ): Omit<DescriptionCommentStartRequest, "attachments"> {
        const from = text.indexOf(words);
        assert.ok(from >= 0);

        return {
          clientKey: randomUUID(),
          scope: DESCRIPTION_COMMENT_SCOPE.WORDS,
          quote: words,
          anchor: { from, to: from + words.length },
          text,
          words: comment,
        };
      }

      function threadOf(outcome: DescriptionCommentOutcome): DescriptionCommentThread {
        assert.equal(outcome.status, DESCRIPTION_COMMENT_OUTCOME.DONE);
        assert.ok("thread" in outcome.answer, JSON.stringify(outcome.answer));

        return outcome.answer.thread;
      }

      function withoutTxid(outcome: DescriptionCommentOutcome): DescriptionCommentOutcome {
        if (outcome.status !== DESCRIPTION_COMMENT_OUTCOME.DONE) return outcome;
        const { txid: _txid, ...said } = outcome;

        return said;
      }

      function anchoredIn(
        text: string,
        thread: DescriptionCommentThread | undefined,
      ): string | undefined {
        return thread?.anchor === undefined
          ? undefined
          : text.slice(thread.anchor.from, thread.anchor.to);
      }

      const readOne = (userId: string, taskId: string) =>
        Effect.map(
          Effect.flatMap(memberDb(userId), (db) => readDescriptionCommentThreads(db, taskId)),
          (threads) => Option.getOrThrow(threads)[0],
        );

      it.effect(
        "a thread a teammate started reads for every member, naming its writer, and as no plan for anyone else",
        () =>
          Effect.gen(function* () {
            const { owner, teammate, outsider, taskId } = yield* openSharedTask;

            const started = threadOf(
              yield* startDescriptionCommentThread(
                member(teammate),
                taskId,
                startOn(DESCRIPTION_TEXT, "seven days", "Should this be a setting?"),
              ),
            );

            const read = yield* readOne(owner, taskId);
            assert.equal(read?.id, started.id);
            assert.equal(anchoredIn(DESCRIPTION_TEXT, read), "seven days");
            assert.equal(read?.section, "Goal");
            assert.equal(read?.status, DESCRIPTION_COMMENT_STATUS.OPEN);
            assert.deepEqual(
              read?.entries.map((entry) => [entry.kind, entry.writer.by?.name, entry.words]),
              [[DESCRIPTION_COMMENT_ENTRY.COMMENT, "Charles Pan", "Should this be a setting?"]],
            );
            assert.ok(
              Option.isNone(
                yield* readDescriptionCommentThreads(yield* memberDb(outsider), taskId),
              ),
            );
            assert.equal(
              (yield* startDescriptionCommentThread(
                member(outsider),
                taskId,
                startOn(DESCRIPTION_TEXT, "teammate", "Hi"),
              )).status,
              DESCRIPTION_COMMENT_OUTCOME.NO_TASK,
            );
          }),
      );

      it.effect(
        "a thread started under an id its starter chose answers the starter's retry, and refuses a teammate as taken",
        () =>
          Effect.gen(function* () {
            const { owner, teammate, taskId } = yield* openSharedTask;
            const id = randomUUID();

            const asked = {
              ...startOn(DESCRIPTION_TEXT, "email", "Or a link?"),
              id,
              clientKey: id,
            };

            const started = threadOf(
              yield* startDescriptionCommentThread(member(owner), taskId, asked),
            );

            assert.equal(started.id, id);
            assert.equal(
              threadOf(yield* startDescriptionCommentThread(member(owner), taskId, asked)).id,
              id,
            );
            assert.deepEqual(
              yield* startDescriptionCommentThread(member(teammate), taskId, {
                ...asked,
                words: "Mine now",
              }),
              { status: DESCRIPTION_COMMENT_OUTCOME.ID_TAKEN },
            );
            assert.deepEqual(
              yield* startDescriptionCommentThread(member(teammate), taskId, {
                ...asked,
                clientKey: randomUUID(),
              }),
              { status: DESCRIPTION_COMMENT_OUTCOME.ID_TAKEN },
            );

            const theirs = startOn(DESCRIPTION_TEXT, "invite", "Mine");

            const their = threadOf(
              yield* startDescriptionCommentThread(member(teammate), taskId, theirs),
            );

            const replyKey = randomUUID();

            yield* actOnDescriptionCommentThread(member(owner), taskId, their.id, {
              action: DESCRIPTION_COMMENT_ACTION.REPLY,
              clientKey: replyKey,
              words: "Agreed.",
            });
            assert.deepEqual(
              yield* startDescriptionCommentThread(member(teammate), taskId, { ...theirs, id }),
              { status: DESCRIPTION_COMMENT_OUTCOME.ID_TAKEN },
            );
            assert.deepEqual(
              yield* startDescriptionCommentThread(member(owner), taskId, {
                ...asked,
                id: replyKey,
                clientKey: replyKey,
              }),
              { status: DESCRIPTION_COMMENT_OUTCOME.ID_TAKEN },
            );
          }),
      );

      it.effect(
        "any member resolves and reopens a thread, each said in it, and only a comment's writer edits or deletes it",
        () =>
          Effect.gen(function* () {
            const { owner, teammate, taskId } = yield* openSharedTask;

            const started = threadOf(
              yield* startDescriptionCommentThread(
                member(teammate),
                taskId,
                startOn(DESCRIPTION_TEXT, "email", "Or a link?"),
              ),
            );

            const [comment] = started.entries;
            assert.ok(comment);

            const replied = threadOf(
              yield* actOnDescriptionCommentThread(member(owner), taskId, started.id, {
                action: DESCRIPTION_COMMENT_ACTION.REPLY,
                clientKey: randomUUID(),
                words: "Email, for v1.",
              }),
            );

            const resolved = threadOf(
              yield* actOnDescriptionCommentThread(member(owner), taskId, started.id, {
                action: DESCRIPTION_COMMENT_ACTION.RESOLVE,
              }),
            );

            const reopened = threadOf(
              yield* actOnDescriptionCommentThread(member(teammate), taskId, started.id, {
                action: DESCRIPTION_COMMENT_ACTION.REOPEN,
              }),
            );

            assert.equal(replied.entries.length, 2);
            assert.equal(resolved.status, DESCRIPTION_COMMENT_STATUS.RESOLVED);
            assert.equal(reopened.status, DESCRIPTION_COMMENT_STATUS.OPEN);
            assert.deepEqual(
              reopened.entries.map((entry) => [entry.kind, entry.writer.by?.name]),
              [
                [DESCRIPTION_COMMENT_ENTRY.COMMENT, "Charles Pan"],
                [DESCRIPTION_COMMENT_ENTRY.COMMENT, "Dean Stratakos"],
                [DESCRIPTION_COMMENT_ENTRY.RESOLVED, "Dean Stratakos"],
                [DESCRIPTION_COMMENT_ENTRY.REOPENED, "Charles Pan"],
              ],
            );
            assert.deepEqual(
              yield* actOnDescriptionCommentThread(member(owner), taskId, started.id, {
                action: DESCRIPTION_COMMENT_ACTION.EDIT,
                entry: comment.id,
                words: "Mine now",
              }),
              {
                status: DESCRIPTION_COMMENT_OUTCOME.DONE,
                answer: { refused: DESCRIPTION_COMMENT_REFUSAL.NOT_YOURS },
              },
            );

            const edited = threadOf(
              yield* actOnDescriptionCommentThread(member(teammate), taskId, started.id, {
                action: DESCRIPTION_COMMENT_ACTION.EDIT,
                entry: comment.id,
                words: "Or a link, too?",
              }),
            );

            assert.equal(edited.entries[0]?.words, "Or a link, too?");
            assert.ok(edited.entries[0]?.editedAt !== undefined);
          }),
      );

      it.effect(
        "only a thread's starter deletes it whole, and any member deletes one an agent started",
        () =>
          Effect.gen(function* () {
            const { owner, teammate, taskId } = yield* openSharedTask;

            const agentId = yield* openAgent(owner, taskId);

            const deleteWhole = (writer: DescriptionCommentWriterRef, threadId: string) =>
              actOnDescriptionCommentThread(writer, taskId, threadId, {
                action: DESCRIPTION_COMMENT_ACTION.DELETE_THREAD,
              });

            const theirs = threadOf(
              yield* startDescriptionCommentThread(
                member(teammate),
                taskId,
                startOn(DESCRIPTION_TEXT, "email", "Mine"),
              ),
            );

            const agents = threadOf(
              yield* startDescriptionCommentThread(
                { actor: DESCRIPTION_COMMENT_ACTOR.AGENT, userId: owner, agentId },
                taskId,
                startOn(DESCRIPTION_TEXT, "invite", "From the agent"),
              ),
            );

            assert.deepEqual(yield* deleteWhole(member(owner), theirs.id), {
              status: DESCRIPTION_COMMENT_OUTCOME.DONE,
              answer: { refused: DESCRIPTION_COMMENT_REFUSAL.NOT_YOURS },
            });
            assert.deepEqual(
              Option.getOrThrow(
                yield* readDescriptionCommentThreads(yield* memberDb(owner), taskId),
              )
                .map((each) => each.id)
                .sort(),
              [theirs.id, agents.id].sort(),
              "the refused delete left the thread standing",
            );
            assert.deepEqual(withoutTxid(yield* deleteWhole(member(teammate), theirs.id)), {
              status: DESCRIPTION_COMMENT_OUTCOME.DONE,
              answer: { deleted: theirs.id },
            });
            assert.deepEqual(withoutTxid(yield* deleteWhole(member(owner), agents.id)), {
              status: DESCRIPTION_COMMENT_OUTCOME.DONE,
              answer: { deleted: agents.id },
            });
          }),
      );

      it.effect(
        "a comment's files are named on its entry in order, read by every member and nobody else, and go with the comment",
        () =>
          Effect.gen(function* () {
            const { owner, teammate, outsider, taskId } = yield* openSharedTask;
            const notes = new TextEncoder().encode("expiry: 7 days\n");

            const started = threadOf(
              yield* startDescriptionCommentThread(member(teammate), taskId, {
                ...startOn(DESCRIPTION_TEXT, "seven days", "See the attached."),
                attachments: [
                  {
                    name: "expiry.txt",
                    mediaType: AGENT_ATTACHMENT_TYPE.TEXT,
                    stored: storedAttachmentOf(notes.length),
                  },
                  {
                    name: "flow.pdf",
                    mediaType: AGENT_ATTACHMENT_TYPE.PDF,
                    stored: storedAttachmentOf(9),
                  },
                ],
              }),
            );

            const reply = threadOf(
              yield* actOnDescriptionCommentThread(member(owner), taskId, started.id, {
                action: DESCRIPTION_COMMENT_ACTION.REPLY,
                clientKey: randomUUID(),
                words: "No files here.",
              }),
            );

            const read = yield* readOne(owner, taskId);
            const [first, second] = read?.entries ?? [];
            assert.deepEqual(
              first?.files?.map((file) => [file.name, file.mediaType]),
              [
                ["expiry.txt", AGENT_ATTACHMENT_TYPE.TEXT],
                ["flow.pdf", AGENT_ATTACHMENT_TYPE.PDF],
              ],
            );
            assert.equal(second?.files, undefined);
            const fileId = first?.files?.[0]?.attachmentId;
            assert.ok(fileId !== undefined);

            const kept = Option.getOrThrow(
              yield* readDescriptionCommentFile(yield* memberDb(owner), taskId, fileId),
            );

            assert.equal(kept.contentType, AGENT_ATTACHMENT_TYPE.TEXT);
            assert.equal(kept.body.blobKey, `attachments/${fileId}`);
            assert.ok(
              Option.isNone(
                yield* readDescriptionCommentFile(yield* memberDb(outsider), taskId, fileId),
              ),
            );
            assert.ok(Option.isNone(yield* readDescriptionAttachment(owner, taskId, fileId)));

            assert.deepEqual(
              withoutTxid(
                yield* actOnDescriptionCommentThread(member(teammate), taskId, reply.id, {
                  action: DESCRIPTION_COMMENT_ACTION.DELETE_THREAD,
                }),
              ),
              { status: DESCRIPTION_COMMENT_OUTCOME.DONE, answer: { deleted: reply.id } },
            );
            assert.ok(
              Option.isNone(
                yield* readDescriptionCommentFile(yield* memberDb(owner), taskId, fileId),
              ),
            );
          }),
      );

      it.effect(
        "media threads isolate from description threads, track per-media counts, enforce DB check constraints, and refuse outsiders",
        () =>
          Effect.gen(function* () {
            const { owner, teammate, outsider, taskId, workspace } = yield* openSharedTask;
            const imageId = `picture-${randomUUID()}`;
            const videoId = `recording-${randomUUID()}`;

            const descriptionThread = threadOf(
              yield* startDescriptionCommentThread(
                member(owner),
                taskId,
                startOn(DESCRIPTION_TEXT, "seven days", "Description note."),
              ),
            );

            const boxThread = threadOf(
              yield* startDescriptionCommentThread(member(teammate), taskId, {
                clientKey: randomUUID(),
                media: {
                  id: imageId,
                  region: { x: 0.1, y: 0.2, width: 0.3, height: 0.4 },
                },
                quote: "mock.png",
                words: "Align this button.",
              }),
            );

            const pointThread = threadOf(
              yield* startDescriptionCommentThread(member(owner), taskId, {
                clientKey: randomUUID(),
                media: {
                  id: imageId,
                  region: { x: 0.5, y: 0.5, width: 0, height: 0 },
                },
                words: "Pin here.",
              }),
            );

            const videoThread = threadOf(
              yield* startDescriptionCommentThread(member(owner), taskId, {
                clientKey: randomUUID(),
                media: {
                  id: videoId,
                  timestampMs: 12_345,
                },
                words: "Glitch at 0:12.",
              }),
            );

            expect(boxThread.scope).toBe(DESCRIPTION_COMMENT_SCOPE.MEDIA);
            expect(boxThread.media).toEqual({
              id: imageId,
              region: { x: 0.1, y: 0.2, width: 0.3, height: 0.4 },
            });
            expect(boxThread.anchor).toBeUndefined();
            expect(boxThread.page).toBeUndefined();

            expect(pointThread.media).toEqual({
              id: imageId,
              region: { x: 0.5, y: 0.5, width: 0, height: 0 },
            });
            expect(videoThread.media).toEqual({ id: videoId, timestampMs: 12_345 });

            const onDescription = Option.getOrThrow(
              yield* readDescriptionCommentThreads(yield* memberDb(owner), taskId),
            );

            expect(onDescription.map((thread) => thread.id)).toEqual([descriptionThread.id]);

            const onImage = Option.getOrThrow(
              yield* readDescriptionCommentThreads(yield* memberDb(owner), taskId, {
                mediaId: imageId,
              }),
            );

            expect(onImage.map((thread) => thread.id).toSorted()).toEqual(
              [boxThread.id, pointThread.id].toSorted(),
            );

            const onVideo = Option.getOrThrow(
              yield* readDescriptionCommentThreads(yield* memberDb(teammate), taskId, {
                mediaId: videoId,
              }),
            );

            expect(onVideo.map((thread) => thread.id)).toEqual([videoThread.id]);

            expect(
              Option.isNone(
                yield* readDescriptionCommentThreads(yield* memberDb(outsider), taskId, {
                  mediaId: imageId,
                }),
              ),
            ).toBe(true);
            expect(
              Option.isNone(yield* readTaskMediaCommentCounts(yield* memberDb(outsider), taskId)),
            ).toBe(true);
            expect(
              (yield* startDescriptionCommentThread(member(outsider), taskId, {
                clientKey: randomUUID(),
                media: { id: imageId },
                words: "Should not land.",
              })).status,
            ).toBe(DESCRIPTION_COMMENT_OUTCOME.NO_TASK);

            expect(
              Option.getOrThrow(yield* readTaskMediaCommentCounts(yield* memberDb(owner), taskId)),
            ).toEqual({
              [imageId]: { open: 2, total: 2, unread: 0 },
              [videoId]: { open: 1, total: 1, unread: 0 },
            });

            const resolvedBox = threadOf(
              yield* actOnDescriptionCommentThread(member(owner), taskId, boxThread.id, {
                action: DESCRIPTION_COMMENT_ACTION.RESOLVE,
              }),
            );

            expect(
              Option.getOrThrow(yield* readTaskMediaCommentCounts(yield* memberDb(owner), taskId)),
            ).toEqual({
              [imageId]: { open: 1, total: 2, unread: 0 },
              [videoId]: { open: 1, total: 1, unread: 0 },
            });

            yield* moveDescriptionCommentAnchors(
              taskId,
              DESCRIPTION_TEXT,
              `${DESCRIPTION_TEXT}\nExtra line.`,
            );

            const afterMove = Option.getOrThrow(
              yield* readDescriptionCommentThreads(yield* memberDb(owner), taskId, {
                mediaId: imageId,
              }),
            );

            expect(
              Object.fromEntries(afterMove.map((thread) => [thread.id, thread.revision])),
            ).toEqual({
              [boxThread.id]: resolvedBox.revision,
              [pointThread.id]: pointThread.revision,
            });

            const now = new Date();

            const mixedAnchor = yield* Effect.exit(
              Database.use((db) =>
                db.insert(descriptionCommentThread).values({
                  workspaceId: workspace,
                  taskId,
                  scope: DESCRIPTION_COMMENT_SCOPE.MEDIA,
                  quote: "",
                  anchorFrom: 0,
                  anchorTo: 5,
                  section: "",
                  mediaId: imageId,
                  status: DESCRIPTION_COMMENT_STATUS.OPEN,
                  revision: 0,
                  createdAt: now,
                  updatedAt: now,
                }),
              ),
            );

            const negativeTimestamp = yield* Effect.exit(
              Database.use((db) =>
                db.insert(descriptionCommentThread).values({
                  workspaceId: workspace,
                  taskId,
                  scope: DESCRIPTION_COMMENT_SCOPE.MEDIA,
                  quote: "",
                  section: "",
                  mediaId: videoId,
                  mediaTimestampMs: -1,
                  status: DESCRIPTION_COMMENT_STATUS.OPEN,
                  revision: 0,
                  createdAt: now,
                  updatedAt: now,
                }),
              ),
            );

            const regionWithoutMedia = yield* Effect.exit(
              Database.use((db) =>
                db.insert(descriptionCommentThread).values({
                  workspaceId: workspace,
                  taskId,
                  scope: DESCRIPTION_COMMENT_SCOPE.BLOCK,
                  quote: "",
                  section: "",
                  mediaRegion: { x: 0, y: 0, width: 1, height: 1 },
                  status: DESCRIPTION_COMMENT_STATUS.OPEN,
                  revision: 0,
                  createdAt: now,
                  updatedAt: now,
                }),
              ),
            );

            expect(mixedAnchor._tag).toBe("Failure");
            expect(negativeTimestamp._tag).toBe("Failure");
            expect(regionWithoutMedia._tag).toBe("Failure");
          }),
      );
    });

    describe("a picture's comment threads", () => {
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

      const conversationOf = (agentId: string) =>
        Effect.map(
          Database.use((db) =>
            db
              .select({ conversationId: agentTable.conversationId })
              .from(agentTable)
              .where(eq(agentTable.id, agentId)),
          ),
          ([row]) => row?.conversationId ?? "",
        );

      const commentOn = (mediaId: string, words: string) => ({
        clientKey: randomUUID(),
        media: { id: mediaId, region: { x: 0.1, y: 0.2, width: 0.3, height: 0.4 } },
        words,
      });

      function threadOf(outcome: DescriptionCommentOutcome): DescriptionCommentThread {
        if (outcome.status !== DESCRIPTION_COMMENT_OUTCOME.DONE || !("thread" in outcome.answer)) {
          throw new Error(JSON.stringify(outcome));
        }

        return outcome.answer.thread;
      }

      const idsOf = (threads: Option.Option<readonly DescriptionCommentThread[]>) =>
        Option.map(threads, (read) => read.map((thread) => thread.id).toSorted());

      it.effect(
        "a thread on a Manager's chat picture reads and takes replies for whoever sees the Manager, and for no one kept from a Chief of Staff's chat or outside the workspace",
        () =>
          Effect.gen(function* () {
            const owner = yield* openAccount;
            const teammate = yield* openAccount;
            const outsider = yield* openAccount;
            const workspace = yield* openWorkspace(owner);
            const elsewhere = yield* openWorkspace(owner);
            yield* joinWorkspace(workspace, teammate);
            const manager = yield* openManagerAgent(owner, workspace);
            const chief = yield* openChiefOfStaff(owner, workspace);
            const shared = yield* keepPicture(owner, manager.conversationId);
            const hidden = yield* keepPicture(owner, chief.conversationId);

            const onShared = threadOf(
              yield* startMediaCommentThread(member(teammate), {
                ...commentOn(shared, "Crop this."),
                attachments: [
                  {
                    name: "crop.pdf",
                    mediaType: AGENT_ATTACHMENT_TYPE.PDF,
                    stored: storedAttachmentOf(100),
                  },
                ],
              }),
            );

            const fileId = onShared.entries[0]?.files?.[0]?.attachmentId ?? "";

            const onHidden = threadOf(
              yield* startMediaCommentThread(member(owner), commentOn(hidden, "Only mine.")),
            );

            expect(onShared.media).toEqual({
              id: shared,
              region: { x: 0.1, y: 0.2, width: 0.3, height: 0.4 },
            });
            expect(idsOf(yield* readMediaCommentThreads(yield* memberDb(owner), shared))).toEqual(
              Option.some([onShared.id]),
            );
            expect(idsOf(yield* readMediaCommentThreads(yield* memberDb(owner), hidden))).toEqual(
              Option.some([onHidden.id]),
            );

            const replied = threadOf(
              yield* actOnCommentThread(member(owner), onShared.id, {
                action: DESCRIPTION_COMMENT_ACTION.REPLY,
                clientKey: randomUUID(),
                words: "Done.",
              }),
            );

            expect(replied.entries.map((entry) => [entry.writer.by?.userId, entry.words])).toEqual([
              [teammate, "Crop this."],
              [owner, "Done."],
            ]);
            expect(
              yield* readMediaCommentCounts(yield* memberDb(teammate), [shared, hidden]),
            ).toEqual({
              [shared]: { open: 1, total: 1, unread: 0 },
            });
            expect(yield* readMediaCommentCounts(yield* memberDb(owner), [shared, hidden])).toEqual(
              {
                [shared]: { open: 1, total: 1, unread: 0 },
                [hidden]: { open: 1, total: 1, unread: 0 },
              },
            );
            expect(
              yield* readMediaCommentCounts(yield* memberDb(outsider), [shared, hidden]),
            ).toEqual({});

            const repliedAt = replied.entries[1]?.at;

            expect(
              yield* markCommentThread(yield* memberDb(owner), onShared.id, READ_MARK.UNREAD),
            ).toEqual(
              Option.some({
                id: onShared.id,
                readThrough: repliedAt,
                markedUnread: true,
                txid: expect.any(String),
              }),
            );
            expect(
              Option.map(
                yield* markCommentThread(yield* memberDb(teammate), onShared.id, READ_MARK.SEEN),
                (mark) => mark.markedUnread,
              ),
            ).toEqual(Option.some(false));
            expect(
              Option.map(
                yield* markCommentThread(yield* memberDb(owner), onShared.id, READ_MARK.SEEN),
                ({ readThrough, markedUnread }) => ({ readThrough, markedUnread }),
              ),
            ).toEqual(Option.some({ readThrough: repliedAt, markedUnread: true }));
            expect(
              Option.isNone(
                yield* markCommentThread(
                  yield* memberDb(owner),
                  onShared.id,
                  READ_MARK.READ,
                  elsewhere,
                ),
              ),
            ).toBe(true);
            const reply = replied.entries[1]?.id ?? "";

            for (const words of ["Done, cropped.", "Done, cropped.", "Done, cropped tight."]) {
              yield* actOnCommentThread(member(owner), onShared.id, {
                action: DESCRIPTION_COMMENT_ACTION.EDIT,
                entry: reply,
                words,
              });
              yield* TestClock.adjust("1 minute");
            }

            expect(
              Option.map(
                yield* readCommentVersions(yield* memberDb(teammate), onShared.id, reply),
                (versions) =>
                  versions.map(({ words, writtenAt, replacedAt }) => ({
                    words,
                    writtenAt: writtenAt.getTime(),
                    replacedAt: replacedAt.getTime(),
                  })),
              ),
            ).toEqual(
              Option.some([
                { words: "Done, cropped.", writtenAt: 0, replacedAt: 120_000 },
                { words: "Done.", writtenAt: 0, replacedAt: 0 },
              ]),
            );
            expect(
              Option.isNone(
                yield* readCommentVersions(yield* memberDb(outsider), onShared.id, reply),
              ),
            ).toBe(true);

            expect(
              Option.map(
                yield* readCommentThreadFile(yield* memberDb(owner), fileId),
                (file) => file.contentType,
              ),
            ).toEqual(Option.some(AGENT_ATTACHMENT_TYPE.PDF));
            expect(
              Option.isNone(yield* readCommentThreadFile(yield* memberDb(outsider), fileId)),
            ).toBe(true);

            const kept = [
              { reader: teammate, picture: hidden, thread: onHidden.id },
              { reader: outsider, picture: shared, thread: onShared.id },
              { reader: outsider, picture: hidden, thread: onHidden.id },
            ];

            expect(yield* readCommentThreadHome(yield* memberDb(teammate), onShared.id)).toEqual(
              Option.some({ taskId: null, workspaceId: workspace }),
            );
            expect(
              Option.isSome(
                yield* readCommentedPicture(yield* memberDb(teammate), shared, workspace),
              ),
            ).toBe(true);
            expect(
              Option.isNone(
                yield* readCommentThreadHome(yield* memberDb(owner), onShared.id, elsewhere),
              ),
            ).toBe(true);
            expect(
              Option.isNone(yield* readCommentedPicture(yield* memberDb(owner), shared, elsewhere)),
            ).toBe(true);

            for (const { reader, picture, thread } of kept) {
              expect(
                Option.isNone(yield* readMediaCommentThreads(yield* memberDb(reader), picture)),
              ).toBe(true);
              expect(Option.isNone(yield* readCommentThread(yield* memberDb(reader), thread))).toBe(
                true,
              );
              expect(
                Option.isNone(yield* readCommentThreadHome(yield* memberDb(reader), thread)),
              ).toBe(true);
              expect(
                Option.isNone(
                  yield* markCommentThread(yield* memberDb(reader), thread, READ_MARK.READ),
                ),
              ).toBe(true);
              expect(
                Option.isNone(
                  yield* readCommentedPicture(yield* memberDb(reader), picture, workspace),
                ),
              ).toBe(true);
              expect(
                (yield* startMediaCommentThread(member(reader), commentOn(picture, "Let me in.")))
                  .status,
              ).toBe(DESCRIPTION_COMMENT_OUTCOME.NO_MEDIA);
              expect(
                (yield* actOnCommentThread(member(reader), thread, {
                  action: DESCRIPTION_COMMENT_ACTION.RESOLVE,
                })).status,
              ).toBe(DESCRIPTION_COMMENT_OUTCOME.NO_THREAD);
            }

            expect(
              Option.isNone(
                yield* readMediaCopiesCommentThreads(yield* memberDb(owner), shared, elsewhere),
              ),
            ).toBe(true);
            expect(
              Option.map(
                yield* readCommentThread(yield* memberDb(owner), onHidden.id),
                (thread) => [thread.status, thread.entries.length],
              ),
            ).toEqual(Option.some([DESCRIPTION_COMMENT_STATUS.OPEN, 1]));
          }),
      );

      it.effect(
        "a thread on a task agent's picture stands on the task too, moves with the task to another workspace, and is deleted with the picture",
        () =>
          Effect.gen(function* () {
            const owner = yield* openAccount;
            const teammate = yield* openAccount;
            const workspace = yield* openWorkspace(owner);
            yield* joinWorkspace(workspace, teammate);

            const { id: taskId } = yield* createTask(owner, {
              organizationId: workspace,
              name: "Invites",
            });

            const agentId = yield* openTaskAgent(owner, workspace, taskId);
            const picture = yield* keepPicture(owner, yield* conversationOf(agentId));

            const fromPicture = threadOf(
              yield* startMediaCommentThread(member(teammate), commentOn(picture, "Wrong color.")),
            );

            const fromTask = threadOf(
              yield* startDescriptionCommentThread(
                member(owner),
                taskId,
                commentOn(picture, "And the font."),
              ),
            );

            const both = Option.some([fromPicture.id, fromTask.id].toSorted());

            expect(
              idsOf(
                yield* readDescriptionCommentThreads(yield* memberDb(owner), taskId, {
                  mediaId: picture,
                }),
              ),
            ).toEqual(both);
            expect(
              idsOf(yield* readMediaCommentThreads(yield* memberDb(teammate), picture)),
            ).toEqual(both);
            expect(
              Option.getOrThrow(yield* readTaskMediaCommentCounts(yield* memberDb(owner), taskId)),
            ).toEqual({
              [picture]: { open: 2, total: 2, unread: 0 },
            });

            const elsewhere = yield* openWorkspace(owner);
            yield* updateTask(owner, taskId, { organizationId: elsewhere });

            expect(
              Option.map(
                yield* readCommentThread(yield* memberDb(owner), fromTask.id, elsewhere),
                (thread) => [thread.id, thread.entries.length],
              ),
            ).toEqual(Option.some([fromTask.id, 1]));
            expect(
              (yield* actOnCommentThread(
                member(owner),
                fromPicture.id,
                {
                  action: DESCRIPTION_COMMENT_ACTION.REPLY,
                  clientKey: randomUUID(),
                  words: "Moved.",
                },
                elsewhere,
              )).status,
            ).toBe(DESCRIPTION_COMMENT_OUTCOME.DONE);
            expect(
              Option.isNone(
                yield* readCommentThread(yield* memberDb(owner), fromTask.id, workspace),
              ),
            ).toBe(true);

            yield* Database.use((db) => db.delete(attachment).where(eq(attachment.id, picture)));

            expect(
              idsOf(
                yield* readDescriptionCommentThreads(yield* memberDb(owner), taskId, {
                  mediaId: picture,
                }),
              ),
            ).toEqual(Option.some([]));
            expect(
              Option.isNone(yield* readCommentThread(yield* memberDb(owner), fromPicture.id)),
            ).toBe(true);
            expect(
              Option.isNone(yield* readCommentThread(yield* memberDb(owner), fromTask.id)),
            ).toBe(true);
          }),
      );

      it.effect(
        "a media thread whose id names no picture of its own task keeps its task and reads there as before, and a teammate who cannot reach the task reaches none of its threads through a picture",
        () =>
          Effect.gen(function* () {
            const owner = yield* openAccount;
            const teammate = yield* openAccount;
            const outsider = yield* openAccount;
            const workspace = yield* openWorkspace(owner);
            yield* joinWorkspace(workspace, teammate);
            const manager = yield* openManagerAgent(owner);
            const elsewhere = yield* keepPicture(owner, manager.conversationId);
            const inWorkspace = yield* openManagerAgent(owner, workspace);
            const shared = yield* keepPicture(owner, inWorkspace.conversationId);

            const { id: taskId } = yield* createTask(owner, {
              organizationId: workspace,
              name: "Invites",
              repository: "acme/relay",
              githubAccess: GITHUB_ACCESS.TOKEN,
            });

            const named = [randomUUID(), `picture-${randomUUID()}`, elsewhere, shared];

            const started = yield* Effect.forEach(named, (mediaId) =>
              Effect.map(
                startDescriptionCommentThread(
                  member(owner),
                  taskId,
                  commentOn(mediaId, "Where did it go?"),
                ),
                threadOf,
              ),
            );

            for (const [index, mediaId] of named.entries()) {
              expect(
                idsOf(
                  yield* readDescriptionCommentThreads(yield* memberDb(owner), taskId, { mediaId }),
                ),
              ).toEqual(Option.some([started[index]?.id]));
            }

            expect(
              Option.isNone(yield* readMediaCommentThreads(yield* memberDb(owner), named[0] ?? "")),
            ).toBe(true);
            expect(
              idsOf(yield* readMediaCommentThreads(yield* memberDb(owner), elsewhere)),
            ).toEqual(Option.some([]));
            expect(
              idsOf(yield* readMediaCommentThreads(yield* memberDb(teammate), shared)),
            ).toEqual(Option.some([]));
            expect(yield* readMediaCommentCounts(yield* memberDb(teammate), [shared])).toEqual({});
            expect(
              Option.isNone(
                yield* readCommentThread(yield* memberDb(teammate), started[3]?.id ?? ""),
              ),
            ).toBe(true);

            const transcript = yield* keepPicture(
              owner,
              yield* conversationOf(yield* openTaskAgent(owner, workspace, taskId)),
            );

            const onTranscript = threadOf(
              yield* startMediaCommentThread(member(owner), commentOn(transcript, "Off by one.")),
            );

            expect(
              idsOf(yield* readMediaCommentThreads(yield* memberDb(owner), transcript)),
            ).toEqual(Option.some([onTranscript.id]));
            expect(
              Option.isNone(yield* readMediaCommentThreads(yield* memberDb(teammate), transcript)),
            ).toBe(true);
            expect(yield* readMediaCommentCounts(yield* memberDb(teammate), [transcript])).toEqual(
              {},
            );
            expect(
              Option.isNone(yield* readCommentThread(yield* memberDb(teammate), onTranscript.id)),
            ).toBe(true);
            expect(
              (yield* actOnCommentThread(member(teammate), onTranscript.id, {
                action: DESCRIPTION_COMMENT_ACTION.RESOLVE,
              })).status,
            ).toBe(DESCRIPTION_COMMENT_OUTCOME.NO_THREAD);
            expect(
              (yield* startMediaCommentThread(member(teammate), commentOn(transcript, "Me too.")))
                .status,
            ).toBe(DESCRIPTION_COMMENT_OUTCOME.NO_MEDIA);

            const thread = started[0]?.id ?? "";

            const resolved = threadOf(
              yield* actOnCommentThread(member(owner), thread, {
                action: DESCRIPTION_COMMENT_ACTION.RESOLVE,
              }),
            );

            expect(resolved.status).toBe(DESCRIPTION_COMMENT_STATUS.RESOLVED);
            expect(
              Option.map(
                yield* readCommentThread(yield* memberDb(owner), thread),
                (read) => read.media?.id,
              ),
            ).toEqual(Option.some(named[0]));
            expect(Option.isNone(yield* readCommentThread(yield* memberDb(outsider), thread))).toBe(
              true,
            );
          }),
      );
    });

    describe("a page's comment threads", () => {
      const member = (userId: string): DescriptionCommentWriterRef => ({
        actor: DESCRIPTION_COMMENT_ACTOR.MEMBER,
        userId,
      });

      const showPage = (userId: string, home: PageOwner, agentId: string, title: string) =>
        Effect.map(
          writePage(
            userId,
            home,
            { title, html: `<h1>${title}</h1><p>Ship it in three steps.</p>` },
            { kind: PAGE_SHOWER.AGENT, agentId },
          ),
          (written) => Option.getOrThrow(written).id,
        );

      const commentOn = (pageId: string, words: string) => ({
        clientKey: randomUUID(),
        page: { id: pageId, version: 1 },
        words,
      });

      const reply = (words: string) => ({
        action: DESCRIPTION_COMMENT_ACTION.REPLY,
        clientKey: randomUUID(),
        words,
      });

      const resolve = { action: DESCRIPTION_COMMENT_ACTION.RESOLVE } as const;

      function threadOf(outcome: DescriptionCommentOutcome): DescriptionCommentThread {
        if (outcome.status !== DESCRIPTION_COMMENT_OUTCOME.DONE || !("thread" in outcome.answer)) {
          throw new Error(JSON.stringify(outcome));
        }

        return outcome.answer.thread;
      }

      const idsOf = (threads: Option.Option<readonly DescriptionCommentThread[]>) =>
        Option.map(threads, (read) => read.map((thread) => thread.id).toSorted());

      it.effect(
        "a thread on a Manager's page reads, takes replies, and counts for every member of the workspace, and for no one outside it or asking from another workspace",
        () =>
          Effect.gen(function* () {
            const owner = yield* openAccount;
            const teammate = yield* openAccount;
            const outsider = yield* openAccount;
            const workspace = yield* openWorkspace(owner);
            const elsewhere = yield* openWorkspace(owner);
            yield* joinWorkspace(workspace, teammate);
            const manager = yield* openManagerAgent(owner, workspace);
            const home = agentPageOwner(manager.id);
            const page = yield* showPage(owner, home, manager.id, "Rollout");
            const other = yield* showPage(owner, home, manager.id, "Retro");

            const asked = {
              ...commentOn(page, "Why this order?"),
              attachments: [
                {
                  name: "order.pdf",
                  mediaType: AGENT_ATTACHMENT_TYPE.PDF,
                  stored: storedAttachmentOf(100),
                },
              ],
            };

            const onPage = threadOf(yield* startPageCommentThread(member(teammate), asked));
            const fileId = onPage.entries[0]?.files?.[0]?.attachmentId ?? "";

            const onElement = threadOf(
              yield* startPageCommentThread(member(owner), {
                ...commentOn(page, "Three is too many."),
                element: { path: "p", quote: "Ship it in three steps.", section: "Rollout" },
              }),
            );

            expect([onPage.scope, onPage.quote, onPage.page]).toEqual([
              DESCRIPTION_COMMENT_SCOPE.PAGE,
              "Rollout",
              { id: page, version: 1 },
            ]);
            expect(onElement.page).toEqual({ id: page, version: 1, element: "p" });

            const again = yield* startPageCommentThread(member(teammate), asked);

            expect(again.status === DESCRIPTION_COMMENT_OUTCOME.DONE && again.repeated).toBe(true);
            expect(threadOf(again).id).toBe(onPage.id);

            const both = Option.some([onPage.id, onElement.id].toSorted());

            expect(idsOf(yield* readPageCommentThreads(yield* memberDb(teammate), page))).toEqual(
              both,
            );
            expect(
              idsOf(yield* readPageCommentThreads(yield* memberDb(owner), page, workspace)),
            ).toEqual(both);
            expect(idsOf(yield* readPageCommentThreads(yield* memberDb(owner), other))).toEqual(
              Option.some([]),
            );

            const replied = threadOf(
              yield* actOnCommentThread(member(owner), onPage.id, reply("Risk first.")),
            );

            expect(replied.entries.map((entry) => [entry.writer.by?.userId, entry.words])).toEqual([
              [teammate, "Why this order?"],
              [owner, "Risk first."],
            ]);
            expect(
              threadOf(yield* actOnCommentThread(member(teammate), onElement.id, resolve)).status,
            ).toBe(DESCRIPTION_COMMENT_STATUS.RESOLVED);
            expect(
              Option.map(
                yield* readCommentThread(yield* memberDb(teammate), onPage.id),
                (thread) => [thread.id, thread.entries.length],
              ),
            ).toEqual(Option.some([onPage.id, 2]));
            expect(
              (yield* pageCommentStamps(yield* memberDb(teammate), page))
                .map((stamp) => stamp.id)
                .toSorted(),
            ).toEqual([onPage.id, onElement.id].toSorted());
            expect(yield* readPageCommentCounts(yield* memberDb(teammate), [page, other])).toEqual({
              [page]: { open: 1, total: 2, unread: 0 },
            });
            expect(
              Option.map(
                yield* readCommentThreadFile(yield* memberDb(teammate), fileId),
                (file) => file.contentType,
              ),
            ).toEqual(Option.some(AGENT_ATTACHMENT_TYPE.PDF));
            expect(yield* readCommentThreadHome(yield* memberDb(teammate), onPage.id)).toEqual(
              Option.some({ taskId: null, workspaceId: workspace }),
            );
            expect(
              (yield* startPageCommentThread(member(owner), {
                ...commentOn(page, "Not shown yet."),
                page: { id: page, version: 2 },
              })).status,
            ).toBe(DESCRIPTION_COMMENT_OUTCOME.NO_PAGE);

            expect(
              Option.isNone(yield* readPageCommentThreads(yield* memberDb(outsider), page)),
            ).toBe(true);
            expect(yield* pageCommentStamps(yield* memberDb(outsider), page)).toEqual([]);
            expect(yield* readPageCommentCounts(yield* memberDb(outsider), [page])).toEqual({});
            expect(
              Option.isNone(yield* readCommentThread(yield* memberDb(outsider), onPage.id)),
            ).toBe(true);
            expect(
              Option.isNone(yield* readCommentThreadHome(yield* memberDb(outsider), onPage.id)),
            ).toBe(true);
            expect(
              Option.isNone(yield* readCommentThreadFile(yield* memberDb(outsider), fileId)),
            ).toBe(true);
            expect(
              (yield* startPageCommentThread(member(outsider), commentOn(page, "Let me in.")))
                .status,
            ).toBe(DESCRIPTION_COMMENT_OUTCOME.NO_PAGE);
            expect((yield* actOnCommentThread(member(outsider), onPage.id, resolve)).status).toBe(
              DESCRIPTION_COMMENT_OUTCOME.NO_THREAD,
            );

            expect(
              Option.isNone(yield* readPageCommentThreads(yield* memberDb(owner), page, elsewhere)),
            ).toBe(true);
            expect(yield* readPageCommentCounts(yield* memberDb(owner), [page], elsewhere)).toEqual(
              {},
            );
            expect(
              (yield* startPageCommentThread(
                member(owner),
                commentOn(page, "Wrong workspace."),
                elsewhere,
              )).status,
            ).toBe(DESCRIPTION_COMMENT_OUTCOME.NO_PAGE);
            expect(
              Option.isNone(yield* readCommentThread(yield* memberDb(owner), onPage.id, elsewhere)),
            ).toBe(true);
            expect(
              Option.map(
                yield* readCommentThread(yield* memberDb(owner), onPage.id),
                (thread) => thread.status,
              ),
            ).toEqual(Option.some(DESCRIPTION_COMMENT_STATUS.OPEN));
          }),
      );

      it.effect(
        "a thread on a task's page stands on the task wherever it starts, and a teammate who cannot reach the task reaches none of it through the page",
        () =>
          Effect.gen(function* () {
            const owner = yield* openAccount;
            const teammate = yield* openAccount;
            const workspace = yield* openWorkspace(owner);
            yield* joinWorkspace(workspace, teammate);

            const { id: taskId } = yield* createTask(owner, {
              organizationId: workspace,
              name: "Invites",
              repository: "acme/relay",
              githubAccess: GITHUB_ACCESS.TOKEN,
            });

            const agentId = yield* openTaskAgent(owner, workspace, taskId);
            const page = yield* showPage(owner, taskPageOwner(taskId), agentId, "Plan");

            const fromTask = threadOf(
              yield* startDescriptionCommentThread(
                member(owner),
                taskId,
                commentOn(page, "From the task."),
              ),
            );

            const fromPage = threadOf(
              yield* startPageCommentThread(member(owner), commentOn(page, "From the page.")),
            );

            const both = Option.some([fromTask.id, fromPage.id].toSorted());

            expect(idsOf(yield* readPageCommentThreads(yield* memberDb(owner), page))).toEqual(
              both,
            );
            expect(
              idsOf(
                yield* readDescriptionCommentThreads(yield* memberDb(owner), taskId, {
                  pageId: page,
                }),
              ),
            ).toEqual(both);
            expect(
              threadOf(
                yield* actOnDescriptionCommentThread(member(owner), taskId, fromPage.id, resolve),
              ).status,
            ).toBe(DESCRIPTION_COMMENT_STATUS.RESOLVED);
            expect(yield* readPageCommentCounts(yield* memberDb(owner), [page])).toEqual({
              [page]: { open: 1, total: 2, unread: 0 },
            });
            expect(
              Option.isSome(yield* readPageById(yield* memberDb(teammate), page, undefined)),
            ).toBe(true);

            expect(
              Option.isNone(yield* readPageCommentThreads(yield* memberDb(teammate), page)),
            ).toBe(true);
            expect(
              Option.isNone(yield* readCommentThread(yield* memberDb(teammate), fromTask.id)),
            ).toBe(true);
            expect(yield* pageCommentStamps(yield* memberDb(teammate), page)).toEqual([]);
            expect(yield* readPageCommentCounts(yield* memberDb(teammate), [page])).toEqual({});
            expect(
              Option.isNone(yield* readCommentThread(yield* memberDb(teammate), fromPage.id)),
            ).toBe(true);
            expect(
              (yield* startPageCommentThread(member(teammate), commentOn(page, "Let me in.")))
                .status,
            ).toBe(DESCRIPTION_COMMENT_OUTCOME.NO_PAGE);
            expect((yield* actOnCommentThread(member(teammate), fromTask.id, resolve)).status).toBe(
              DESCRIPTION_COMMENT_OUTCOME.NO_THREAD,
            );
            expect((yield* actOnCommentThread(member(teammate), fromPage.id, resolve)).status).toBe(
              DESCRIPTION_COMMENT_OUTCOME.NO_THREAD,
            );
          }),
      );

      it.effect(
        "a thread on an agent's page outlives the agent as the page does, and is deleted with the workspace as the page is",
        () =>
          Effect.gen(function* () {
            const owner = yield* openAccount;
            const teammate = yield* openAccount;
            const workspace = yield* openWorkspace(owner);
            yield* joinWorkspace(workspace, teammate);
            const manager = yield* openManagerAgent(owner, workspace);
            const page = yield* showPage(owner, agentPageOwner(manager.id), manager.id, "Rollout");

            const thread = threadOf(
              yield* startPageCommentThread(member(teammate), commentOn(page, "Why this order?")),
            );

            const deleted = yield* deleteAgent(yield* memberDb(owner), manager.id, {
              standsStopped: () => Effect.succeed(true),
              beforeDelete: () => Effect.void,
            });

            expect(Option.isSome(deleted)).toBe(true);
            expect(
              Option.isSome(yield* readPageById(yield* memberDb(teammate), page, undefined)),
            ).toBe(true);
            expect(idsOf(yield* readPageCommentThreads(yield* memberDb(teammate), page))).toEqual(
              Option.some([thread.id]),
            );
            expect(
              threadOf(yield* actOnCommentThread(member(owner), thread.id, reply("Still here.")))
                .entries.length,
            ).toBe(2);

            const now = new Date();

            const homeless = yield* Effect.exit(
              Database.use((db) =>
                db.insert(descriptionCommentThread).values({
                  workspaceId: workspace,
                  scope: DESCRIPTION_COMMENT_SCOPE.BLOCK,
                  quote: "Rollout",
                  section: "",
                  status: DESCRIPTION_COMMENT_STATUS.OPEN,
                  revision: 0,
                  createdAt: now,
                  updatedAt: now,
                }),
              ),
            );

            expect(homeless._tag).toBe("Failure");

            yield* deleteWorkspaceRows(yield* workspaceDb(owner, workspace, WORKSPACE_ROLE.OWNER));

            expect(
              Option.isNone(yield* readPageById(yield* memberDb(owner), page, undefined)),
            ).toBe(true);
            expect(
              yield* Database.use((db) =>
                db
                  .select({ id: descriptionCommentThread.id })
                  .from(descriptionCommentThread)
                  .where(eq(descriptionCommentThread.pageId, page)),
              ),
            ).toEqual([]);
          }),
      );
    });

    describe("a Manager's chat", () => {
      const SENT_AT = new Date("2026-11-24T12:00:00Z");

      const openManager = (userId: string) =>
        Effect.map(openManagerAgent(userId), (agent) => agent.id);

      const personSays = (
        agentId: string,
        userId: string,
        text: string,
        rest: Partial<ManagerChatWrite> = {},
      ): ManagerChatWrite => ({
        agentId,
        id: randomUUID().slice(0, 8),
        clientKey: randomUUID(),
        authorKind: MANAGER_CHAT_AUTHOR.PERSON,
        authorUserId: userId,
        authorName: "Test User",
        text,
        attachments: [],
        inReplyTo: null,
        broadcast: false,
        turnId: null,
        lineId: null,
        now: SENT_AT,
        ...rest,
      });

      function landed(outcome: ManagerChatOutcome) {
        assert.equal(outcome.status, MANAGER_CHAT_OUTCOME.DONE);

        return outcome.message;
      }

      it.effect("another account drops no line of a Manager's chat", () =>
        Effect.gen(function* () {
          const owner = yield* openAccount;
          const outsider = yield* openAccount;
          const agentId = yield* openManager(owner);
          const lineId = randomUUID();

          const root = landed(
            yield* writeManagerChatMessage(
              yield* memberDb(owner),
              personSays(agentId, owner, "Private plan", { lineId }),
            ),
          );

          yield* deleteDroppedManagerChat(yield* memberDb(outsider), agentId, {
            turnIds: [],
            lineIds: [lineId],
            lineKeys: [],
          });
          assert.equal(
            Option.isSome(yield* readManagerChatMessage(yield* memberDb(owner), agentId, root.id)),
            true,
          );
        }),
      );

      it.effect(
        "a member edits their own message in place, and neither a teammate's message nor the Manager's",
        () =>
          Effect.gen(function* () {
            const owner = yield* openAccount;
            const teammate = yield* openAccount;
            const manager = yield* openManagerAgent(owner);
            const agentId = manager.id;
            yield* joinWorkspace(manager.organizationId, teammate);
            const editedAt = new Date("2026-11-24T12:05:00Z");

            const own = landed(
              yield* writeManagerChatMessage(
                yield* memberDb(owner),
                personSays(agentId, owner, "Shp it"),
              ),
            );

            const theirs = landed(
              yield* writeManagerChatMessage(
                yield* memberDb(teammate),
                personSays(agentId, teammate, "Hold off"),
              ),
            );

            const managers = landed(
              yield* writeManagerChatMessage(
                yield* memberDb(owner),
                personSays(agentId, owner, "On it", {
                  authorKind: MANAGER_CHAT_AUTHOR.AGENT,
                  authorUserId: null,
                  authorName: "Manager",
                }),
              ),
            );

            const edit = (userId: string, messageId: string, text: string) =>
              Effect.flatMap(memberDb(userId), (db) =>
                editManagerChatMessage(db, { agentId, messageId, text, now: editedAt }),
              );

            const edited = yield* edit(owner, own.id, "Ship it");

            assert.deepEqual(
              [
                Option.isNone(yield* edit(owner, theirs.id, "Ship it now")),
                Option.isNone(yield* edit(teammate, own.id, "Never mind")),
                Option.isNone(yield* edit(owner, managers.id, "Done")),
              ],
              [true, true, true],
            );
            assert.deepEqual(
              Option.map(edited, (message) => [message.text, message.editedAt]),
              Option.some(["Ship it", editedAt]),
            );
            assert.deepEqual(
              (yield* readManagerChatPage(yield* memberDb(owner), agentId, { limit: 10 })).map(
                (message) => [message.text, message.editedAt],
              ),
              [
                ["On it", null],
                ["Hold off", null],
                ["Ship it", editedAt],
              ],
            );
          }),
      );
    });

    describe("a Manager chat thread's read marks", () => {
      const CHAT_READ = new Date("2026-11-19T12:00:00Z");
      const REPLY = new Date("2026-11-19T12:30:00Z");

      const openAgent = (userId: string) =>
        Effect.gen(function* () {
          const task = yield* startTask(userId, { name: "Release", repository: "acme/relay" });

          const started = yield* createAgent(userId, {
            taskId: task.id,
            idempotencyKey: randomUUID(),
            model: "openai/gpt-5.5",
            effort: "high",
            descriptionSnapshot: "# Release\n",
            prompt: null,
            repository: "acme/relay",
            runtime: CONVERSATION_RUNTIME.CODEX,
          });

          return Option.getOrThrow(started).agent.id;
        });

      const thread = (agentId: string, threadId: string) => ({
        agentId,
        kind: THREAD_KIND.MANAGER_CHAT,
        threadId,
      });

      const readingOf = (
        userId: string,
        threads: ReadonlyArray<{ agentId: string; threadId: string }>,
      ) =>
        Effect.map(readThreadMarks(userId, THREAD_KIND.MANAGER_CHAT, threads), (marks) =>
          marks.map((mark) => [mark.threadId, mark.readThrough?.toISOString(), mark.markedUnread]),
        );

      it.effect("a member reads their own marks alone, never a teammate's", () =>
        Effect.gen(function* () {
          const reader = yield* openAccount;
          const teammate = yield* openAccount;
          const agentId = yield* openAgent(reader);

          yield* markAgentRead(teammate, agentId, CHAT_READ);
          yield* markThreadUnread(teammate, thread(agentId, "d4"), REPLY);

          assert.deepEqual(yield* readingOf(reader, [{ agentId, threadId: "d4" }]), [
            ["d4", undefined, false],
          ]);
        }),
      );
    });

    describe("the workspace's memory store", () => {
      const openTeam = Effect.gen(function* () {
        const owner = yield* openAccount;
        const teammate = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);
        yield* joinWorkspace(workspaceId, teammate);

        return { owner, teammate, workspaceId };
      });

      const TESTS_RUN = "The web server's store tests run on PGlite through test:store.";
      const DEPLOYS = "Deployments go out from the main branch through Vercel.";
      const DEPLOYS_CORRECTED = "Deployments go out from the release branch through Vercel.";

      function keptId(outcome: MemoryOutcome): string {
        assert.ok("memory" in outcome, `nothing was written: ${outcome.kind}`);

        return outcome.memory.id;
      }

      const openManager = (userId: string, workspaceId: string) =>
        Effect.gen(function* () {
          const started = yield* createAgent(userId, {
            taskId: null,
            workspaceId,
            idempotencyKey: randomUUID(),
            model: "anthropic/claude-opus-5.5",
            effort: "high",
            repository: null,
            descriptionSnapshot: null,
            prompt: null,
            runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
            kind: AGENT_KIND.MANAGER,
          });

          return Option.getOrThrow(started).agent.id;
        });

      const managers = (managerId: string) => ({ kind: MEMORY_SCOPE.MANAGER, managerId }) as const;

      const wordsOf = (userId: string, workspaceId: string) =>
        Effect.flatMap(memberDb(userId), (db) =>
          Effect.map(listMemories(db, workspaceId), (memories) =>
            memories.map((kept) => kept.text),
          ),
        );

      it.effect(
        "a memory kept under an id its keeper chose answers the keeper's retry, and refuses a teammate or another workspace as taken",
        () =>
          Effect.gen(function* () {
            const { owner, teammate, workspaceId } = yield* openTeam;
            const elsewhere = yield* openWorkspace(owner);
            const id = randomUUID();

            const keep = (userId: string, workspace: string, words: string) =>
              Effect.map(
                Effect.flatMap(memberDb(userId), (db) =>
                  rememberMemory(db, workspace, words, undefined, undefined, undefined, id),
                ),
                (outcome) => [outcome.kind, "memory" in outcome ? outcome.memory.id : undefined],
              );

            assert.deepEqual(
              [
                yield* keep(owner, workspaceId, DEPLOYS),
                yield* keep(owner, workspaceId, DEPLOYS),
                yield* keep(teammate, workspaceId, TESTS_RUN),
                yield* keep(owner, elsewhere, TESTS_RUN),
              ],
              [
                [MEMORY_OUTCOME.KEPT, id],
                [MEMORY_OUTCOME.ALREADY_KEPT, id],
                [MEMORY_OUTCOME.ID_TAKEN, undefined],
                [MEMORY_OUTCOME.ID_TAKEN, undefined],
              ],
            );
            assert.deepEqual(yield* wordsOf(owner, workspaceId), [DEPLOYS]);
          }),
      );

      it.effect(
        "where a memory came from is read, with its agent's task, only by a member of its workspace who may open that task",
        () =>
          Effect.gen(function* () {
            const db = yield* Database;
            const { owner, teammate, workspaceId } = yield* openTeam;
            const elsewhere = yield* openWorkspace(owner);
            const agentId = yield* openAgentOnOwnTask(owner, workspaceId);

            const [agent] = yield* db
              .select({ taskId: agentTable.taskId })
              .from(agentTable)
              .where(eq(agentTable.id, agentId));

            assert.ok(agent !== undefined && agent.taskId !== null);
            const line = randomUUID();

            const agents = keptId(
              yield* rememberMemory(yield* memberDb(owner), workspaceId, DEPLOYS, undefined, {
                agentId,
                messageId: line,
              }),
            );

            const members = keptId(
              yield* rememberMemory(yield* memberDb(teammate), workspaceId, TESTS_RUN, undefined),
            );

            const shared = yield* readMemorySources(yield* memberDb(teammate), workspaceId, [
              agents,
              members,
            ]);

            yield* db
              .update(task)
              .set({ githubAccess: GITHUB_ACCESS.TOKEN })
              .where(eq(task.id, agent.taskId));

            const starters = yield* readMemorySources(yield* memberDb(owner), workspaceId, [
              agents,
            ]);

            const teammates = yield* readMemorySources(yield* memberDb(teammate), workspaceId, [
              agents,
            ]);

            const fromElsewhere = yield* readMemorySources(yield* memberDb(owner), elsewhere, [
              agents,
            ]);

            const source = {
              agentId,
              messageId: line,
              taskId: agent.taskId,
              taskName: "Flaky tests",
            };

            assert.deepEqual([...shared], [[agents, source]]);
            assert.deepEqual([...starters], [[agents, source]]);
            assert.deepEqual([...teammates], []);
            assert.deepEqual([...fromElsewhere], []);
          }),
      );

      it.effect("another workspace's memory is never listed, corrected, or forgotten", () =>
        Effect.gen(function* () {
          const { owner, workspaceId } = yield* openTeam;
          const elsewhere = yield* openWorkspace(owner);

          const id = keptId(
            yield* rememberMemory(yield* memberDb(owner), workspaceId, DEPLOYS, undefined),
          );

          assert.deepEqual(yield* listMemories(yield* memberDb(owner), elsewhere), []);
          assert.equal(
            (yield* rememberMemory(yield* memberDb(owner), elsewhere, DEPLOYS_CORRECTED, id)).kind,
            MEMORY_OUTCOME.NOT_FOUND,
          );
          yield* forgetMemory(yield* memberDb(owner), elsewhere, id, true);

          assert.deepEqual(yield* wordsOf(owner, workspaceId), [DEPLOYS]);
        }),
      );

      it.effect(
        "the workspace's reads and writes never reach a memory kept for a Manager alone, which that Manager reads beside the workspace's",
        () =>
          Effect.gen(function* () {
            const { owner, workspaceId } = yield* openTeam;
            const managerId = yield* openManager(owner, workspaceId);

            const own = keptId(
              yield* rememberMemory(
                yield* memberDb(owner),
                workspaceId,
                DEPLOYS,
                undefined,
                undefined,
                managers(managerId),
              ),
            );

            const shared = yield* rememberMemory(
              yield* memberDb(owner),
              workspaceId,
              DEPLOYS,
              undefined,
            );

            assert.equal(shared.kind, MEMORY_OUTCOME.KEPT);
            assert.equal(
              (yield* rememberMemory(yield* memberDb(owner), workspaceId, DEPLOYS_CORRECTED, own))
                .kind,
              MEMORY_OUTCOME.NOT_FOUND,
            );
            yield* forgetMemory(yield* memberDb(owner), workspaceId, own, true);

            assert.deepEqual(
              (yield* listMemories(yield* memberDb(owner), workspaceId)).map((kept) => [
                kept.id,
                kept.managerId,
              ]),
              [[keptId(shared), null]],
            );
            assert.deepEqual(
              (yield* listMemories(yield* memberDb(owner), workspaceId, managers(managerId))).map(
                (kept) => kept.id,
              ),
              [own],
            );
            assert.deepEqual(
              (yield* listMemories(yield* memberDb(owner), workspaceId, {
                kind: MEMORY_SCOPE.WORKSPACE_AND_MANAGER,
                managerId,
              }))
                .map((kept) => kept.id)
                .sort(),
              [keptId(shared), own].sort(),
            );
          }),
      );

      it.effect(
        "one Manager never reads, corrects, or forgets another's memory, and a keep for an agent that is no Manager writes nothing",
        () =>
          Effect.gen(function* () {
            const { owner, teammate, workspaceId } = yield* openTeam;
            const first = yield* openManager(owner, workspaceId);
            const second = yield* openManager(teammate, workspaceId);

            const firsts = keptId(
              yield* rememberMemory(
                yield* memberDb(owner),
                workspaceId,
                DEPLOYS,
                undefined,
                undefined,
                managers(first),
              ),
            );

            assert.deepEqual(
              yield* listMemories(yield* memberDb(owner), workspaceId, managers(second)),
              [],
            );
            assert.deepEqual(
              yield* listMemories(yield* memberDb(owner), workspaceId, {
                kind: MEMORY_SCOPE.WORKSPACE_AND_MANAGER,
                managerId: second,
              }),
              [],
            );
            assert.equal(
              (yield* rememberMemory(
                yield* memberDb(teammate),
                workspaceId,
                DEPLOYS_CORRECTED,
                firsts,
                undefined,
                managers(second),
              )).kind,
              MEMORY_OUTCOME.NOT_FOUND,
            );
            yield* forgetMemory(
              yield* memberDb(owner),
              workspaceId,
              firsts,
              true,
              managers(second),
            );

            const coder = yield* openAgentOnOwnTask(owner, workspaceId);
            assert.equal(
              (yield* rememberMemory(
                yield* memberDb(owner),
                workspaceId,
                TESTS_RUN,
                undefined,
                undefined,
                managers(coder),
              )).kind,
              MEMORY_OUTCOME.NOT_FOUND,
            );
            assert.deepEqual(
              (yield* listMemories(yield* memberDb(owner), workspaceId, managers(first))).map(
                (kept) => kept.text,
              ),
              [DEPLOYS],
            );
          }),
      );

      it.effect(
        "a full Manager's memory makes room from its own memories alone, leaving the workspace's and another Manager's",
        () =>
          Effect.gen(function* () {
            const { owner, teammate, workspaceId } = yield* openTeam;
            const first = yield* openManager(owner, workspaceId);
            const second = yield* openManager(teammate, workspaceId);
            const oldest = new Date(0);
            const older = new Date(1_000);

            yield* Database.use((db) =>
              db.insert(memory).values([
                {
                  organizationId: workspaceId,
                  userId: owner,
                  managerId: null,
                  text: TESTS_RUN,
                  createdAt: oldest,
                  updatedAt: oldest,
                },
                {
                  organizationId: workspaceId,
                  userId: teammate,
                  managerId: second,
                  text: DEPLOYS,
                  createdAt: oldest,
                  updatedAt: oldest,
                },
                ...Array.from({ length: MEMORY_BOUNDS.MAX_MEMORIES }, (_, place) => ({
                  organizationId: workspaceId,
                  userId: owner,
                  managerId: first,
                  text: `The first Manager's fact number ${place}.`,
                  createdAt: older,
                  updatedAt: new Date(older.getTime() + place),
                })),
              ]),
            );

            const kept = yield* rememberMemory(
              yield* memberDb(owner),
              workspaceId,
              DEPLOYS_CORRECTED,
              undefined,
              undefined,
              managers(first),
            );

            expect("evicted" in kept && kept.evicted.map((gone) => gone.text)).toEqual([
              "The first Manager's fact number 0.",
            ]);
            expect(yield* wordsOf(owner, workspaceId)).toEqual([TESTS_RUN]);
            expect(
              (yield* listMemories(yield* memberDb(owner), workspaceId, managers(second))).map(
                (each) => each.text,
              ),
            ).toEqual([DEPLOYS]);
            expect(
              yield* countMemoriesIn(yield* memberDb(owner), workspaceId, managers(first)),
            ).toBe(MEMORY_BOUNDS.MAX_MEMORIES);
          }),
      );

      it.effect(
        "a memory is forgotten by the member whose words it holds or one who manages the workspace, and by no other member",
        () =>
          Effect.gen(function* () {
            const { owner, teammate, workspaceId } = yield* openTeam;
            const third = yield* openAccount;
            yield* joinWorkspace(workspaceId, third);

            const owners = keptId(
              yield* rememberMemory(yield* memberDb(owner), workspaceId, DEPLOYS, undefined),
            );

            const teammates = keptId(
              yield* rememberMemory(yield* memberDb(teammate), workspaceId, TESTS_RUN, undefined),
            );

            const refused = yield* forgetMemory(yield* memberDb(third), workspaceId, owners, false);

            const ownWords = yield* forgetMemory(
              yield* memberDb(teammate),
              workspaceId,
              teammates,
              false,
            );

            const managed = yield* forgetMemory(yield* memberDb(third), workspaceId, owners, true);

            assert.equal(refused.outcome, MEMORY_FORGET.NOT_PERMITTED);
            assert.equal(ownWords.outcome, MEMORY_FORGET.FORGOTTEN);
            assert.equal(managed.outcome, MEMORY_FORGET.FORGOTTEN);
            assert.deepEqual(yield* wordsOf(owner, workspaceId), []);
          }),
      );
    });

    describe("a workspace's memory recalls", () => {
      function keptId(outcome: MemoryOutcome): string {
        assert.ok("memory" in outcome, `nothing was written: ${outcome.kind}`);

        return outcome.memory.id;
      }

      const openRecalling = Effect.gen(function* () {
        const owner = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);
        const agentId = yield* openAgentOnOwnTask(owner, workspaceId);

        const deploys = keptId(
          yield* rememberMemory(
            yield* memberDb(owner),
            workspaceId,
            "Deployments go out from main.",
            undefined,
          ),
        );

        const tests = keptId(
          yield* rememberMemory(
            yield* memberDb(owner),
            workspaceId,
            "Store tests run on PGlite.",
            undefined,
          ),
        );

        return { owner, workspaceId, source: { agentId, messageId: randomUUID() }, deploys, tests };
      });

      it.effect("no workspace logs a recall of another's memory, nor reads another's recalls", () =>
        Effect.gen(function* () {
          const { owner, workspaceId, source, deploys } = yield* openRecalling;
          const elsewhere = yield* openWorkspace(owner);

          yield* logMemoryRecalls(elsewhere, [deploys], source);
          const beforeOwn = yield* tallyMemoryRecalls(workspaceId, [deploys]);
          yield* logMemoryRecalls(workspaceId, [deploys], source);
          const recalledAt = yield* Clock.currentTimeMillis;
          const fromElsewhere = yield* tallyMemoryRecalls(elsewhere, [deploys]);

          assert.deepEqual(beforeOwn.get(deploys), { recalls30d: 0, lastRecalledAt: null });
          assert.deepEqual(fromElsewhere.get(deploys), { recalls30d: 0, lastRecalledAt: null });
          assert.deepEqual((yield* tallyMemoryRecalls(workspaceId, [deploys])).get(deploys), {
            recalls30d: 1,
            lastRecalledAt: recalledAt,
          });
        }),
      );

      const WINDOW = Duration.toMillis(Duration.days(MEMORY_RECALL_WINDOW_DAYS));
      const NOW = Date.UTC(2027, 0, 1);

      const recallAt = (
        { workspaceId, source }: Effect.Success<typeof openRecalling>,
        memoryId: string,
        instants: readonly number[],
      ) =>
        Database.use((db) =>
          db.insert(memoryRecall).values(
            instants.map((at) => ({
              organizationId: workspaceId,
              memoryId,
              ...source,
              recalledAt: new Date(at),
            })),
          ),
        );

      const recallsOf = (memoryId: string) =>
        Effect.map(
          Database.use((db) =>
            db
              .select({ at: memoryRecall.recalledAt })
              .from(memoryRecall)
              .where(eq(memoryRecall.memoryId, memoryId))
              .orderBy(asc(memoryRecall.recalledAt)),
          ),
          (rows) => rows.map((row) => row.at.getTime()),
        );

      it.effect(
        "pruning drops only recalls past the window, and changes no workspace's tallies",
        () =>
          Effect.gen(function* () {
            yield* TestClock.setTime(NOW);
            const one = yield* openRecalling;
            const other = yield* openRecalling;
            const opens = NOW - WINDOW;

            yield* recallAt(one, one.deploys, [opens - 2, opens - 1, opens, NOW - 1]);
            yield* recallAt(one, one.tests, [opens - 3, opens - 2]);
            yield* recallAt(other, other.deploys, [opens - 9, opens - 8]);

            const tallies = Effect.all([
              tallyMemoryRecalls(one.workspaceId, [one.deploys, one.tests]),
              tallyMemoryRecalls(other.workspaceId, [other.deploys, other.tests]),
            ]);

            const before = yield* tallies;
            yield* pruneMemoryRecalls(new Date(NOW));

            assert.deepEqual(yield* recallsOf(one.deploys), [opens, NOW - 1]);
            assert.deepEqual(yield* recallsOf(one.tests), [opens - 2]);
            assert.deepEqual(yield* recallsOf(other.deploys), [opens - 8]);
            assert.deepEqual(yield* tallies, before);
            assert.deepEqual(before[0].get(one.deploys), {
              recalls30d: 2,
              lastRecalledAt: NOW - 1,
            });
            assert.deepEqual(before[1].get(other.deploys), {
              recalls30d: 0,
              lastRecalledAt: opens - 8,
            });
            assert.equal(yield* pruneMemoryRecalls(new Date(NOW)), 0);
          }),
      );

      it.effect("a prune deletes one bounded batch, and the next takes what it left", () =>
        Effect.gen(function* () {
          const recalling = yield* openRecalling;
          const opens = NOW - WINDOW;
          yield* pruneMemoryRecalls(new Date(NOW));

          yield* recallAt(
            recalling,
            recalling.deploys,
            Array.from({ length: MEMORY_RECALL_PRUNE.ROWS + 3 }, (_, index) => opens - 1 - index),
          );

          assert.equal(yield* pruneMemoryRecalls(new Date(NOW)), MEMORY_RECALL_PRUNE.ROWS);
          assert.equal(yield* pruneMemoryRecalls(new Date(NOW)), 2);
          assert.equal(yield* pruneMemoryRecalls(new Date(NOW)), 0);
          assert.deepEqual(yield* recallsOf(recalling.deploys), [opens - 1]);
        }),
      );
    });
  },
);
