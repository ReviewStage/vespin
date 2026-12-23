import type { ManagedWorkspaceDatabase, MemberDatabase } from "@repo/database/core/scoped-db";
import {
  cancelWorkspaceInvitation,
  createWorkspaceInvitation,
  createWorkspaceInvitations,
  type InvitationMade,
  type InvitationRow,
  invitationRoleOf,
  isPendingInvitation,
  isWorkspaceMemberAddress,
  pendingWorkspaceInvitations,
  workspaceMemberAddresses,
} from "@repo/database/models/invitation-store";
import {
  INVITATION_EXPIRES_IN_MS,
  INVITATION_ROLE,
  invitationAcceptUrl,
  isInvitableEmail,
  WORKSPACE_INVITE_REFUSAL,
  type WorkspaceInvitation,
  type WorkspaceInviteRefused,
} from "@repo/features/workspace-invitation-wire";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { Clock, Effect, Option } from "effect";
import {
  recordServerEvent,
  SERVER_EVENT,
  SERVER_WORKSPACE_MEMBER_ACTION,
} from "../events/server-events.js";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../http/http-effect.js";
import { logStoreFailure } from "../http/store-failure.js";
import { workspaceInvitationsServed } from "../live/reads/workspace-invitations.js";
import { readAccountPerson, readAccountPicture } from "./account-person.js";
import { InvitationMail } from "./invitation-mail.js";
import { workspaceAs } from "./workspace-access.js";
import { workspaceMarkUrl } from "./workspace-logo.js";

const PENDING_INVITATION_LIMIT = 100;

const INVITER_UNKNOWN = "A teammate";

function pendingInvitations(
  invitations: readonly InvitationRow[],
  origin: string,
  now: number,
): readonly WorkspaceInvitation[] {
  return invitations
    .filter((one) => isPendingInvitation(one, now))
    .toSorted((first, second) => first.expiresAt.getTime() - second.expiresAt.getTime())
    .map((one) => ({
      id: one.id,
      email: one.email,
      role: invitationRoleOf(one.role),
      expiresAt: one.expiresAt.toISOString(),
      acceptUrl: invitationAcceptUrl(origin, one.id, one.email),
    }));
}

const pendingOf = Effect.fn("web/workspacePendingInvitations")(function* (
  db: ManagedWorkspaceDatabase,
  origin: string,
) {
  return yield* hostedStoreOrUnavailable(
    workspaceInvitationsServed.read(
      { userId: db.userId, input: { workspaceId: db.workspace.id } },
      { origin },
    ),
  );
});

const emailInvitations = Effect.fn("web/emailWorkspaceInvitations")(function* (
  invitations: readonly WorkspaceInvitation[],
  workspace: Workspace,
  inviterId: string,
  origin: string,
) {
  if (invitations.length === 0) return;

  const mail = yield* Effect.serviceOption(InvitationMail);

  if (Option.isNone(mail)) return;

  const inviter = yield* readAccountPerson(inviterId).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => undefined),
  );

  const workspacePictureUrl = yield* workspaceMarkUrl(origin, workspace.id);

  const inviterPictureUrl = yield* readAccountPicture(inviterId).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => undefined),
  );

  const inviterLabel = inviter?.name.trim() || inviter?.email || INVITER_UNKNOWN;

  yield* Effect.forEach(
    invitations,
    (invitation) =>
      mail.value.send({
        email: invitation.email,
        acceptUrl: invitation.acceptUrl,
        workspaceName: workspace.name,
        inviterLabel,
        role: invitation.role,
        expiresAt: invitation.expiresAt,
        ...(workspacePictureUrl !== undefined && { workspacePictureUrl }),
        ...(inviterPictureUrl !== undefined && { inviterPictureUrl }),
      }),
    { concurrency: 10, discard: true },
  );
});

export const workspaceInvitationsRead = Effect.fn("web/workspaceInvitationsRead")(function* (
  db: MemberDatabase,
  workspaceId: string,
  origin: string,
) {
  const scoped = yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.ADMIN);

  return { invitations: yield* pendingOf(scoped, origin) };
});

