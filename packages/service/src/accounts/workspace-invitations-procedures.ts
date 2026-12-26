import { hostedOperations } from "@repo/features/contract";
import { WORKSPACE_INVITATIONS_QUERY } from "@repo/features/workspace-invitation-wire";
import { Clock, Effect } from "effect";
import { recordServerEvent, SERVER_EVENT } from "../events/server-events.js";
import {
  hostedStoreOrUnavailable,
  type SessionUserIdResolver,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hosted, sessionMiddleware } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
import { invitationOffer } from "./invitation-offers.js";
import {
  workspaceInvitationCancel,
  workspaceInvitationsRead,
  workspaceInvite,
  workspaceInviteBatch,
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

  const handlers = {
    list: handle(hostedOperations["workspaceInvitations.list"], function* ({ input, db, request }) {
      return yield* workspaceInvitationsRead(
        db,
        input[WORKSPACE_INVITATIONS_QUERY.WORKSPACE_ID],
        originOf(request),
      );
    }),
    invite: handle(
      hostedOperations["workspaceInvitations.invite"],
      function* ({ input, db, request }) {
        return yield* workspaceInvite(db, input, originOf(request));
      },
    ),
    inviteBatch: handle(
      hostedOperations["workspaceInvitations.inviteBatch"],
      function* ({ input, db, request }) {
        return yield* workspaceInviteBatch(db, input, originOf(request));
      },
    ),
    cancel: handle(
      hostedOperations["workspaceInvitations.cancel"],
      function* ({ input, db, request }) {
        return yield* workspaceInvitationCancel(
          db,
          input.workspaceId,
          input.invitationId,
          originOf(request),
        );
      },
    ),
    offer: handle(
      hostedOperations["workspaceInvitations.offer"],
      function* ({ input, userId, request }) {
        const now = yield* Clock.currentTimeMillis;

        const answered = yield* hostedStoreOrUnavailable(
          invitationOffer(userId, input.id, now, originOf(request)),
        );

        if ("refused" in answered) {
          const refusal = answered.refused;
          yield* Effect.logWarning("an invitation offer was refused", { refusal });
          yield* recordServerEvent(SERVER_EVENT.WORKSPACE_INVITE_REFUSE, { userId }, { refusal });
        }

        return answered;
      },
    ),
  };

  return { ...account.router(handlers), offer: session.router(handlers).offer };
}
