import type {
  HostedCustomMcpClient,
  HostedIntegrationsClient,
  HostedMcpClientsClient,
} from "@repo/features";
import { CUSTOM_MCP_CALL_FAILURE, type CustomMcpListParams } from "@repo/features/custom-mcp-view";
import {
  type CustomMcpServersAnswer,
  customMcpServersAnswerSchema,
} from "@repo/features/custom-mcp-wire";
import {
  INTEGRATION_STATUSES_READ,
  type IntegrationLiveRow,
} from "@repo/features/integration-live";
import {
  INTEGRATION_CALL_FAILURE,
  type IntegrationConnectView,
  type IntegrationProviderParams,
  type IntegrationRenameParams,
} from "@repo/features/integration-view";
import {
  INTEGRATION_STATUS,
  type IntegrationToolsAnswer,
  integrationConnectionOf,
  integrationToolsAnswerSchema,
} from "@repo/features/integration-wire";
import { type LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import { MCP_CLIENTS_CALL_FAILURE, type McpClientsView } from "@repo/features/mcp-client-view";
import { type McpClientsAnswer, mcpClientsAnswerSchema } from "@repo/features/mcp-client-wire";
import { declaredWrite, type EntityPool } from "@repo/sync";
import { Data, Effect, Option, type Scope } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import { gateOf } from "./account-gate.js";
import { EVERY_WORKSPACE, NO_KEYS_HELD } from "./app-state.js";
import type { AccountComposer } from "./compose-account.js";
import type { Composer } from "./composer.js";
import { type INTEGRATION_ACTS, INTEGRATION_FOLLOWS } from "./contract/index.js";
import { besidePool } from "./fetch-beside.js";
import {
  type AccountHeld,
  accountHeld,
  type HeldFetch,
  heldFetch,
  unfetched,
} from "./held-fetch.js";
import { type HeldKeeping, type HeldKeptStore, keptAsIs } from "./held-kept.js";
import { type HostActTable, liveTold } from "./host-acts.js";
import type { HostKernel } from "./host-kernel.js";
import {
  type HeldIntegrations,
  heldIntegrations,
  type IntegrationRename,
  integrationRename,
} from "./integrations-follow.js";
import type { RunMode } from "./run-mode.js";
import { heldToAccount, MCP_CLIENTS_KIND, mcpClientRevoked } from "./settings-writes.js";
import type { WindowFocus } from "./window-focus.js";

type IntegrationsClient = Pick<
  HostedIntegrationsClient,
  "liveRead" | "settle" | "github" | "connect" | "cancel" | "disconnect" | "tools" | "rename"
>;

type McpClientsClient = Pick<HostedMcpClientsClient, "list" | "revoke">;

type CustomMcpClient = Pick<HostedCustomMcpClient, "list" | "add" | "update" | "remove" | "signIn">;

export interface IntegrationsDependencies {
  kernel: Pick<HostKernel, "emit"> & { runMode: Pick<RunMode, "sendsNetwork"> };
  account: Pick<AccountComposer, "capabilitiesActive">;
  accountId: () => string | undefined;
  client: IntegrationsClient;
  mcpClients: McpClientsClient;
  customMcp: CustomMcpClient;
  openExternal: (url: string) => Effect.Effect<boolean>;
  focus: WindowFocus;
  pool: EntityPool;
  held?: HeldKeptStore | undefined;
}

export interface IntegrationsComposer extends Composer {
  readonly acts: HostActTable<typeof INTEGRATION_ACTS> & HostActTable<typeof INTEGRATION_FOLLOWS>;
  readonly open: Effect.Effect<void>;
  readonly reset: Effect.Effect<void>;
  readonly githubMoved: Effect.Effect<void>;
}

const UNANSWERED = { failure: INTEGRATION_CALL_FAILURE.UNANSWERED } as const;

const CUSTOM_MCP_NOT_OPENED = { failure: CUSTOM_MCP_CALL_FAILURE.NOT_OPENED } as const;

function keptMcpClients(store: HeldKeptStore | undefined): HeldKeeping<string, McpClientsAnswer> {
  return keptAsIs(store, {
    read: "mcpClients",
    version: 1,
    entries: 1,
    keyOf: (userId: string) => userId,
    schema: mcpClientsAnswerSchema,
  });
}

const KEPT_TOOL_SERVERS = 32;

class ToolsKey extends Data.Class<{
  readonly workspaceId: string;
  readonly server: string;
}> {}

function keptIntegrationTools(
  store: HeldKeptStore | undefined,
): HeldKeeping<ToolsKey, IntegrationToolsAnswer> {
  return keptAsIs(store, {
    read: "integrationTools",
    version: 2,
    entries: KEPT_TOOL_SERVERS,
    keyOf: (key: ToolsKey) => JSON.stringify([key.workspaceId, key.server]),
    schema: integrationToolsAnswerSchema,
  });
}

type Asked = <Answer>(
  call: Effect.Effect<Answer, never, HttpClient.HttpClient>,
) => Effect.Effect<Answer | typeof UNANSWERED>;

const KEPT_SERVER_LISTS = 4;

function serversKeyOf({ workspaceId }: CustomMcpListParams): string {
  return workspaceId ?? EVERY_WORKSPACE;
}

interface HeldMcpClients {
  readonly read: HeldFetch<string, McpClientsAnswer>;
  readonly hold: AccountHeld;
}

interface Held {
  readonly integrations: HeldIntegrations;
  readonly tools: HeldFetch<ToolsKey, IntegrationToolsAnswer>;
  readonly clients: HeldMcpClients;
  readonly servers: HeldFetch<string, CustomMcpServersAnswer>;
}

function serverOf(
  server: string,
): Pick<IntegrationProviderParams, "provider" | "connection"> | undefined {
  const provider = integrationConnectionOf(server)?.provider;

  if (provider === undefined) return undefined;

  return server === provider ? { provider } : { provider, connection: server };
}

function serverName({ provider, connection }: IntegrationProviderParams): string {
  return connection ?? provider;
}

function toolsKeyOf(params: IntegrationProviderParams): ToolsKey | undefined {
  return params.workspaceId === undefined
    ? undefined
    : new ToolsKey({ workspaceId: params.workspaceId, server: serverName(params) });
}

export function composeIntegrations(
  dependencies: IntegrationsDependencies,
): Effect.Effect<IntegrationsComposer, never, Scope.Scope | HttpClient.HttpClient> {
  return Effect.gen(function* () {
    const http = yield* HttpClient.HttpClient;
    const { kernel, client, mcpClients, customMcp, accountId, focus } = dependencies;
    const gate = gateOf(dependencies);

    const asked: Asked = (call) =>
      gate()
        ? Effect.provideService(call, HttpClient.HttpClient, http)
        : Effect.succeed(UNANSWERED);

    const integrations = yield* heldIntegrations({
      seal: (workspaceId, poll, after) =>
        Effect.gen(function* () {
          const userId = accountId();

          if (userId === undefined) return LIVE_SIGNED_OUT;

          return yield* asked(
            client.liveRead(
              INTEGRATION_STATUSES_READ,
              { userId, workspaceId },
              poll ? { after } : undefined,
            ),
          );
        }),
      github: Effect.suspend(() => asked(client.github())),
      settle: (workspaceId) =>
        Effect.suspend(() => Effect.asVoid(asked(client.settle(workspaceId)))),
      gate,
      focus,
      pool: dependencies.pool,
      tell: liveTold(kernel.emit, INTEGRATION_FOLLOWS.INTEGRATIONS_FOLLOW),
      held: dependencies.held,
    });

    const tools = yield* heldFetch<typeof LIVE_READ.INTEGRATION_TOOLS, ToolsKey>({
      kept: keptIntegrationTools(dependencies.held),
      empty: NO_KEYS_HELD,
      path: ({ workspaceId, server }) => [workspaceId, server],
      gate,
      focus,
      fetch: ({ workspaceId, server }) => {
        const target = serverOf(server);

        if (target === undefined) return Effect.succeed(Option.none());

        const read = client.tools(target.provider, {
          connection: target.connection,
          workspaceId,
        });

        return Effect.map(asked(read), (answer) =>
          "failure" in answer ? Option.none() : Option.some(answer),
        );
      },
      tell: liveTold(kernel.emit, INTEGRATION_FOLLOWS.INTEGRATIONS_TOOLS_FOLLOW),
    });

    const clients = yield* heldFetch<typeof LIVE_READ.MCP_CLIENTS, string>({
      empty: NO_KEYS_HELD,
      path: (userId) => [userId],
      gate,
      focus,
      fetch: (userId) =>
        userId !== accountId()
          ? Effect.succeed(Option.none())
          : Effect.flatMap(asked(mcpClients.list()), (answer) =>
              "failure" in answer
                ? unfetched("cause" in answer ? answer.cause : undefined)
                : Effect.succeed(Option.some(answer)),
            ),
      tell: yield* besidePool(
        dependencies.pool,
        MCP_CLIENTS_KIND,
        liveTold(kernel.emit, INTEGRATION_FOLLOWS.MCP_CLIENTS_FOLLOW),
      ),
      kept: keptMcpClients(dependencies.held),
    });

    const servers = yield* heldFetch<typeof LIVE_READ.CUSTOM_MCP_SERVERS, string>({
      kept: keptAsIs(dependencies.held, {
        read: "customMcpServers",
        version: 1,
        entries: KEPT_SERVER_LISTS,
        keyOf: (listed: string) => JSON.stringify([accountId() ?? "", listed]),
        schema: customMcpServersAnswerSchema,
      }),
      empty: NO_KEYS_HELD,
      path: (listed) => [listed],
      gate,
      focus,
      fetch: (listed) =>
        Effect.flatMap(
          asked(customMcp.list(listed === EVERY_WORKSPACE ? {} : { workspaceId: listed })),
          (answer) =>
            "failure" in answer
              ? unfetched("cause" in answer ? answer.cause : undefined)
              : Effect.succeed(Option.some(answer)),
        ),
      tell: liveTold(kernel.emit, INTEGRATION_FOLLOWS.CUSTOM_MCP_SERVERS_FOLLOW),
    });

    return composed(dependencies, asked, {
      integrations,
      tools,
      servers,
      clients: { read: clients, hold: yield* accountHeld(clients, accountId) },
    });
  });
}

function composed(
  dependencies: IntegrationsDependencies,
  asked: Asked,
  { integrations, tools, clients, servers }: Held,
): IntegrationsComposer {
  const { client, mcpClients, customMcp, accountId, openExternal, pool } = dependencies;

  const confirmed = (
    workspaceId: string | undefined,
    connection: string,
    txid: string | undefined,
    moves: (row: IntegrationLiveRow | undefined) => boolean,
  ) =>
    workspaceId === undefined
      ? Effect.void
      : integrations.confirmed(workspaceId, connection, txid, moves);

  const connect = ({
    provider,
    connection,
    add,
    workspaceId,
  }: IntegrationProviderParams): Effect.Effect<IntegrationConnectView> =>
    Effect.gen(function* () {
      const answer = yield* asked(client.connect(provider, { connection, add, workspaceId }));

      if ("failure" in answer) return answer;
      const opened = yield* openExternal(answer.url);

      if (!opened) return { failure: INTEGRATION_CALL_FAILURE.NOT_OPENED };
      yield* confirmed(
        workspaceId,
        answer.connection ?? connection ?? provider,
        answer.txid,
        (row) => row?.status !== INTEGRATION_STATUS.CONNECTED,
      );

      return answer.connection === undefined
        ? { opened: true }
        : { opened: true, connection: answer.connection };
    });

  const rename = integrationRename(
    ({ provider, connection, label, workspaceId }) =>
      asked(client.rename(provider, connection, label, workspaceId)),
    ({ connection, workspaceId }, label) => {
      const synced =
        workspaceId === undefined ? undefined : integrations.synced(workspaceId, connection);

      return (
        synced !== undefined && (synced.label === "" ? null : synced.label) === (label ?? null)
      );
    },
  );

  const revoke = (clientId: string): Effect.Effect<McpClientsView> =>
    Effect.gen(function* () {
      const answer = yield* asked(mcpClients.revoke(clientId));

      if ("failure" in answer) return answer;
      const userId = accountId();

      if (userId !== undefined) yield* clients.read.answered(userId, answer);

      return answer;
    });

  const revoked = heldToAccount(mcpClientRevoked(revoke), accountId, {
    failure: MCP_CLIENTS_CALL_FAILURE.UNANSWERED,
  });

  const retried = (read: { readonly retry: (userId: string) => Effect.Effect<void> }) =>
    Effect.suspend(() => {
      const userId = accountId();

      return userId === undefined ? Effect.void : read.retry(userId);
    });

  const acts: IntegrationsComposer["acts"] = {
    INTEGRATIONS_CONNECT: connect,
    INTEGRATIONS_CANCEL: ({ provider, connection, workspaceId }) =>
      Effect.gen(function* () {
        const answer = yield* asked(client.cancel(provider, { connection, workspaceId }));

        if (!("failure" in answer)) {
          yield* confirmed(
            workspaceId,
            connection ?? provider,
            answer.txid,
            (row) => (row?.status ?? INTEGRATION_STATUS.DISCONNECTED) !== answer.status,
          );
        }

        return answer;
      }),
    INTEGRATIONS_DISCONNECT: ({ provider, connection, workspaceId }) =>
      Effect.gen(function* () {
        const answer = yield* asked(client.disconnect(provider, { connection, workspaceId }));

        if (!("failure" in answer)) {
          yield* confirmed(
            workspaceId,
            connection ?? provider,
            answer.txid,
            (row) => row !== undefined,
          );
        }

        return answer;
      }),
    INTEGRATIONS_RENAME: declaredWrite(pool, rename, {
      read: (asked: IntegrationRenameParams) =>
        Effect.sync((): IntegrationRename => {
          const held =
            asked.workspaceId === undefined
              ? undefined
              : integrations.synced(asked.workspaceId, asked.connection);

          return { ...asked, id: held?.id };
        }),
    }),
    CUSTOM_MCP_SERVERS_ADD: (params) =>
      Effect.gen(function* () {
        const answer = yield* asked(customMcp.add(params));

        if ("failure" in answer || !answer.added) return answer;
        const added = { added: answer.added, servers: answer.servers };
        yield* servers.answered(serversKeyOf(params), { servers: answer.servers });

        if (answer.signInUrl === undefined) return added;

        return (yield* openExternal(answer.signInUrl)) ? added : CUSTOM_MCP_NOT_OPENED;
      }),
    CUSTOM_MCP_SERVERS_UPDATE: (params) =>
      Effect.gen(function* () {
        const answer = yield* asked(customMcp.update(params));

        if ("failure" in answer || !answer.updated) return answer;
        const updated = { updated: answer.updated, servers: answer.servers };
        yield* servers.answered(serversKeyOf(params), { servers: answer.servers });

        if (answer.signInUrl === undefined) return updated;

        return (yield* openExternal(answer.signInUrl)) ? updated : CUSTOM_MCP_NOT_OPENED;
      }),
    CUSTOM_MCP_SERVERS_REMOVE: (params) =>
      Effect.tap(asked(customMcp.remove(params)), (answer) =>
        "failure" in answer
          ? Effect.void
          : servers.answered(serversKeyOf(params), { servers: answer.servers }),
      ),
    CUSTOM_MCP_SERVERS_SIGN_IN: (params) =>
      Effect.gen(function* () {
        const answer = yield* asked(customMcp.signIn(params));
        yield* servers.wake((listed) => listed === serversKeyOf(params));

        if ("failure" in answer || !answer.started) return answer;

        return (yield* openExternal(answer.signInUrl)) ? { started: true } : CUSTOM_MCP_NOT_OPENED;
      }),
    MCP_CLIENTS_REVOKE: ({ clientId }) =>
      Effect.suspend(() => pool.write(revoked, { input: clientId, accountId: accountId() })),
    INTEGRATIONS_FOLLOW: {
      hold: ({ workspaceId }) => integrations.hold(workspaceId),
      retry: ({ workspaceId }) => integrations.retry(workspaceId),
    },
    INTEGRATIONS_TOOLS_FOLLOW: {
      hold: (server) => {
        const key = toolsKeyOf(server);

        return key === undefined ? Effect.void : tools.hold(key);
      },
      retry: (server) => {
        const key = toolsKeyOf(server);

        return key === undefined ? Effect.void : tools.retry(key);
      },
    },
    CUSTOM_MCP_SERVERS_FOLLOW: {
      hold: (params) => servers.hold(serversKeyOf(params)),
      retry: (params) => servers.retry(serversKeyOf(params)),
    },
    MCP_CLIENTS_FOLLOW: {
      hold: () => clients.hold.hold,
      retry: () => retried(clients.read),
    },
  };

  return {
    methods: {},
    acts,
    lifetime: Effect.void,
    open: Effect.gen(function* () {
      yield* tools.open;
      yield* servers.open;
      yield* clients.hold.open;
      yield* integrations.open;
    }),
    reset: Effect.gen(function* () {
      yield* tools.end;
      yield* servers.end;
      yield* clients.read.end;
      yield* integrations.end;
    }),
    githubMoved: integrations.githubMoved,
  };
}
