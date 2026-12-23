import { bigint, text } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { integrations } from "./domains.js";

export const githubRepository = integrations.table("github_repository", {
  id: bigint("id", { mode: "number" }).primaryKey(),
  fullName: text("full_name").notNull(),
  githubUpdatedAt: timestamptz("github_updated_at").notNull(),
});
