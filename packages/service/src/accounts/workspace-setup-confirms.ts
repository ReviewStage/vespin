import type { InboxFieldValue, InboxSetupAsk } from "@repo/features/inbox-wire";
import { integrationConnectionOf } from "@repo/features/integration-wire";
import { WORKSPACE_SETUP_KEY } from "@repo/features/workspace-setup-wire";
import { workspaceMemberRoleSchema } from "@repo/features/workspace-wire";
import { Effect, Schema } from "effect";
import { deleteCustomMcpServer } from "../custom-mcp/custom-mcp-servers.js";
import { HostedEnvironment } from "../environment.js";
import { HOSTED_REFUSAL } from "../http/http-effect.js";
import type { SetupConfirm } from "../inbox/setup-confirm.js";
import { integrationAccountSeams } from "../integrations/integration-account-seams.js";
import { disconnectAccount } from "../integrations/integrations-procedures.js";
import { mcpClientRevoke } from "../member-mcp/mcp-client-operations.js";
import { memberMcpResourceUrl } from "../member-mcp/resource.js";
import { disconnectWorkspaceSentry } from "../triggers/sentry/sentry-installations.js";
import { deleteWorkspaceVariable } from "../workspace-environment/workspace-environment.js";
import { workspaceInvitationCancel, workspaceInvite } from "./workspace-invitation-operations.js";
import { workspaceMemberRemove, workspaceMemberRoleChange } from "./workspace-member-operations.js";

const isAssignable = Schema.is(workspaceMemberRoleSchema.fields.role);

function subjectOf(ask: InboxSetupAsk) {
  return ask.subject === undefined
    ? Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST)
    : Effect.succeed(ask.subject);
}

function roleOf(ask: InboxSetupAsk) {
  const to: InboxFieldValue | undefined = ask.change?.to;

  return isAssignable(to) ? Effect.succeed(to) : Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
}

const deploymentOrigin = Effect.gen(function* () {
  const { deploymentOrigin: own } = yield* HostedEnvironment;

  return own === undefined ? yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE) : new URL(own).origin;
});

const memberRemoved: SetupConfirm = ({ db, workspaceId }, ask) =>
  Effect.map(subjectOf(ask), (removed) =>
    Effect.asVoid(workspaceMemberRemove(db, workspaceId, removed)),
  );

const roleChanged: SetupConfirm = ({ db, workspaceId }, ask) =>
  Effect.gen(function* () {
    const changed = yield* subjectOf(ask);
    const role = yield* roleOf(ask);

    return Effect.asVoid(workspaceMemberRoleChange(db, workspaceId, changed, role));
  });

const invited: SetupConfirm = ({ db, workspaceId }, ask) =>
  Effect.gen(function* () {
    const email = yield* subjectOf(ask);
    const role = yield* roleOf(ask);
    const origin = yield* deploymentOrigin;

    return Effect.asVoid(workspaceInvite(db, { workspaceId, email, role }, origin));
  });

const invitationCanceled: SetupConfirm = ({ db, workspaceId }, ask) =>
  Effect.gen(function* () {
    const invitationId = yield* subjectOf(ask);
    const origin = yield* deploymentOrigin;

    return Effect.asVoid(workspaceInvitationCancel(db, workspaceId, invitationId, origin));
  });

const integrationDisconnected: SetupConfirm = ({ db, workspaceId }, ask) =>
  Effect.gen(function* () {
    const connectionName = yield* subjectOf(ask);
    const account = integrationConnectionOf(connectionName);

    if (account === undefined) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

    return Effect.asVoid(
      disconnectAccount(
        integrationAccountSeams(),
        { organizationId: workspaceId, userId: db.userId },
        {
          provider: account.provider,
          connectionName,
        },
      ),
    );
  });

const sentryDisconnected: SetupConfirm = ({ db, workspaceId }, ask) =>
  Effect.map(subjectOf(ask), (installationId) =>
    Effect.asVoid(disconnectWorkspaceSentry(db, workspaceId, installationId)),
  );

const variableDeleted: SetupConfirm = ({ db, workspaceId }, ask) =>
  Effect.map(subjectOf(ask), (name) =>
    Effect.asVoid(deleteWorkspaceVariable(undefined, db, { workspaceId, name })),
  );

const serverDeleted: SetupConfirm = ({ db, workspaceId }, ask) =>
  Effect.map(subjectOf(ask), (name) =>
    deleteCustomMcpServer({ organizationId: workspaceId, userId: db.userId }, name),
  );

const clientRevoked: SetupConfirm = ({ db }, ask) =>
  Effect.gen(function* () {
    const clientId = yield* subjectOf(ask);
    const origin = yield* deploymentOrigin;

    return Effect.asVoid(mcpClientRevoke(db, clientId, memberMcpResourceUrl(origin)));
  });

export const WORKSPACE_SETUP_CONFIRMS: ReadonlyMap<string, SetupConfirm> = new Map([
  [WORKSPACE_SETUP_KEY.MEMBER_REMOVE, memberRemoved],
  [WORKSPACE_SETUP_KEY.MEMBER_ROLE, roleChanged],
  [WORKSPACE_SETUP_KEY.INVITE, invited],
  [WORKSPACE_SETUP_KEY.INVITATION_CANCEL, invitationCanceled],
  [WORKSPACE_SETUP_KEY.INTEGRATION_DISCONNECT, integrationDisconnected],
  [WORKSPACE_SETUP_KEY.SENTRY_DISCONNECT, sentryDisconnected],
  [WORKSPACE_SETUP_KEY.VARIABLE_DELETE, variableDeleted],
  [WORKSPACE_SETUP_KEY.MCP_SERVER_DELETE, serverDeleted],
  [WORKSPACE_SETUP_KEY.MCP_CLIENT_REVOKE, clientRevoked],
]);
