import { WORKSPACE_INVITATIONS_QUERY } from "@repo/features/workspace-invitation-wire";
import { Clock } from "effect";
import {
  hostedStoreOrUnavailable,
  type SessionUserIdResolver,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hosted, sessionMiddleware } from "../orpc/base.js";
import { invitationOffer } from "./invitation-offers.js";
import {
  workspaceInvitationCancel,
  workspaceInvitationsRead,
  workspaceInvite,
} from "./workspace-invitation-operations.js";

export interface WorkspaceInvitationsProcedureSeams {
  resolveUserId: UserIdResolver;
  resolveSessionUserId: SessionUserIdResolver;
}

function originOf(request: Request): string {
  return new URL(request.url).origin;
}

export function workspaceInvitationsProcedures(seams: WorkspaceInvitationsProcedureSeams) {
  const account = hosted.workspaceInvitations.use(accountMiddleware(seams.resolveUserId));
  const session = hosted.workspaceInvitations.use(sessionMiddleware(seams.resolveSessionUserId));

  return {
    list: account.list.effect(function* ({ input, context }) {
      return yield* workspaceInvitationsRead(
        context.userId,
        input[WORKSPACE_INVITATIONS_QUERY.WORKSPACE_ID],
        originOf(context.request),
      );
    }),
    invite: account.invite.effect(function* ({ input, context }) {
      return yield* workspaceInvite(context.userId, input, originOf(context.request));
    }),
    cancel: account.cancel.effect(function* ({ input, context }) {
      return yield* workspaceInvitationCancel(
        context.userId,
        input.workspaceId,
        input.invitationId,
        originOf(context.request),
      );
    }),
    offer: session.offer.effect(function* ({ input, context }) {
      const now = yield* Clock.currentTimeMillis;

      return yield* hostedStoreOrUnavailable(
        invitationOffer(context.userId, input.id, now, originOf(context.request)),
      );
    }),
  };
}
