import { randomUUID } from "node:crypto";
import { and, eq, gt, inArray, lte, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import {
  Database,
  type DatabaseServices,
  inTransaction,
  type StoreFailure,
} from "../core/query.js";
import { findRowOption, findRows, type RowOf } from "../core/rows.js";
import type { ManagedWorkspaceDatabase } from "../core/scoped-db.js";
import { invitation, member, organization, user } from "../schemas/auth.js";
import { INVITATION_STATUS } from "../storage-vocabulary.js";
import { WORKSPACE_NAME } from "./workspace-store.js";

export { invitationRoleOf } from "@repo/features/workspace-invitation-wire";

export type InvitationStoreEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export type InvitationRow = RowOf<typeof findPending>;

export type AddressedInvitation = RowOf<typeof findInvitation>;

const InvitationMadeSchema = Schema.Struct({
  id: Schema.String,
  organizationId: Schema.String,
  email: Schema.String,
  role: Schema.String,
  inviterId: Schema.String,
  createdAt: Schema.Date,
  expiresAt: Schema.Date,
});

export type InvitationMade = Omit<
  typeof InvitationMadeSchema.Type,
  "id" | "organizationId" | "inviterId"
>;

const INVITATION_COLUMNS = {
  id: invitation.id,
  email: invitation.email,
  role: invitation.role,
  status: invitation.status,
  expiresAt: invitation.expiresAt,
} as const;

const findInvitation = findRowOption({
  Request: Schema.String,
  execute: (id) =>
    Database.use((db) =>
      db
        .select({
          ...INVITATION_COLUMNS,
          organizationId: invitation.organizationId,
          inviterId: invitation.inviterId,
          workspaceName: WORKSPACE_NAME,
        })
        .from(invitation)
        .innerJoin(organization, eq(organization.id, invitation.organizationId))
        .where(eq(invitation.id, id))
        .limit(1),
    ),
});

const findPending = findRows({
  Request: Schema.Struct({ organizationId: Schema.String, now: Schema.Date }),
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

const findMemberEmails = SqlSchema.findAll({
  Request: Schema.Struct({
    organizationId: Schema.String,
    emails: Schema.Array(Schema.String),
  }),
  Result: Schema.Struct({ email: Schema.String }),
  execute: ({ organizationId, emails }) =>
    Database.use((db) =>
      db
        .select({ email: user.email })
        .from(member)
        .innerJoin(user, eq(user.id, member.userId))
        .where(and(eq(member.organizationId, organizationId), inArray(user.email, [...emails]))),
    ),
});

const cancelExpired = SqlSchema.void({
  Request: Schema.Struct({
    organizationId: Schema.String,
    emails: Schema.Array(Schema.String),
    now: Schema.Date,
  }),
  execute: ({ organizationId, emails, now }) =>
    Database.use((db) =>
      db
        .update(invitation)
        .set({ status: INVITATION_STATUS.CANCELED })
        .where(
          and(
            eq(invitation.organizationId, organizationId),
            inArray(sql`lower(${invitation.email})`, [...emails]),
            eq(invitation.status, INVITATION_STATUS.PENDING),
            lte(invitation.expiresAt, now),
          ),
        ),
    ),
});

const insertInvitations = findRows({
  Request: Schema.Array(InvitationMadeSchema),
  execute: (made) =>
    Database.use((db) =>
      db
        .insert(invitation)
        .values(made.map((one) => ({ ...one, status: INVITATION_STATUS.PENDING })))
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

export function isPendingInvitation(
  row: Pick<InvitationRow, "status" | "expiresAt">,
  now: number,
): boolean {
  return row.status === INVITATION_STATUS.PENDING && row.expiresAt.getTime() > now;
}

export function invitationOfId(
  id: string,
): InvitationStoreEffect<Option.Option<AddressedInvitation>> {
  return findInvitation(id);
}

export function pendingWorkspaceInvitations(
  db: ManagedWorkspaceDatabase,
  now: Date,
): InvitationStoreEffect<readonly InvitationRow[]> {
  return findPending({ organizationId: db.workspace.id, now });
}

export function isWorkspaceMemberAddress(
  db: ManagedWorkspaceDatabase,
  email: string,
): InvitationStoreEffect<boolean> {
  return Effect.map(findMemberOfEmail({ organizationId: db.workspace.id, email }), Option.isSome);
}

export function workspaceMemberAddresses(
  db: ManagedWorkspaceDatabase,
  emails: readonly string[],
): InvitationStoreEffect<readonly string[]> {
  if (emails.length === 0) return Effect.succeed([]);

  return Effect.map(findMemberEmails({ organizationId: db.workspace.id, emails }), (rows) =>
    rows.map((row) => row.email.toLowerCase()),
  );
}

function invitationFrom(
  db: ManagedWorkspaceDatabase,
  made: InvitationMade,
): typeof InvitationMadeSchema.Type {
  return { ...made, id: randomUUID(), organizationId: db.workspace.id, inviterId: db.userId };
}

export function createWorkspaceInvitation(
  db: ManagedWorkspaceDatabase,
  made: InvitationMade,
): InvitationStoreEffect<Option.Option<InvitationRow>> {
  return Effect.map(createWorkspaceInvitations(db, [made], made.createdAt), ([row]) =>
    Option.fromUndefinedOr(row),
  );
}

export function createWorkspaceInvitations(
  db: ManagedWorkspaceDatabase,
  made: readonly InvitationMade[],
  now: Date,
): InvitationStoreEffect<readonly InvitationRow[]> {
  if (made.length === 0) return Effect.succeed([]);

  return inTransaction(
    Effect.andThen(
      cancelExpired({
        organizationId: db.workspace.id,
        emails: made.map((one) => one.email.toLowerCase()),
        now,
      }),
      insertInvitations(made.map((one) => invitationFrom(db, one))),
    ),
  );
}

export function cancelWorkspaceInvitation(
  db: ManagedWorkspaceDatabase,
  invitationId: string,
): InvitationStoreEffect<boolean> {
  return Effect.map(
    updateCanceled({ organizationId: db.workspace.id, invitationId }),
    (rows) => rows.length > 0,
  );
}
