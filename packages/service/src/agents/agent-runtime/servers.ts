import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { INTEGRATION_ROW_STATUS } from "@repo/database/integration-vocabulary";
import {
  type Agent,
  readAgentOfConversation,
  takeAgentMentionedServers,
} from "@repo/database/models/agent-store";
import {
  type CustomMcpOwner,
  listConnectedCustomMcpServers,
} from "@repo/database/models/custom-mcp-server-store";
import {
  type ManagerServers,
  readManagerServers,
} from "@repo/database/models/manager-member-store";
import {
  callAccountNames,
  INTEGRATION_GRANT,
  INTEGRATION_GRANT_OF,
  INTEGRATION_IS_PERSONAL,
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
import { onPrivateSide } from "../answer-reach.js";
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
  readonly owner: CustomMcpOwner;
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

export function turnAccountNames(
  userId: string,
): Effect.Effect<Readonly<Record<string, string>>, StoreFailure, DatabaseServices> {
  return Effect.map(readIntegrationConnections(userId), (rows) =>
    Object.fromEntries(
      callAccountNames(
        rows.filter(handedRow).map((row) => ({
          provider: row.provider,
          connection: row.connectionName,
          label: row.label,
        })),
      ),
    ),
  );
}

const allowanceOf = (agent: Agent) =>
  onPrivateSide(agent) && agent.privateManagerId !== null
    ? readManagerServers(agent.privateManagerId)
    : Effect.succeedNone;

function allows(
  { allowedServers, shared }: ManagerServers,
  connectionName: string,
  provider?: IntegrationProvider,
): boolean {
  const personal = provider === undefined || INTEGRATION_IS_PERSONAL[provider];

  return allowedServers.includes(connectionName) && !(shared && personal);
}

export function turnServers(
  admitted: AdmittedConversation,
  policy: ConnectionPolicy,
  turnMentions: readonly string[] = [],
): Effect.Effect<ServerStanding, never, DatabaseServices | IntegrationConnect | GitHubApp> {
  return Effect.gen(function* () {
    const { caller } = admitted;
    const { userId, conversationId } = admitted.target;
    const connect = yield* accountIntegrationConnect(caller);
    const github = yield* githubOffered;

    const offered = INTEGRATION_PROVIDER_LIST.filter((provider) =>
      INTEGRATION_GRANT_OF[provider] === INTEGRATION_GRANT.GITHUB_SIGN_IN
        ? github
        : connect[provider].configured,
    );

    const rows = yield* readIntegrationConnections(caller);
    const handed = offered.flatMap((provider) => providerConnections(provider, rows, caller));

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

    const agent = yield* readAgentOfConversation(userId, conversationId);

    if (Option.isNone(agent)) return SERVERS_OFF;

    const allowance = yield* allowanceOf(agent.value);

    if (onPrivateSide(agent.value) && Option.isNone(allowance)) return SERVERS_OFF;

    const allowed = (connectionName: string, provider?: IntegrationProvider) =>
      Option.isNone(allowance) || allows(allowance.value, connectionName, provider);

    const { disabledServers } = agent.value;
    const mentioned = [...turnMentions, ...(yield* takenMentions(policy, userId, conversationId))];

    const switchedOn = ({ connectionName }: { readonly connectionName: string }) =>
      !disabledServers.includes(connectionName) || mentioned.includes(connectionName);

    const owner = { organizationId: agent.value.organizationId, userId: caller };
    const custom = yield* listConnectedCustomMcpServers(owner);

    return {
      on: true,
      account: userId,
      connections: handed.filter(
        (each) => switchedOn(each) && allowed(each.connectionName, each.provider),
      ),
      customServers: custom
        .map((row) => ({ connectionName: row.name, url: row.url, owner }))
        .filter((each) => switchedOn(each) && allowed(each.connectionName)),
      unconnected: unconnected.filter((provider) => allowed(provider, provider)),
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
