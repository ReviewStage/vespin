import {
  cancelWorkspaceInvitation,
  createWorkspaceInvitation,
  INVITATION_STATUS,
  type InvitationRow,
  isWorkspaceMemberAddress,
  listWorkspaceInvitations,
  pendingWorkspaceInvitations,
} from "@repo/database/models/invitation-store";
import { workspaceGitHubAccountId } from "@repo/database/models/workspace-store";
import { githubAccountAvatarUrl } from "@repo/features/account-picture";
import {
  INVITATION_ROLE,
  invitationAcceptUrl,
  type WorkspaceInvitation,
} from "@repo/features/workspace-invitation-wire";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { Clock, Effect, Option, Schema } from "effect";
import {
  recordServerEvent,
  SERVER_EVENT,
  SERVER_WORKSPACE_MEMBER_ACTION,
} from "../events/server-events.js";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../http/http-effect.js";
import { logStoreFailure } from "../http/store-failure.js";
import { readAccountPerson, readAccountPicture } from "./account-person.js";
import { InvitationMail } from "./invitation-mail.js";
import { managedWorkspace } from "./workspace-access.js";

const INVITATION_EXPIRES_IN_MS = 48 * 60 * 60 * 1_000;

const PENDING_INVITATION_LIMIT = 100;

const isPluginInvitableEmail = Schema.is(
  Schema.String.check(
    Schema.isPattern(
      /^(?!\.)(?!.*\.\.)([A-Za-z0-9_'+.-]*)[A-Za-z0-9_+-]@([A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/,
    ),
  ),
);

const INVITER_UNKNOWN = "A teammate";

function invitationRoleOf(role: string | null): WorkspaceInvitation["role"] | undefined {
  return Object.values(INVITATION_ROLE).find((one) => one === role);
}

function pendingInvitations(
  invitations: readonly InvitationRow[],
  origin: string,
  now: number,
): readonly WorkspaceInvitation[] {
  return invitations
    .filter((one) => one.status === INVITATION_STATUS.PENDING && one.expiresAt.getTime() > now)
    .toSorted((first, second) => first.expiresAt.getTime() - second.expiresAt.getTime())
    .flatMap((one) => {
      const role = invitationRoleOf(one.role);

      if (role === undefined) return [];

      return [
        {
          id: one.id,
          email: one.email,
          role,
          expiresAt: one.expiresAt.toISOString(),
          acceptUrl: invitationAcceptUrl(origin, one.id, one.email),
        },
      ];
    });
}

const pendingOf = Effect.fn("web/workspacePendingInvitations")(function* (
  organizationId: string,
  origin: string,
) {
  const listed = yield* hostedStoreOrUnavailable(listWorkspaceInvitations(organizationId));

  return pendingInvitations(listed, origin, yield* Clock.currentTimeMillis);
});

const emailInvitation = Effect.fn("web/emailWorkspaceInvitation")(function* (
  invitation: WorkspaceInvitation,
  workspace: Workspace,
  inviterId: string,
) {
  const mail = yield* Effect.serviceOption(InvitationMail);

  if (Option.isNone(mail)) return;

  const inviter = yield* readAccountPerson(inviterId).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => undefined),
  );

  const accountId = yield* workspaceGitHubAccountId(inviterId, workspace.id).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => Option.none<number>()),
  );

  const workspacePictureUrl = Option.match(accountId, {
    onNone: () => workspace.pictureUrl,
    onSome: githubAccountAvatarUrl,
  });

  const inviterPictureUrl = yield* readAccountPicture(inviterId).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => undefined),
  );

  yield* mail.value.send({
    email: invitation.email,
    acceptUrl: invitation.acceptUrl,
    workspaceName: workspace.name,
    inviterLabel: inviter?.name.trim() || inviter?.email || INVITER_UNKNOWN,
    role: invitation.role,
    expiresAt: invitation.expiresAt,
    ...(workspacePictureUrl !== undefined && { workspacePictureUrl }),
    ...(inviterPictureUrl !== undefined && { inviterPictureUrl }),
  });
});

export const workspaceInvitationsRead = Effect.fn("web/workspaceInvitationsRead")(function* (
  userId: string,
  workspaceId: string,
  origin: string,
) {
  const workspace = yield* managedWorkspace(userId, workspaceId);

  return { invitations: yield* pendingOf(workspace.id, origin) };
});

export const workspaceInvite = Effect.fn("web/workspaceInvite")(function* (
  userId: string,
  input: {
    readonly workspaceId: string;
    readonly email: string;
    readonly role: WorkspaceInvitation["role"];
  },
  origin: string,
) {
  const workspace = yield* managedWorkspace(userId, input.workspaceId);

  if (input.role === INVITATION_ROLE.ADMIN && workspace.role !== WORKSPACE_ROLE.OWNER) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  }

  const email = input.email.toLowerCase();

  if (!isPluginInvitableEmail(email)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  const now = yield* Clock.currentTimeMillis;

  if (yield* hostedStoreOrUnavailable(isWorkspaceMemberAddress(workspace.id, email))) {
    return yield* Effect.fail(HOSTED_REFUSAL.ALREADY_INVITED);
  }

  const pending = yield* hostedStoreOrUnavailable(
    pendingWorkspaceInvitations(workspace.id, new Date(now)),
  );

  if (pending.some((one) => one.email === email)) {
    return yield* Effect.fail(HOSTED_REFUSAL.ALREADY_INVITED);
  }

  if (pending.length >= PENDING_INVITATION_LIMIT) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  }

  const made = yield* hostedStoreOrUnavailable(
    createWorkspaceInvitation({
      organizationId: workspace.id,
      email,
      role: input.role,
      inviterId: userId,
      createdAt: new Date(now),
      expiresAt: new Date(now + INVITATION_EXPIRES_IN_MS),
    }),
  );

  yield* recordServerEvent(
    SERVER_EVENT.WORKSPACE_INVITE_SEND,
    { userId, workspaceId: workspace.id },
    { role: input.role },
  );
  const [invitation] = pendingInvitations([made], origin, now);

  if (invitation === undefined) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
  yield* emailInvitation(invitation, workspace, userId);

  return { invitation };
});

export const workspaceInvitationCancel = Effect.fn("web/workspaceInvitationCancel")(function* (
  userId: string,
  workspaceId: string,
  invitationId: string,
  origin: string,
) {
  const workspace = yield* managedWorkspace(userId, workspaceId);
  const pending = yield* pendingOf(workspace.id, origin);

  if (!pending.some((one) => one.id === invitationId)) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  }

  yield* hostedStoreOrUnavailable(cancelWorkspaceInvitation(workspace.id, invitationId));
  yield* recordServerEvent(
    SERVER_EVENT.WORKSPACE_MEMBER_CHANGE,
    { userId, workspaceId: workspace.id },
    { action: SERVER_WORKSPACE_MEMBER_ACTION.INVITE_CANCEL },
  );

  return { invitations: yield* pendingOf(workspace.id, origin) };
});
