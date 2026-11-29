import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { createAgent } from "@repo/database/models/agent-store";
import { readManagerChatMessage } from "@repo/database/models/manager-chat-messages";
import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { managerChatMessage } from "@repo/database/schemas/manager-chat-message";
import { messages } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { getTestDB, startTask } from "@repo/database/testing";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { CONVERSATION_MEDIA_TYPE } from "@repo/features/conversation-picture-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { pngBytes } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import { Effect, Layer, Option } from "effect";
import { ACTION_RESULT_STATUS, MESSAGE_ROLE } from "../core.js";
import { keepPictureBytesOne } from "../storage/attachment-keeps.js";
import { memoryBlobStore } from "../testing/blob-store-fake.js";
import { backfillChatPictures } from "./chat-picture-backfill.js";

/**
 * chat-picture-backfill.test.ts -- the one-off backfill over a real dialect: a dry call counts and changes nothing, a writing call carries the picture a Manager's old message drew that reads onto it as its file and leaves the one that does not in its words, and a call after it finds nothing left.
 *
 * Synthetic accounts, tasks, and words throughout.
 */

const blobs = memoryBlobStore();

/** An agent the account starts where `place` says: on a task, or on no task in a workspace. */
const started = (
  userId: string,
  place: { readonly taskId: string } | { readonly taskId: null; readonly workspaceId: string },
) =>
  Effect.map(
    createAgent(userId, {
      ...place,
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      repository: null,
      descriptionSnapshot: null,
      prompt: "Ship the invitations.",
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
    }),
    (made) => Option.getOrThrow(made).agent,
  );

it.layer(Layer.merge(getTestDB(), blobs.layer))("the chat picture backfill", (it) => {
  it.effect(
    "carries the picture an old Manager message drew that reads onto it as its file, only on a writing call, cutting that picture alone from its words and leaving one that does not read as written",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const userId = `user-${randomUUID()}`;
        yield* db.insert(user).values({ id: userId, name: "Ada", email: `${userId}@app.test` });
        const task = yield* startTask(userId, { name: "Teammate invitations" });
        const teammate = yield* started(userId, { taskId: task.id });
        const manager = yield* started(userId, { taskId: null, workspaceId: task.workspaceId });

        yield* db
          .update(agentTable)
          .set({ kind: AGENT_KIND.MANAGER })
          .where(eq(agentTable.id, manager.id));

        // The teammate showed a picture with show_media, as its journal stores the call.
        const target = { userId, conversationId: teammate.conversationId };

        const picture = {
          bytes: pngBytes(4, 3, 1),
          contentType: CONVERSATION_MEDIA_TYPE.PNG,
          width: 4,
          height: 3,
        };

        const shown = Option.getOrThrow(yield* keepPictureBytesOne(target, picture));

        yield* db.insert(messages).values({
          ...target,
          seq: 1,
          clientId: randomUUID(),
          role: MESSAGE_ROLE.ASSISTANT,
          // SAFETY: the part is the stored vocabulary's, spelled as the relay writes a tool's call.
          parts: [
            {
              type: `tool-${AGENT_TOOL.SHOW_MEDIA}`,
              toolCallId: "call-1",
              state: "output-available",
              input: { images: [{ path: "shots/form.png", caption: "The form" }] },
              output: { status: ACTION_RESULT_STATUS.ACCEPTED, pictures: [{ ...shown }] },
            },
          ] as never,
          placedAt: new Date(),
        });

        const gone = "![After, dark](shots/gone.png)";
        const text = `Fixed in 108.\n\n![Before, light](${shown.id})\n\n${gone}`;

        yield* db.insert(managerChatMessage).values({
          agentId: manager.id,
          id: "old-message",
          clientKey: randomUUID(),
          authorKind: MANAGER_CHAT_AUTHOR.AGENT,
          authorUserId: null,
          authorName: "Release manager",
          text,
          attachments: [],
          createdAt: new Date(),
        });

        const row = () =>
          Effect.map(readManagerChatMessage(userId, manager.id, "old-message"), Option.getOrThrow);

        const dry = yield* backfillChatPictures(true);

        assert.deepEqual(
          [dry.messages, dry.pictures, dry.readable, dry.asWords, dry.left, dry.changed],
          [1, 2, 1, 1, 1, []],
        );
        assert.deepEqual([(yield* row()).text, (yield* row()).attachments], [text, []]);

        const written = yield* backfillChatPictures(false);

        assert.deepEqual(
          [written.changed, written.moved, written.failed],
          [["old-message"], 1, []],
        );
        const after = yield* row();
        // Every byte of the words stands but the picture now carried.
        assert.equal(after.text, `Fixed in 108.\n\n\n\n${gone}`);
        const [carried, ...more] = after.attachments;
        assert.ok(carried !== undefined && "id" in carried && more.length === 0);
        assert.deepEqual(
          [carried.mediaType, carried.width, carried.height, carried.caption],
          [CONVERSATION_MEDIA_TYPE.PNG, 4, 3, "Before, light"],
        );

        assert.equal((yield* backfillChatPictures(false)).messages, 0);
      }),
  );
});
