import {
  COMPOSER_DRAFT_BOUNDS,
  type ComposerDraftFile,
  type ComposerDraftPlace,
} from "@repo/features/composer-draft-wire";
import { INBOX_REPLY, type InboxFormValue, type InboxReplyKind } from "@repo/features/inbox-wire";
import { sql } from "drizzle-orm";
import { check, index, integer, jsonb, primaryKey, text, unique, uuid } from "drizzle-orm/pg-core";
import { bound, literal, timestamptz } from "./_helpers.js";
import { organization, user } from "./auth.js";
import { comms } from "./domains.js";

const REPLY_KINDS = sql.join(
  Object.values(INBOX_REPLY).map((kind) => literal(kind)),
  sql`, `,
);

export const composerDraft = comms.table(
  "draft",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    placeKey: text("place_key").notNull(),
    place: jsonb("place").$type<ComposerDraftPlace>().notNull(),
    text: text("text").notNull(),
    choices: jsonb("choices").$type<readonly string[]>(),
    values: jsonb("values").$type<readonly InboxFormValue[]>(),
    steps: jsonb("steps").$type<readonly number[]>(),
    press: text("press").$type<InboxReplyKind>(),
    revision: integer("revision"),
    files: jsonb("files").$type<readonly ComposerDraftFile[]>(),
    updatedAt: timestamptz("updated_at").notNull(),
  },
  (table) => [
    unique("composer_draft_user_organization_place_key").on(
      table.userId,
      table.organizationId,
      table.placeKey,
    ),
    index("composer_draft_user_organization").on(table.userId, table.organizationId),
    index("composer_draft_organization").on(table.organizationId),
    check(
      "composer_draft_place_key",
      sql`char_length(${table.placeKey}) between 1 and ${bound(COMPOSER_DRAFT_BOUNDS.MAX_PLACE_KEY_CHARS)}`,
    ),
    check(
      "composer_draft_text",
      sql`char_length(${table.text}) <= ${bound(COMPOSER_DRAFT_BOUNDS.MAX_TEXT_CHARS)}`,
    ),
    check(
      "composer_draft_press",
      sql`${table.press} is null or ${table.press} in (${REPLY_KINDS})`,
    ),
    check("composer_draft_revision", sql`${table.revision} is null or ${table.revision} >= 0`),
  ],
);

export const composerDraftClear = comms.table(
  "composer_draft_clear",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    placeKey: text("place_key").notNull(),
    clearedAt: timestamptz("cleared_at").notNull(),
  },
  (table) => [
    primaryKey({
      name: "composer_draft_clear_pkey",
      columns: [table.userId, table.organizationId, table.placeKey],
    }),
    index("composer_draft_clear_user_cleared").on(table.userId, table.clearedAt),
    index("composer_draft_clear_organization").on(table.organizationId),
  ],
);
