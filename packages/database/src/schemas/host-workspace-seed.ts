import { bigint, index, integer, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { organization, user } from "./auth.js";
import { device } from "./device.js";
import { repositoryId } from "./github-repository.js";

export const hostWorkspaceSeedTable = pgTable(
  "host_workspace_seed",
  {
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    deviceId: uuid("device_id")
      .notNull()
      .references(() => device.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    generation: integer("generation").notNull(),
    base: text("base").notNull(),
    repositories: text("repositories").array().notNull(),
    repositoryIds: bigint("repository_ids", { mode: "number" }).array(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    imageDigest: text("image_digest"),
    publishedAt: timestamptz("published_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.organizationId, table.deviceId] }),
    index("host_workspace_seed_user").on(table.userId),
    index("host_workspace_seed_device").on(table.deviceId),
  ],
);

export const hostWorkspaceSeedFailureTable = pgTable(
  "host_workspace_seed_failure",
  {
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    deviceId: uuid("device_id")
      .notNull()
      .references(() => device.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    repository: text("repository").notNull(),
    repositoryId: repositoryId(),
    failure: text("failure").notNull(),
    failedAt: timestamptz("failed_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.organizationId, table.deviceId, table.repository] }),
    index("host_workspace_seed_failure_repository_id").on(table.repositoryId),
  ],
);
