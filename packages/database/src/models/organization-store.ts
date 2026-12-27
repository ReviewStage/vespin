import { MANAGER_ROLE } from "@repo/features/agent-wire";
import { WORKSPACE_ROLE, type WorkspaceRole } from "@repo/features/workspace-wire";
import { and, eq, inArray } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import * as SqlClient from "effect/sql/SqlClient";
import {
  Database,
  type DatabaseServices,
  inTransaction,
  type StoreFailure,
} from "../core/query.js";
import type {
  ManagedWorkspaceDatabase,
  OwnedWorkspaceDatabase,
  WorkspaceDatabase,
} from "../core/scoped-db.js";
import { agentTable } from "../schemas/agent.js";
import { invitation, member, organization } from "../schemas/auth.js";
import { memory } from "../schemas/memory.js";
import { conversations } from "../schemas/storage.js";
import { deletingAttachments } from "./attachment-blob-tombstones.js";
import { transactionArmingDueChecks } from "./due-checks.js";
import { leaveWorkspaceManagers, type ManagerDeparture } from "./manager-member-store.js";

export type OrganizationStoreEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const MemberKeySchema = Schema.Struct({ organizationId: Schema.String, userId: Schema.String });

const deleteMember = SqlSchema.void({
  Request: MemberKeySchema,
  execute: ({ organizationId, userId }) =>
    Database.use((db) =>
      db
        .delete(member)
        .where(and(eq(member.organizationId, organizationId), eq(member.userId, userId))),
    ),
});

const updateMemberRole = SqlSchema.void({
  Request: Schema.Struct({ ...MemberKeySchema.fields, role: Schema.String }),
  execute: ({ organizationId, userId, role }) =>
    Database.use((db) =>
      db
        .update(member)
        .set({ role })
        .where(and(eq(member.organizationId, organizationId), eq(member.userId, userId))),
    ),
});

const updateName = SqlSchema.void({
  Request: Schema.Struct({ organizationId: Schema.String, name: Schema.String }),
  execute: ({ organizationId, name }) =>
    Database.use((db) =>
      db.update(organization).set({ name }).where(eq(organization.id, organizationId)),
    ),
});

const updateLogo = SqlSchema.void({
  Request: Schema.Struct({ organizationId: Schema.String, logo: Schema.NullOr(Schema.String) }),
  execute: ({ organizationId, logo }) =>
    Database.use((db) =>
      db.update(organization).set({ logo }).where(eq(organization.id, organizationId)),
    ),
});

const deleteMembersOf = SqlSchema.void({
  Request: Schema.String,
  execute: (organizationId) =>
    Database.use((db) => db.delete(member).where(eq(member.organizationId, organizationId))),
});

const deleteInvitationsOf = SqlSchema.void({
  Request: Schema.String,
  execute: (organizationId) =>
    Database.use((db) =>
      db.delete(invitation).where(eq(invitation.organizationId, organizationId)),
    ),
});

const deleteOrganizationRow = SqlSchema.void({
  Request: Schema.String,
  execute: (organizationId) =>
    Database.use((db) => db.delete(organization).where(eq(organization.id, organizationId))),
});

const DELETE_CONVERSATIONS_BATCH = 200;

const deleteAgentConversationBatch = SqlSchema.findAll({
  Request: Schema.String,
  Result: Schema.Struct({ id: Schema.String }),
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .delete(conversations)
        .where(
          inArray(
            conversations.id,
            db
              .select({ id: agentTable.conversationId })
              .from(agentTable)
              .where(eq(agentTable.organizationId, organizationId))
              .limit(DELETE_CONVERSATIONS_BATCH),
          ),
        )
        .returning({ id: conversations.id }),
    ),
});

const deleteAgentConversationsOf = Effect.fnUntraced(function* (organizationId: string) {
  while ((yield* deleteAgentConversationBatch(organizationId)).length > 0);
});

export function removeWorkspaceMember(
  db: WorkspaceDatabase,
  leaverId: string,
): OrganizationStoreEffect<readonly ManagerDeparture[]> {
  const organizationId = db.workspace.id;

  return inTransaction(
    Effect.tap(leaveWorkspaceManagers(organizationId, leaverId), () =>
      deleteMember({ organizationId, userId: leaverId }),
    ),
  );
}

export function setWorkspaceMemberRole(
  db: OwnedWorkspaceDatabase,
  memberId: string,
  role: WorkspaceRole,
): OrganizationStoreEffect<void> {
  return updateMemberRole({ organizationId: db.workspace.id, userId: memberId, role });
}

export function handOverWorkspace(
  db: OwnedWorkspaceDatabase,
  heirId: string,
): OrganizationStoreEffect<void> {
  const organizationId = db.workspace.id;

  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.andThen(
        updateMemberRole({ organizationId, userId: heirId, role: WORKSPACE_ROLE.OWNER }),
        updateMemberRole({ organizationId, userId: db.userId, role: WORKSPACE_ROLE.ADMIN }),
      ),
    ),
  );
}

export function renameWorkspace(
  db: ManagedWorkspaceDatabase,
  name: string,
): OrganizationStoreEffect<void> {
  return updateName({ organizationId: db.workspace.id, name });
}

export function setWorkspaceLogo(
  db: ManagedWorkspaceDatabase,
  logo: string | null,
): OrganizationStoreEffect<void> {
  return updateLogo({ organizationId: db.workspace.id, logo });
}

export const lockOrganizationRow = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ id: Schema.String }),
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select({ id: organization.id })
        .from(organization)
        .where(eq(organization.id, organizationId))
        .for("update"),
    ),
});

const findChiefOfStaffMemory = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ id: Schema.String }),
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select({ id: memory.id })
        .from(memory)
        .innerJoin(
          agentTable,
          and(
            eq(agentTable.id, memory.managerId),
            eq(agentTable.managerRole, MANAGER_ROLE.CHIEF_OF_STAFF),
          ),
        )
        .where(eq(memory.organizationId, organizationId))
        .limit(1),
    ),
});

export function deleteWorkspaceRows(
  db: OwnedWorkspaceDatabase,
  keepRemembered = false,
): OrganizationStoreEffect<boolean> {
  const organizationId = db.workspace.id;

  return transactionArmingDueChecks(
    Effect.gen(function* () {
      yield* lockOrganizationRow(organizationId);

      if (keepRemembered && Option.isSome(yield* findChiefOfStaffMemory(organizationId))) {
        return false;
      }

      yield* deletingAttachments(deleteAgentConversationsOf(organizationId));
      yield* deleteMembersOf(organizationId);
      yield* deleteInvitationsOf(organizationId);
      yield* deletingAttachments(deleteOrganizationRow(organizationId));

      return true;
    }),
  );
}
