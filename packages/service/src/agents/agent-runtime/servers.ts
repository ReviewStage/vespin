import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { INTEGRATION_ROW_STATUS } from "@repo/database/integration-vocabulary";
import {
  readAgentHeaderOfConversation,
  readAgentOfConversation,
  takeAgentMentionedServers,
} from "@repo/database/models/agent-store";
import { listConnectedCustomMcpServers } from "@repo/database/models/custom-mcp-server-store";
import { readServersOverAgent } from "@repo/database/models/manager-member-store";
import { isManagerMember } from "@repo/database/models/workspace-store";
import type { ConversationTarget } from "@repo/database/models/writer";
import {
  callAccountNames,
  INTEGRATION_GRANT,
  INTEGRATION_GRANT_OF,
  INTEGRATION_LABEL_MAX,
  INTEGRATION_NAME,
  INTEGRATION_PROVIDER_LIST,
  type IntegrationProvider,
  integrationAccountNames,
  integrationConnectionOf,
} from "@repo/features/integration-wire";
import { andList } from "@repo/features/words";
import { causeKind } from "@repo/runtime/effect";
import { Effect, Option } from "effect";
import type { GitHubApp } from "../../github/github-app.js";
import { githubOffered } from "../../integrations/github-integration.js";
import {
  accountIntegrationConnect,
  type IntegrationConnect,
} from "../../integrations/integration-connect.js";
import {
  type IntegrationConnectionRow,
  readIntegrationConnections,
} from "../../integrations/integration-store.js";
import type { AdmittedConversation } from "../sessions/admitted-conversation.js";
import { CONNECTION_POLICY, type ConnectionPolicy } from "./role.js";

export interface HandedConnection {
  readonly provider: IntegrationProvider;
  readonly connectionName: string;
  readonly instanceKey: string;
  readonly accountNote?: string;
}

export interface HandedCustomServer {
  readonly connectionName: string;
  readonly url: string;
}

export type ServerStanding =
  | {
      readonly on: true;
      readonly account: string;
      readonly connections: readonly HandedConnection[];
      readonly customServers: readonly HandedCustomServer[];
      readonly unconnected: readonly IntegrationProvider[];
    }
  | { readonly on: false };

const SERVERS_OFF: ServerStanding = { on: false };

function takenMentions(
  policy: ConnectionPolicy,
  userId: string,
  conversationId: string,
): Effect.Effect<readonly string[], never, DatabaseServices> {
  if (policy !== CONNECTION_POLICY.AGENT_SWITCHES_AND_MENTIONS) return Effect.succeed([]);

  return takeAgentMentionedServers(userId, conversationId).pipe(
    Effect.catchCause((cause) =>
      Effect.as(
        Effect.logWarning(
          `the turn took no mentioned server, its mentions unread: ${causeKind(cause)}`,
        ),
        [],
      ),
    ),
  );
}

function handedRow(row: IntegrationConnectionRow): boolean {
  return (
    row.status === INTEGRATION_ROW_STATUS.CONNECTED || row.status === INTEGRATION_ROW_STATUS.EXPIRED
  );
}

function accountNote(
  row: IntegrationConnectionRow,
  others: readonly IntegrationConnectionRow[],
): string {
  const name = INTEGRATION_NAME[row.provider];

  const names = integrationAccountNames(
    [row, ...others].map((each) => ({
      connection: each.connectionName,
      label: each.label?.slice(0, INTEGRATION_LABEL_MAX),
    })),
  );

  const label = (each: IntegrationConnectionRow) =>
    JSON.stringify(names.get(each.connectionName) ?? "");

  return `This connection is the developer's ${label(row)} ${name} account. They also connected ${andList(others.map(label))}. If the developer hasn't said which account, ask before writing. Say which account you read from or wrote to.`;
}

function providerConnections(
  provider: IntegrationProvider,
  rows: readonly IntegrationConnectionRow[],
  caller: string,
): readonly HandedConnection[] {
  if (INTEGRATION_GRANT_OF[provider] === INTEGRATION_GRANT.GITHUB_SIGN_IN) {
    return [{ provider, connectionName: provider, instanceKey: caller }];
  }

  const placeOf = (row: IntegrationConnectionRow) =>
    integrationConnectionOf(row.connectionName)?.place ?? Number.POSITIVE_INFINITY;

  const held = rows
    .filter((row) => row.provider === provider && handedRow(row))
    .toSorted((a, b) => placeOf(a) - placeOf(b));

  return held.map((row) => ({
    provider,
    connectionName: row.connectionName,
    instanceKey: row.connectSubject,
    ...(held.length > 1
      ? {
          accountNote: accountNote(
            row,
            held.filter((each) => each !== row),
          ),
        }
      : undefined),
  }));
}

