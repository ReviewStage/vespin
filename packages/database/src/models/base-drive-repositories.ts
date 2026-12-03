import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { and, asc, eq } from "drizzle-orm";
import { type Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { member } from "../schemas/auth.js";
import { githubInstallation } from "../schemas/github-installation.js";
import type { AgentStoreEffect } from "./agent-store.js";

const BaseDriveWorkspaceSchema = Schema.Struct({
  workspaceId: Schema.String,
  userId: Schema.String,
});

export type BaseDriveWorkspace = typeof BaseDriveWorkspaceSchema.Type;

const findBaseDriveWorkspaceOfInstallation = SqlSchema.findOneOption({
  Request: Schema.Number,
  Result: BaseDriveWorkspaceSchema,
  execute: (installationId) =>
    Database.use((db) =>
      db
        .select({ workspaceId: member.organizationId, userId: member.userId })
        .from(githubInstallation)
        .innerJoin(member, eq(member.organizationId, githubInstallation.organizationId))
        .where(
          and(
            eq(githubInstallation.installationId, installationId),
            eq(member.role, WORKSPACE_ROLE.OWNER),
          ),
        )
        .orderBy(asc(member.createdAt))
        .limit(1),
    ),
});

export function baseDriveWorkspaceOfInstallation(
  installationId: number,
): AgentStoreEffect<Option.Option<BaseDriveWorkspace>> {
  return findBaseDriveWorkspaceOfInstallation(installationId);
}

const findWorkspaceDriveOwner = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: BaseDriveWorkspaceSchema,
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select({ workspaceId: member.organizationId, userId: member.userId })
        .from(member)
        .where(
          and(eq(member.organizationId, organizationId), eq(member.role, WORKSPACE_ROLE.OWNER)),
        )
        .orderBy(asc(member.createdAt))
        .limit(1),
    ),
});

export function workspaceDriveOwner(
  organizationId: string,
): AgentStoreEffect<Option.Option<BaseDriveWorkspace>> {
  return findWorkspaceDriveOwner(organizationId);
}