export const workspaceInvite = Effect.fn("web/workspaceInvite")(function* (
  db: MemberDatabase,
  input: {
    readonly workspaceId: string;
    readonly email: string;
    readonly role: WorkspaceInvitation["role"];
  },
  origin: string,
) {
  const scoped = yield* workspaceAs(db, input.workspaceId, WORKSPACE_ROLE.ADMIN);
  const { workspace } = scoped;

  if (input.role === INVITATION_ROLE.ADMIN && workspace.role !== WORKSPACE_ROLE.OWNER) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  }

  const email = input.email.toLowerCase();

  if (!isInvitableEmail(email)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  const now = yield* Clock.currentTimeMillis;

  if (yield* hostedStoreOrUnavailable(isWorkspaceMemberAddress(scoped, email))) {
    return yield* Effect.fail(HOSTED_REFUSAL.ALREADY_INVITED);
  }

  const pending = yield* hostedStoreOrUnavailable(
    pendingWorkspaceInvitations(scoped, new Date(now)),
  );

  if (pending.some((one) => one.email === email)) {
    return yield* Effect.fail(HOSTED_REFUSAL.ALREADY_INVITED);
  }

  if (pending.length >= PENDING_INVITATION_LIMIT) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  }

  const made = yield* hostedStoreOrUnavailable(
    createWorkspaceInvitation(scoped, {
      email,
      role: input.role,
      createdAt: new Date(now),
      expiresAt: new Date(now + INVITATION_EXPIRES_IN_MS),
    }),
  );

  if (Option.isNone(made)) return yield* Effect.fail(HOSTED_REFUSAL.ALREADY_INVITED);

  yield* recordServerEvent(
    SERVER_EVENT.WORKSPACE_INVITE_SEND,
    { userId: db.userId, workspaceId: workspace.id },
    { role: input.role },
  );
  const [invitation] = pendingInvitations([made.value], origin, now);

  if (invitation === undefined) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
  yield* emailInvitations([invitation], workspace, db.userId, new URL(invitation.acceptUrl).origin);

  return { invitation };
});

export const workspaceInviteBatch = Effect.fn("web/workspaceInviteBatch")(function* (
  db: MemberDatabase,
  input: {
    readonly workspaceId: string;
    readonly emails: readonly string[];
    readonly role: WorkspaceInvitation["role"];
  },
  origin: string,
) {
  const scoped = yield* workspaceAs(db, input.workspaceId, WORKSPACE_ROLE.ADMIN);
  const { workspace } = scoped;

  if (input.role === INVITATION_ROLE.ADMIN && workspace.role !== WORKSPACE_ROLE.OWNER) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  }

  const now = yield* Clock.currentTimeMillis;

  const pending = yield* hostedStoreOrUnavailable(
    pendingWorkspaceInvitations(scoped, new Date(now)),
  );

  const pendingEmails = new Set(pending.map((one) => one.email.toLowerCase()));

  const candidates = [
    ...new Set(
      input.emails.map((raw) => raw.toLowerCase()).filter((email) => isInvitableEmail(email)),
    ),
  ];

  const memberEmails = new Set(
    yield* hostedStoreOrUnavailable(workspaceMemberAddresses(scoped, candidates)),
  );

  let pendingCount = pending.length;
  const toCreate: InvitationMade[] = [];
  const refused: WorkspaceInviteRefused[] = [];
  const createdAt = new Date(now);
  const expiresAt = new Date(now + INVITATION_EXPIRES_IN_MS);

  for (const rawEmail of input.emails) {
    const email = rawEmail.toLowerCase();

    if (!isInvitableEmail(email)) {
      refused.push({ email, reason: WORKSPACE_INVITE_REFUSAL.INVALID_EMAIL });
      continue;
    }

    if (pendingEmails.has(email) || memberEmails.has(email)) {
      refused.push({ email, reason: WORKSPACE_INVITE_REFUSAL.ALREADY_INVITED });
      continue;
    }

    if (pendingCount >= PENDING_INVITATION_LIMIT) {
      refused.push({ email, reason: WORKSPACE_INVITE_REFUSAL.LIMIT_REACHED });
      continue;
    }

    pendingEmails.add(email);
    pendingCount += 1;
    toCreate.push({
      email,
      role: input.role,
      createdAt,
      expiresAt,
    });
  }

  const createdRows = yield* hostedStoreOrUnavailable(
    createWorkspaceInvitations(scoped, toCreate, createdAt),
  );

  const createdEmails = new Set(createdRows.map((one) => one.email));

  for (const { email } of toCreate) {
    if (createdEmails.has(email)) continue;
    refused.push({ email, reason: WORKSPACE_INVITE_REFUSAL.ALREADY_INVITED });
  }

  const invitations = pendingInvitations(createdRows, origin, now);

  if (invitations.length !== createdRows.length) {
    return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
  }

  for (const invitation of invitations) {
    yield* recordServerEvent(
      SERVER_EVENT.WORKSPACE_INVITE_SEND,
      { userId: db.userId, workspaceId: workspace.id },
      { role: invitation.role },
    );
  }

  yield* emailInvitations(invitations, workspace, db.userId, origin);

  return { invitations, refused };
});

export const workspaceInvitationCancel = Effect.fn("web/workspaceInvitationCancel")(function* (
  db: MemberDatabase,
  workspaceId: string,
  invitationId: string,
  origin: string,
) {
  const scoped = yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.ADMIN);
  const { workspace } = scoped;
  const pending = yield* pendingOf(scoped, origin);

  if (!pending.some((one) => one.id === invitationId)) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  }

  yield* hostedStoreOrUnavailable(cancelWorkspaceInvitation(scoped, invitationId));
  yield* recordServerEvent(
    SERVER_EVENT.WORKSPACE_MEMBER_CHANGE,
    { userId: db.userId, workspaceId: workspace.id },
    { action: SERVER_WORKSPACE_MEMBER_ACTION.INVITE_CANCEL },
  );

  return { invitations: yield* pendingOf(scoped, origin) };
});
