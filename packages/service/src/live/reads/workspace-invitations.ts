import { queryBuilder } from "@repo/database/core/query";
import { managingRole, workspaceOf } from "@repo/database/models/workspace-store";
import { invitation, member } from "@repo/database/schemas/auth";
import { TOPIC } from "@repo/database/sync/notification";
import { invitationSync } from "@repo/database/sync/tables";
import { pendingInvitationsOf, WORKSPACE_INVITATIONS_READ } from "@repo/features/workspace-live";
import { managesAs } from "@repo/features/workspace-role";
import { and, eq, exists } from "drizzle-orm";
import { Effect, Option } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import { liveRowsStatement } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";
import { type ServeArgs, serveRows } from "../serve.js";

const INVITATION_PENDING = "pending";

export function managedBy(readerId: string, workspaceId: string) {
  return exists(
    queryBuilder
      .select({ one: member.id })
      .from(member)
      .where(
        and(eq(member.userId, readerId), eq(member.organizationId, workspaceId), managingRole()),
      ),
  );
}

export const workspaceInvitationsServed = serveRows(
  WORKSPACE_INVITATIONS_READ,
  (db, { userId, input: { workspaceId } }: ServeArgs<{ readonly workspaceId: string }>) =>
    (ordered) => ({
      invitations: liveRowsStatement(
        WORKSPACE_INVITATIONS_READ.parts.invitations,
        {
          ordered,
          columns: { id: invitation.id, email: invitation.email, role: invitation.role },
          instants: { expiresAt: invitation.expiresAt },
        },
        (selection) =>
          db.selectInvitations(
            selection,
            and(
              eq(invitation.organizationId, workspaceId),
              eq(invitation.status, INVITATION_PENDING),
              managedBy(userId, workspaceId),
            ),
          ),
      ),
    }),
  {
    scope: { of: LIVE_SCOPE.WORKSPACE, id: "workspaceId" },
    reads: [invitationSync],
    topics: ({ workspaceId }) => [[TOPIC.WORKSPACE, workspaceId]],
    admit: ({ userId, workspaceId }) =>
      Effect.gen(function* () {
        const workspace = yield* hostedStoreOrUnavailable(workspaceOf(userId, workspaceId));

        if (!Option.exists(workspace, ({ role }) => managesAs(role))) {
          return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
        }
      }),
    beside: ({ request }) => Effect.succeed({ origin: new URL(request.url).origin }),
    input: ({ workspaceId }) => ({ workspaceId }),
    answer: (rows, now, { origin }) => pendingInvitationsOf(rows, origin, now),
  },
);

export const workspaceInvitationsRead = workspaceInvitationsServed.live;
