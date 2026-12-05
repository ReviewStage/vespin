import { CONVERSATION_PICTURE_BOUNDS } from "@repo/features/conversation-picture-wire";
import { INBOX_IMAGE_TYPE } from "@repo/features/inbox-wire";
import { Effect } from "effect";
import { Database, type QueryError } from "../core/query.js";
import type { ConversationTarget } from "../models/writer.js";
import { attachment } from "../schemas/attachment.js";

export function fillConversationPictures(
  target: ConversationTarget,
  byteCount: number,
): Effect.Effect<void, QueryError, Database> {
  const most = CONVERSATION_PICTURE_BOUNDS.MAX_BYTES;
  const rows = Math.ceil(byteCount / most);

  return Effect.asVoid(
    Database.use((db) =>
      db.insert(attachment).values(
        Array.from({ length: rows }, (_, index) => ({
          userId: target.userId,
          conversationId: target.conversationId,
          sha256: index.toString(16).padStart(64, "f"),
          contentType: INBOX_IMAGE_TYPE.PNG,
          width: 1,
          height: 1,
          byteCount: Math.min(most, byteCount - index * most),
          bytes: new Uint8Array([0]),
          createdAt: new Date(),
        })),
      ),
    ),
  );
}