const NO_ROWS: readonly IntegrationConnectionRow[] = [];

export function turnAccountNames(
  target: ConversationTarget,
): Effect.Effect<Readonly<Record<string, string>>, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const agent = yield* readAgentHeaderOfConversation(target.userId, target.conversationId);

    if (Option.isNone(agent)) return NO_ROWS;

    return yield* readIntegrationConnections({
      organizationId: agent.value.organizationId,
      userId: target.userId,
    });
  }).pipe(
    Effect.map((rows) =>
      Object.fromEntries(
        callAccountNames(
          rows.filter(handedRow).map((row) => ({
            provider: row.provider,
            connection: row.connectionName,
            label: row.label,
          })),
        ),
      ),
    ),
  );
}

const connectionsOf = Effect.fnUntraced(function* (organizationId: string, userId: string) {
  const connect = yield* accountIntegrationConnect(userId);
  const github = yield* githubOffered;

  const offered = INTEGRATION_PROVIDER_LIST.filter((provider) =>
    INTEGRATION_GRANT_OF[provider] === INTEGRATION_GRANT.GITHUB_SIGN_IN
      ? github
      : connect[provider].configured,
  );

  const rows = yield* readIntegrationConnections({ organizationId, userId });
  const handed = offered.flatMap((provider) => providerConnections(provider, rows, userId));

  return { offered, handed };
});

export const everyServerNameOf = Effect.fnUntraced(function* (
  organizationId: string,
  userId: string,
) {
  const { handed } = yield* connectionsOf(organizationId, userId);
  const custom = yield* listConnectedCustomMcpServers(yield* memberDb(userId));

  return [...handed.map(({ connectionName }) => connectionName), ...custom.map(({ name }) => name)];
});

export function turnServers(
  admitted: AdmittedConversation,
  policy: ConnectionPolicy,
  turnMentions: readonly string[] = [],
): Effect.Effect<ServerStanding, never, DatabaseServices | IntegrationConnect | GitHubApp> {
  return Effect.gen(function* () {
    const { caller } = admitted;
    const { userId, conversationId } = admitted.target;
    const agent = yield* readAgentOfConversation(userId, conversationId);

    if (Option.isNone(agent)) return SERVERS_OFF;

    const { privateManagerId } = agent.value;

    const { offered, handed } = yield* connectionsOf(agent.value.organizationId, caller);

    const unconnected = offered.filter(
      (provider) => !handed.some((each) => each.provider === provider),
    );

    if (policy === CONNECTION_POLICY.ALWAYS_ON) {
      return {
        on: true,
        account: userId,
        connections: handed,
        customServers: [],
        unconnected,
      } as const;
    }

    if (privateManagerId !== null && !(yield* isManagerMember(caller, privateManagerId))) {
      return SERVERS_OFF;
    }

    const allowance = yield* readServersOverAgent(caller, agent.value);

    const allowed = (connectionName: string) =>
      Option.isNone(allowance) || allowance.value.includes(connectionName);

    const { disabledServers } = agent.value;
    const mentioned = [...turnMentions, ...(yield* takenMentions(policy, userId, conversationId))];

    const switchedOn = ({ connectionName }: { readonly connectionName: string }) =>
      !disabledServers.includes(connectionName) || mentioned.includes(connectionName);

    const custom = yield* listConnectedCustomMcpServers(yield* memberDb(caller));

    return {
      on: true,
      account: userId,
      connections: handed.filter((each) => switchedOn(each) && allowed(each.connectionName)),
      customServers: custom
        .map((row) => ({ connectionName: row.name, url: row.url }))
        .filter((each) => switchedOn(each) && allowed(each.connectionName)),
      unconnected: unconnected.filter((provider) => allowed(provider)),
    } as const;
  }).pipe(
    Effect.catchCause((cause) =>
      Effect.as(
        Effect.logWarning(
          `the turn was handed no server, its standing unread: ${causeKind(cause)}`,
        ),
        SERVERS_OFF,
      ),
    ),
  );
}
