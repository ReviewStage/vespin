import { index, text, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { descriptionComment } from "./attachment.js";
import { comms } from "./domains.js";

export const descriptionCommentVersion = comms.table(
  "description_comment_version",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    commentId: uuid("comment_id")
      .notNull()
      .references(() => descriptionComment.id, { onDelete: "cascade" }),
    words: text("words").notNull(),
    writtenAt: timestamptz("written_at").notNull(),
    replacedAt: timestamptz("replaced_at").notNull(),
  },
  (table) => [index("description_comment_version_comment").on(table.commentId, table.replacedAt)],
);
