import { and, eq, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { member } from "../schemas/auth.js";
import { githubApprovalRequest } from "../schemas/github-approval-request.js";
import { managingRole, type WorkspaceStoreEffect } from "./workspace-store.js";

const upsertRequest = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    organizationId: Schema.String,
    now: Schema.Date,
  }),
  Result: Schema.Struct({ organizationId: Schema.String }),
  execute: ({ userId, organizationId, now }) =>
    Database.use((db) =>
      db
        .insert(githubApprovalRequest)
        .select((qb) =>
          qb
            .select({
              organizationId: member.organizationId,
              requestedByUserId: member.userId,
              requestedAt: sql<Date>`${now.toISOString()}::timestamptz`.as("requested_at"),
            })
            .from(member)
            .where(
              and(
                eq(member.organizationId, organizationId),
                eq(member.userId, userId),
                managingRole(),
              ),
            )
            .limit(1),
        )
        .onConflictDoUpdate({
          target: githubApprovalRequest.organizationId,
          set: { requestedByUserId: userId, requestedAt: now },
        })
        .returning({ organizationId: githubApprovalRequest.organizationId }),
    ),
});

const deleteRequest = SqlSchema.void({
  Request: Schema.String,
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .delete(githubApprovalRequest)
        .where(eq(githubApprovalRequest.organizationId, organizationId)),
    ),
});

export function recordGitHubApprovalRequest(
  db: MemberDatabase,
  workspaceId: string,
  now: Date,
): WorkspaceStoreEffect<boolean> {
  return Effect.map(
    upsertRequest({ userId: db.userId, organizationId: workspaceId, now }),
    Option.isSome,
  );
}

export function clearGitHubApprovalRequest(organizationId: string): WorkspaceStoreEffect<void> {
  return deleteRequest(organizationId);
}
