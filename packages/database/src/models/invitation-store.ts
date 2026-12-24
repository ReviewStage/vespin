import { randomUUID } from "node:crypto";
import {
  INVITATION_ROLE,
  type WorkspaceInvitation,
} from "@repo/features/workspace-invitation-wire";
import { and, eq, gt, inArray } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { findRow, findRowOption, findRows, type RowOf } from "../core/rows.js";
import { invitation, member, organization, user } from "../schemas/auth.js";
import { INVITATION_STATUS } from "../storage-vocabulary.js";
import { WORKSPACE_NAME } from "./workspace-store.js";

export type InvitationStoreEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export type InvitationRow = RowOf<typeof findInvitations>;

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

export type InvitationMade = Omit<typeof InvitationMadeSchema.Type, "id">;

const INVITATION_COLUMNS = {
  id: invitation.id,
  email: invitation.email,
  role: invitation.role,
  status: invitation.status,
  expiresAt: invitation.expiresAt,
} as const;

const findInvitations = findRows({
  Request: Schema.String,
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select(INVITATION_COLUMNS)
        .from(invitation)
        .where(eq(invitation.organizationId, organizationId)),
    ),
});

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

const insertInvitation = findRow({
  Request: InvitationMadeSchema,
  execute: (made) =>
    Database.use((db) =>
      db
        .insert(invitation)
        .values({ ...made, status: INVITATION_STATUS.PENDING })
        .returning(INVITATION_COLUMNS),
    ),
});

const insertInvitations = findRows({
  Request: Schema.Array(InvitationMadeSchema),
  execute: (made) =>
    Database.use((db) =>
      db
        .insert(invitation)
        .values(made.map((one) => ({ ...one, status: INVITATION_STATUS.PENDING })))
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

export function invitationRoleOf(role: string | null): WorkspaceInvitation["role"] {
  return role === INVITATION_ROLE.ADMIN ? INVITATION_ROLE.ADMIN : INVITATION_ROLE.MEMBER;
}

export function invitationOfId(
  id: string,
): InvitationStoreEffect<Option.Option<AddressedInvitation>> {
  return findInvitation(id);
}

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

export function workspaceMemberAddresses(
  organizationId: string,
  emails: readonly string[],
): InvitationStoreEffect<readonly string[]> {
  if (emails.length === 0) return Effect.succeed([]);

  return Effect.map(findMemberEmails({ organizationId, emails }), (rows) =>
    rows.map((row) => row.email.toLowerCase()),
  );
}

export function createWorkspaceInvitation(
  made: InvitationMade,
): InvitationStoreEffect<InvitationRow> {
  return insertInvitation({ ...made, id: randomUUID() }).pipe(
    Effect.catchTag("NoSuchElementError", (missing) => Effect.die(missing)),
  );
}

export function createWorkspaceInvitations(
  made: readonly InvitationMade[],
): InvitationStoreEffect<readonly InvitationRow[]> {
  if (made.length === 0) return Effect.succeed([]);

  return insertInvitations(made.map((one) => ({ ...one, id: randomUUID() })));
}

export function cancelWorkspaceInvitation(
  organizationId: string,
  invitationId: string,
): InvitationStoreEffect<boolean> {
  return Effect.map(updateCanceled({ organizationId, invitationId }), (rows) => rows.length > 0);
}
