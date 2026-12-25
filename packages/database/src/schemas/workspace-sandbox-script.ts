import type { LooseTaskSectionIcon } from "@repo/features/task-section-wire";
import {
  REPOSITORY_SCRIPT_KIND,
  type RepositoryScriptKind,
  RUN_ACTION_AVAILABILITY,
  type RunActionAvailability,
} from "@repo/features/workspace-sandbox-setup-wire";
import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, updatedAt } from "./_helpers.js";
import { organization } from "./auth.js";
import { workspaceRepository } from "./workspace-repository.js";

export const workspaceInstallScript = pgTable("workspace_install_script", {
  organizationId: text("organization_id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  script: text("script").notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const workspaceRepositorySetup = pgTable(
  "workspace_repository_setup",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    repository: text("repository").notNull(),
    script: text("script").notNull(),
    kind: text("kind")
      .$type<RepositoryScriptKind>()
      .notNull()
      .default(REPOSITORY_SCRIPT_KIND.SETUP),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("workspace_repository_setup_organization_repository_kind").on(
      table.organizationId,
      sql`lower(${table.repository})`,
      table.kind,
    ),
  ],
);

export const workspaceRepositoryRunAction = pgTable(
  "workspace_repository_run_action",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    repository: text("repository").notNull(),
    workspaceRepositoryId: uuid("workspace_repository_id").references(
      () => workspaceRepository.id,
      {
        onDelete: "cascade",
      },
    ),
    position: integer("position").notNull(),
    label: text("label").notNull(),
    command: text("command").notNull(),
    icon: jsonb("icon").$type<LooseTaskSectionIcon>(),
    isDefault: boolean("is_default").notNull().default(false),
    availableIn: text("available_in")
      .$type<RunActionAvailability>()
      .notNull()
      .default(RUN_ACTION_AVAILABILITY.BOTH),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("workspace_repository_run_action_repository_position").on(
      table.organizationId,
      sql`lower(${table.repository})`,
      table.position,
    ),
    index("workspace_repository_run_action_workspace_repository_position").on(
      table.workspaceRepositoryId,
      table.position,
    ),
    uniqueIndex("workspace_repository_run_action_repository_default")
      .on(table.organizationId, sql`lower(${table.repository})`)
      .where(sql`${table.isDefault}`),
  ],
);
