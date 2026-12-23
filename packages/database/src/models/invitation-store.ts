import { randomUUID } from "node:crypto";
import { and, eq, gt, lte, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import * as SqlClient from "effect/sql/SqlClient";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { invitation, member, user } from "../schemas/auth.js";

export const INVITATION_STATUS = {
  PENDING: "pending",
  ACCEPTED: "accepted",
  CANCELED: "canceled",
} as const;

export type InvitationStoreEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const InvitationRowSchema = Schema.Struct({
  id: Schema.String,
  email: Schema.String,
  role: Schema.NullOr(Schema.String),
  status: Schema.String,
  expiresAt: Schema.Date,
});

export type InvitationRow = typeof InvitationRowSchema.Type;

const InvitationMadeSchema = Schema.Struct({
  id: Schema.String,
  organizationId: Schema.String,
  email: Schema.String,
  role: Schema.String,
  inviterId: Schema.String,
  createdAt: Schema.Date,
  expiresAt: Schema.Date,
});

export type InvitationMade = Omit<typeof InvitationMadeSchema.Type, "id">;

const INVITATION_COLUMNS = {
  id: invitation.id,
  email: invitation.email,
  role: invitation.role,
  status: invitation.status,
  expiresAt: invitation.expiresAt,
} as const;

const findInvitations = SqlSchema.findAll({
  Request: Schema.String,
  Result: InvitationRowSchema,
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select(INVITATION_COLUMNS)
        .from(invitation)
        .where(eq(invitation.organizationId, organizationId)),
    ),
});

const findPending = SqlSchema.findAll({
  Request: Schema.Struct({ organizationId: Schema.String, now: Schema.Date }),
  Result: InvitationRowSchema,
  execute: ({ organizationId, now }) =>
    Database.use((db) =>
      db
        .select(INVITATION_COLUMNS)
        .from(invitation)
        .where(
          and(
            eq(invitation.organizationId, organizationId),
            eq(invitation.status, INVITATION_STATUS.PENDING),
            gt(invitation.expiresAt, now),
          ),
        ),
    ),
});

const findMemberOfEmail = SqlSchema.findOneOption({
  Request: Schema.Struct({ organizationId: Schema.String, email: Schema.String }),
  Result: Schema.Struct({ userId: Schema.String }),
  execute: ({ organizationId, email }) =>
    Database.use((db) =>
      db
        .select({ userId: member.userId })
        .from(member)
        .innerJoin(user, eq(user.id, member.userId))
        .where(and(eq(member.organizationId, organizationId), eq(user.email, email)))
        .limit(1),
    ),
});

const cancelExpired = SqlSchema.void({
  Request: Schema.Struct({
    organizationId: Schema.String,
    email: Schema.String,
    now: Schema.Date,
  }),
  execute: ({ organizationId, email, now }) =>
    Database.use((db) =>
      db
        .update(invitation)
        .set({ status: INVITATION_STATUS.CANCELED })
        .where(
          and(
            eq(invitation.organizationId, organizationId),
            eq(sql`lower(${invitation.email})`, email.toLowerCase()),
            eq(invitation.status, INVITATION_STATUS.PENDING),
            lte(invitation.expiresAt, now),
          ),
        ),
    ),
});

const insertInvitation = SqlSchema.findOneOption({
  Request: InvitationMadeSchema,
  Result: InvitationRowSchema,
  execute: (made) =>
    Database.use((db) =>
      db
        .insert(invitation)
        .values({ ...made, status: INVITATION_STATUS.PENDING })
        .onConflictDoNothing()
        .returning(INVITATION_COLUMNS),
    ),
});

const updateCanceled = SqlSchema.findAll({
  Request: Schema.Struct({ organizationId: Schema.String, invitationId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ organizationId, invitationId }) =>
    Database.use((db) =>
      db
        .update(invitation)
        .set({ status: INVITATION_STATUS.CANCELED })
        .where(
          and(
            eq(invitation.id, invitationId),
            eq(invitation.organizationId, organizationId),
            eq(invitation.status, INVITATION_STATUS.PENDING),
          ),
        )
        .returning({ id: invitation.id }),
    ),
});

export function listWorkspaceInvitations(
  organizationId: string,
): InvitationStoreEffect<readonly InvitationRow[]> {
  return findInvitations(organizationId);
}

export function pendingWorkspaceInvitations(
  organizationId: string,
  now: Date,
): InvitationStoreEffect<readonly InvitationRow[]> {
  return findPending({ organizationId, now });
}

export function isWorkspaceMemberAddress(
  organizationId: string,
  email: string,
): InvitationStoreEffect<boolean> {
  return Effect.map(findMemberOfEmail({ organizationId, email }), Option.isSome);
}

export function createWorkspaceInvitation(
  made: InvitationMade,
): InvitationStoreEffect<Option.Option<InvitationRow>> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.andThen(
        cancelExpired({
          organizationId: made.organizationId,
          email: made.email,
          now: made.createdAt,
        }),
        insertInvitation({ ...made, id: randomUUID() }),
      ),
    ),
  );
}

export function cancelWorkspaceInvitation(
  organizationId: string,
  invitationId: string,
): InvitationStoreEffect<boolean> {
  return Effect.map(updateCanceled({ organizationId, invitationId }), (rows) => rows.length > 0);
}
