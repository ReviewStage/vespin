import { Database, queryBuilder } from "@repo/database/core/query";
import type { WorkspaceStoreEffect } from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { member, user } from "@repo/database/schemas/auth";
import { automation } from "@repo/database/schemas/automation";
import { descriptionRevision } from "@repo/database/schemas/description-revision";
import { inboxItem } from "@repo/database/schemas/inbox";
import { task } from "@repo/database/schemas/task";
import { pinnedPictureUrl } from "@repo/features/account-picture";
import { AUTOMATION_SCOPE } from "@repo/features/automation-wire";
import type { FormerMember, WorkspaceMember, WorkspaceRole } from "@repo/features/workspace-wire";
import { roleOf, WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { and, asc, eq, inArray, isNotNull, notInArray, or, type SQL } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";

const ROLE_ORDER: readonly WorkspaceRole[] = [
  WORKSPACE_ROLE.OWNER,
  WORKSPACE_ROLE.ADMIN,
  WORKSPACE_ROLE.MEMBER,
];

const findMembers = SqlSchema.findAll({
  Request: Schema.String,
  Result: Schema.Struct({
    userId: Schema.String,
    name: Schema.String,
    email: Schema.String,
    role: Schema.String,
    image: Schema.NullOr(Schema.String),
  }),
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select({
          userId: user.id,
          name: user.name,
          email: user.email,
          role: member.role,
          image: user.image,
        })
        .from(member)
        .innerJoin(user, eq(user.id, member.userId))
        .where(eq(member.organizationId, organizationId))
        .orderBy(asc(user.name), asc(user.id)),
    ),
});

export function formerOf(organizationId: string): SQL | undefined {
  const tasks = queryBuilder
    .select({ id: task.id })
    .from(task)
    .where(eq(task.organizationId, organizationId));

  return and(
    or(
      inArray(
        user.id,
        queryBuilder
          .select({ id: task.userId })
          .from(task)
          .where(eq(task.organizationId, organizationId)),
      ),
      inArray(
        user.id,
        queryBuilder
          .select({ id: task.assigneeId })
          .from(task)
          .where(and(eq(task.organizationId, organizationId), isNotNull(task.assigneeId))),
      ),
      inArray(
        user.id,
        queryBuilder
          .select({ id: agentTable.userId })
          .from(agentTable)
          .where(eq(agentTable.organizationId, organizationId)),
      ),
      inArray(
        user.id,
        queryBuilder
          .select({ id: automation.userId })
          .from(automation)
          .where(
            and(
              eq(automation.organizationId, organizationId),
              eq(automation.scope, AUTOMATION_SCOPE.WORKSPACE),
            ),
          ),
      ),
      inArray(
        user.id,
        queryBuilder
          .select({ id: descriptionRevision.userId })
          .from(descriptionRevision)
          .where(
            and(inArray(descriptionRevision.taskId, tasks), isNotNull(descriptionRevision.userId)),
          ),
      ),
      inArray(
        user.id,
        queryBuilder
          .select({ id: inboxItem.answeredBy })
          .from(inboxItem)
          .where(
            and(eq(inboxItem.organizationId, organizationId), isNotNull(inboxItem.answeredBy)),
          ),
      ),
    ),
    notInArray(
      user.id,
      queryBuilder
        .select({ id: member.userId })
        .from(member)
        .where(eq(member.organizationId, organizationId)),
    ),
  );
}

const findFormer = SqlSchema.findAll({
  Request: Schema.String,
  Result: Schema.Struct({
    userId: Schema.String,
    name: Schema.String,
    image: Schema.NullOr(Schema.String),
  }),
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select({ userId: user.id, name: user.name, image: user.image })
        .from(user)
        .where(formerOf(organizationId))
        .orderBy(asc(user.name), asc(user.id)),
    ),
});

export function listMembers(
  organizationId: string,
): WorkspaceStoreEffect<readonly WorkspaceMember[]> {
  return Effect.map(findMembers(organizationId), (rows) => {
    const members = rows.map(({ image, ...row }): WorkspaceMember => {
      const listed = { ...row, role: roleOf(row.role) };
      const pictureUrl = pinnedPictureUrl(image);

      return pictureUrl === undefined ? listed : { ...listed, pictureUrl };
    });

    return ROLE_ORDER.flatMap((role) => members.filter((one) => one.role === role));
  });
}

export function listFormerMembers(
  organizationId: string,
): WorkspaceStoreEffect<readonly FormerMember[]> {
  return Effect.map(findFormer(organizationId), (rows) =>
    rows.map(({ image, ...row }): FormerMember => {
      const pictureUrl = pinnedPictureUrl(image);

      return pictureUrl === undefined ? row : { ...row, pictureUrl };
    }),
  );
}
