import { memberDb } from "@repo/database/core/scoped-db";
import { MEMBER_MCP_TOOL } from "@repo/features/member-mcp-tool";
import { Effect } from "effect";
import { agentToolRejected } from "../agents/agent-tools.js";
import { ACTION_RESULT_STATUS, HOSTED_API_ERROR } from "../core.js";
import type { HostedRefusal } from "../http/http-effect.js";
import { integrationAccountSeams } from "../integrations/integration-account-seams.js";
import type { IntegrationOwner } from "../integrations/integration-store.js";
import {
  beginConnect,
  disconnectAccount,
  INTEGRATION_READS,
  renameAccount,
  requestedAccount,
  statusesAnswer,
  toolsAnswer,
} from "../integrations/integrations-procedures.js";
import {
  disconnectWorkspaceSentry,
  readWorkspaceSentry,
} from "../triggers/sentry/sentry-installations.js";
import { AdmittedMember } from "./admission.js";
import { mcpClientRevoke, mcpClientsRead } from "./mcp-client-operations.js";
import { memberMcpResourceUrl } from "./resource.js";

const MEMBER_INTEGRATION_REFUSAL = {
  NO_ACCOUNT: `Not done: the member holds no such account; ${MEMBER_MCP_TOOL.LIST_INTEGRATIONS} names theirs, each by its connection.`,
  NO_ACCOUNT_TO_CONNECT: `Not done: the member holds no such account at that provider. Pass account {connection} with a connection name ${MEMBER_MCP_TOOL.LIST_INTEGRATIONS} answered for it, or the provider's own name, such as notion, for its first account; or account {add: true} for another account.`,
  UNAVAILABLE_TO_CONNECT:
    "Not done: that integration is not offered to the member on this deployment, it is " +
    "GitHub, whose sign-in is the member's own, account {add: true} named a provider that " +
    "takes one account alone or already holds as many as it takes (pass account {connection} " +
    "to sign one in again), or it could not be reached just now.",
  UNAVAILABLE:
    "Not done: that integration is not offered to the member on this deployment, it holds as " +
    "many accounts as it takes, it is GitHub, whose sign-in is the member's own, or it could " +
    "not be reached just now.",
  TOOLS_UNAVAILABLE: `Not done: that integration is not offered to the member on this deployment, the account is not connected (${MEMBER_MCP_TOOL.CONNECT_INTEGRATION} signs it in again), or it could not be reached just now.`,
  NO_WORKSPACE: "Not done: the member belongs to no such workspace.",
  NOT_PERMITTED: "Not done: only an owner or an admin of the workspace may disconnect its Sentry.",
  NO_INSTALLATION: `Not done: the workspace holds no such Sentry installation; ${MEMBER_MCP_TOOL.LIST_SENTRY_INSTALLATIONS} names its installations.`,
  UNANSWERED: "Not done: it could not be read or written just now; try again in a moment.",
} as const;

function refusalWords(refusal: HostedRefusal, notFound: string): string {
  switch (refusal.error) {
    case HOSTED_API_ERROR.NOT_FOUND:
      return notFound;
    case HOSTED_API_ERROR.NOT_PERMITTED:
      return MEMBER_INTEGRATION_REFUSAL.NOT_PERMITTED;
    default:
      return MEMBER_INTEGRATION_REFUSAL.UNANSWERED;
  }
}

const accepted = <A extends object, R>(
  work: Effect.Effect<A, HostedRefusal, R>,
  notFound: string,
  unavailable: string = MEMBER_INTEGRATION_REFUSAL.UNANSWERED,
) =>
  work.pipe(
    Effect.map((answer) => ({ status: ACTION_RESULT_STATUS.ACCEPTED, ...answer })),
    Effect.catch((refusal) =>
      Effect.succeed(
        agentToolRejected(
          refusal.error === HOSTED_API_ERROR.UNAVAILABLE
            ? unavailable
            : refusalWords(refusal, notFound),
        ),
      ),
    ),
  );

const namedAccount = (provider: string, connection: string) =>
  requestedAccount({ params: { provider }, query: { connection } });

export const listIntegrationsAsMember = (owner: IntegrationOwner) =>
  Effect.gen(function* () {
    return yield* accepted(
      statusesAnswer(integrationAccountSeams(), INTEGRATION_READS.unnamed, owner, true),
      MEMBER_INTEGRATION_REFUSAL.NO_ACCOUNT,
    );
  });

