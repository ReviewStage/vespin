import type { ManagerChatAttachment } from "@repo/features/manager-chat-live";
import { eq, type SQL, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { queryBuilder } from "../core/query.js";
import { attachment } from "../schemas/attachment.js";
import { messageAttachment } from "../schemas/message-attachment.js";

export function messageAttachments(messageId: AnyPgColumn): SQL<readonly ManagerChatAttachment[]> {
  const attached = queryBuilder
    .select({
      attachments: sql`jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'id', ${attachment.id},
        'url', ${messageAttachment.url},
        'mediaType', coalesce(${attachment.contentType}, ${messageAttachment.mediaType}),
        'name', ${messageAttachment.name},
        'caption', ${messageAttachment.caption},
        'width', ${attachment.width},
        'height', ${attachment.height},
        'byteCount', ${attachment.byteCount},
        'at', ${messageAttachment.textOffset},
        'marks', ${messageAttachment.marks},
        'comparison', ${messageAttachment.comparison}
      )) order by ${messageAttachment.position})`.as("attachments"),
    })
    .from(messageAttachment)
    .leftJoin(attachment, eq(attachment.id, messageAttachment.attachmentId))
    .where(eq(messageAttachment.inboxMessageId, messageId));

  return sql<readonly ManagerChatAttachment[]>`coalesce((${attached}), '[]'::jsonb)`;
}
