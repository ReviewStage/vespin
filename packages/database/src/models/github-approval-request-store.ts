import { and, eq, exists, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, queryBuilder } from "../core/query.js";
import type { AccountDatabase, MemberDatabase } from "../core/scoped-db.js";
import { GithubApprovalRequestSchema } from "../github-approval-request-json.js";
import { member, organization } from "../schemas/auth.js";
import { managingRole, type WorkspaceStoreEffect } from "./workspace-store.js";

const setRequest = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    organizationId: Schema.String,
    request: GithubApprovalRequestSchema,
  }),
  Result: Schema.Struct({ organizationId: Schema.String }),
  execute: ({ userId, organizationId, request }) =>
    Database.use((db) =>
      db
        .update(organization)
        .set({ githubApprovalRequest: request })
        .where(
          and(
            eq(organization.id, organizationId),
            exists(
              queryBuilder
                .select({ one: member.id })
                .from(member)
                .where(
                  and(
                    eq(member.organizationId, organization.id),
                    eq(member.userId, userId),
                    managingRole(),
                  ),
                ),
            ),
          ),
        )
        .returning({ organizationId: organization.id }),
    ),
});

const clearRequest = SqlSchema.void({
  Request: Schema.String,
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .update(organization)
        .set({ githubApprovalRequest: null })
        .where(eq(organization.id, organizationId)),
    ),
});

const clearRequester = SqlSchema.void({
  Request: Schema.String,
  execute: (userId) =>
    Database.use((db) =>
      db
        .update(organization)
        .set({
          githubApprovalRequest: sql`${organization.githubApprovalRequest} || '{"requestedByUserId": null}'::jsonb`,
        })
        .where(sql`${organization.githubApprovalRequest} ->> 'requestedByUserId' = ${userId}`),
    ),
});

export function recordGitHubApprovalRequest(
  { userId }: MemberDatabase,
  workspaceId: string,
  now: Date,
): WorkspaceStoreEffect<boolean> {
  return Effect.map(
    setRequest({
      userId,
      organizationId: workspaceId,
      request: { requestedByUserId: userId, requestedAt: now },
    }),
    Option.isSome,
  );
}

export function clearGitHubApprovalRequest(organizationId: string): WorkspaceStoreEffect<void> {
  return clearRequest(organizationId);
}

export function forgetGitHubApprovalRequester({
  userId,
}: AccountDatabase): WorkspaceStoreEffect<void> {
  return clearRequester(userId);
}