export interface IntegrationConnectAsked {
  readonly provider: string;
  readonly account: { readonly connection: string } | { readonly add: true };
}

export const connectIntegrationAsMember = (
  owner: IntegrationOwner,
  { provider, account }: IntegrationConnectAsked,
) =>
  Effect.gen(function* () {
    const member = yield* AdmittedMember;
    const adding = "add" in account;

    const work = Effect.flatMap(
      namedAccount(provider, adding ? provider : account.connection),
      (asked) => beginConnect(integrationAccountSeams(), owner, asked, adding, member.baseURL),
    );

    return yield* accepted(
      Effect.map(work, ({ url, connection: signedIn }) => ({ url, connection: signedIn })),
      MEMBER_INTEGRATION_REFUSAL.NO_ACCOUNT_TO_CONNECT,
      MEMBER_INTEGRATION_REFUSAL.UNAVAILABLE_TO_CONNECT,
    );
  });

export const listIntegrationToolsAsMember = (
  owner: IntegrationOwner,
  provider: string,
  connection: string,
) =>
  Effect.gen(function* () {
    const work = Effect.flatMap(namedAccount(provider, connection), (asked) =>
      toolsAnswer(integrationAccountSeams(), INTEGRATION_READS.tools, owner, asked),
    );

    return yield* accepted(
      Effect.map(work, (answer) => ({ connection, ...answer })),
      MEMBER_INTEGRATION_REFUSAL.NO_ACCOUNT,
      MEMBER_INTEGRATION_REFUSAL.TOOLS_UNAVAILABLE,
    );
  });

export const renameIntegrationAsMember = (
  owner: IntegrationOwner,
  provider: string,
  connection: string,
  label: string,
) =>
  Effect.gen(function* () {
    const work = Effect.flatMap(namedAccount(provider, connection), (asked) =>
      renameAccount(integrationAccountSeams(), owner, asked, label),
    );

    return yield* accepted(
      Effect.map(work, ({ account }) => ({ account })),
      MEMBER_INTEGRATION_REFUSAL.NO_ACCOUNT,
    );
  });

export const disconnectIntegrationAsMember = (
  owner: IntegrationOwner,
  provider: string,
  connection: string,
) =>
  Effect.gen(function* () {
    const work = Effect.flatMap(namedAccount(provider, connection), (asked) =>
      disconnectAccount(integrationAccountSeams(), owner, asked),
    );

    return yield* accepted(
      Effect.map(work, (answer) => ({ connection, standing: answer.status })),
      MEMBER_INTEGRATION_REFUSAL.NO_ACCOUNT,
      MEMBER_INTEGRATION_REFUSAL.UNAVAILABLE,
    );
  });

export const listMcpClientsAsMember = () =>
  Effect.gen(function* () {
    const member = yield* AdmittedMember;

    return yield* accepted(
      mcpClientsRead(yield* memberDb(member.userId), memberMcpResourceUrl(member.baseURL)),
      MEMBER_INTEGRATION_REFUSAL.UNANSWERED,
    );
  });

export const revokeMcpClientAsMember = (clientId: string) =>
  Effect.gen(function* () {
    const member = yield* AdmittedMember;

    return yield* accepted(
      mcpClientRevoke(
        yield* memberDb(member.userId),
        clientId,
        memberMcpResourceUrl(member.baseURL),
      ),
      MEMBER_INTEGRATION_REFUSAL.UNANSWERED,
    );
  });

export const readSentryAsMember = (userId: string, workspaceId: string) =>
  accepted(
    Effect.flatMap(memberDb(userId), (db) => readWorkspaceSentry(db, workspaceId)),
    MEMBER_INTEGRATION_REFUSAL.NO_WORKSPACE,
  );

export const disconnectSentryAsMember = (
  userId: string,
  workspaceId: string,
  installationId: string,
) =>
  accepted(
    Effect.map(
      Effect.flatMap(memberDb(userId), (db) =>
        disconnectWorkspaceSentry(db, workspaceId, installationId),
      ),
      ({ configured, installations }) => ({ configured, installations }),
    ),
    MEMBER_INTEGRATION_REFUSAL.NO_INSTALLATION,
  );
