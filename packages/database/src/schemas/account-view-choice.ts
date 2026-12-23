import type { ViewChoiceKey } from "@repo/features/view-choice-wire";
import { index, jsonb, text, unique, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { organization, user } from "./auth.js";
import { iam } from "./domains.js";

export const accountViewChoice = iam.table(
  "view_choice",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    key: text("key").$type<ViewChoiceKey>().notNull(),
    organizationId: text("organization_id").references(() => organization.id, {
      onDelete: "cascade",
    }),
    value: jsonb("value").notNull(),
    updatedAt: timestamptz("updated_at").notNull(),
  },
  (table) => [
    unique("account_view_choice_user_key_organization")
      .on(table.userId, table.key, table.organizationId)
      .nullsNotDistinct(),
    index("account_view_choice_organization").on(table.organizationId),
  ],
);
