import { queryBuilder } from "@repo/database/core/query";
import { managingRole, workspaceOf } from "@repo/database/models/workspace-store";
import { invitation, member } from "@repo/database/schemas/auth";
import { TOPIC } from "@repo/database/sync/notification";
import { invitationSync } from "@repo/database/sync/tables";
import { WORKSPACE_INVITATIONS_READ } from "@repo/features/workspace-live";
import { managesAs } from "@repo/features/workspace-role";
import { and, eq, exists } from "drizzle-orm";
import { Effect, Option } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import { bindLiveRead, liveRowsStatement } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";

const INVITATION_PENDING = "pending";

function managedBy(readerId: string, workspaceId: string) {
  return exists(
    queryBuilder
      .select({ one: member.id })
      .from(member)
      .where(
        and(eq(member.userId, readerId), eq(member.organizationId, workspaceId), managingRole()),
      ),
  );
}

export const workspaceInvitationsRead = bindLiveRead(WORKSPACE_INVITATIONS_READ, {
  scope: { of: LIVE_SCOPE.WORKSPACE, id: "workspaceId" },
  reads: [invitationSync],
  topics: ({ workspaceId }) => [[TOPIC.WORKSPACE, workspaceId]],
  statements: ({ userId, workspaceId }) => ({
    invitations: liveRowsStatement(
      WORKSPACE_INVITATIONS_READ.parts.invitations,
      {
        ordered: false,
        columns: { id: invitation.id, email: invitation.email, role: invitation.role },
        instants: { expiresAt: invitation.expiresAt },
      },
      (selection) =>
        queryBuilder
          .select(selection)
          .from(invitation)
          .where(
            and(
              eq(invitation.organizationId, workspaceId),
              eq(invitation.status, INVITATION_PENDING),
              managedBy(userId, workspaceId),
            ),
          ),
    ),
  }),
  admit: ({ userId, workspaceId }) =>
    Effect.gen(function* () {
      const workspace = yield* hostedStoreOrUnavailable(workspaceOf(userId, workspaceId));

      if (!Option.exists(workspace, ({ role }) => managesAs(role))) {
        return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
      }
    }),
  beside: ({ request }) => Effect.succeed({ origin: new URL(request.url).origin }),
});
