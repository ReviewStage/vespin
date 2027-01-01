import type { TaskSectionIcon } from "@repo/features/task-section-wire";
import { sql } from "drizzle-orm";
import { check, index, jsonb, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { SECTION_ENTRY_TARGET, type SectionEntryTargetKind } from "../storage-vocabulary.js";
import { literal, timestamptz } from "./_helpers.js";
import { organization, user } from "./auth.js";

export const taskSection = pgTable(
  "task_section",
  {
    id: uuid("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    icon: jsonb("icon").$type<TaskSectionIcon>(),
    position: text("position"),
    createdAt: timestamptz("created_at").notNull(),
  },
  (table) => [
    index("task_section_user").on(table.userId),
    index("task_section_organization").on(table.organizationId),
  ],
);

const TARGET_KINDS = sql.join(
  Object.values(SECTION_ENTRY_TARGET).map((kind) => literal(kind)),
  sql`, `,
);

export const sectionEntry = pgTable(
  "section_entry",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    targetKind: text("target_kind").$type<SectionEntryTargetKind>().notNull(),
    targetId: uuid("target_id").notNull(),
    sectionId: uuid("section_id")
      .notNull()
      .references(() => taskSection.id, { onDelete: "cascade" }),
    position: text("position"),
    addedAt: timestamptz("added_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.targetKind, table.targetId] }),
    index("section_entry_target").on(table.targetKind, table.targetId),
    index("section_entry_section").on(table.sectionId),
    check("section_entry_target_kind", sql`${table.targetKind} in (${TARGET_KINDS})`),
  ],
);
