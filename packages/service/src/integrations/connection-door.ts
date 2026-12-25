import type { DatabaseServices } from "@repo/database/core/query";
import { readNativeProjection } from "@repo/database/models/native-projection-store";
import { INTEGRATION_NAME, type IntegrationProvider } from "@repo/features/integration-wire";
import { catchAllButInterrupt, causeKind } from "@repo/runtime/effect";
import { isRecord, type WireRecord } from "@repo/wire";
import { DateTime, Duration, Effect, Option, Result, Schema } from "effect";
import type { HttpClient } from "effect/http";
import { CONNECTION_POLICY } from "../agents/agent-runtime/role.js";
import {
  type HandedConnection,
  type HandedCustomServer,
  turnServers,
} from "../agents/agent-runtime/servers.js";
import { heldProjection, turnServersOf } from "../agents/native-events/native-projection.js";
import type { AdmittedConversation } from "../agents/sessions/admitted-conversation.js";
import { ACTION_RESULT_STATUS } from "../core.js";
import {
  callCustomServerTool,
  customServerInstructions,
  customServerTools,
} from "../custom-mcp/custom-mcp-door.js";
import type { HostedEnvironment } from "../environment.js";
import type { GitHubApp } from "../github/github-app.js";
import { CONNECTION_CONFIRM, memberChoice } from "./connection-confirm.js";
import type { IntegrationConnect } from "./integration-connect.js";
import {
  grantAccessToken,
  type IntegrationGrantRef,
  integrationGrant,
  integrationUnavailable,
} from "./integration-token.js";
import { readStoredTools, storeTools } from "./integration-tool-store.js";
import {
  INTEGRATION,
  type IntegrationDefinition,
  integrationDialect,
  integrationInstructions,
  toolCallDialect,
} from "./integrations.js";
import {
  bearerCredential,
  callMcpTool,
  confirmationAnswered,
  listMcpToolSchemas,
  MCP_DIALECT,
  MCP_TOOLS_FAILURE,
  type McpCallRound,
  type McpConfirmation,
  type McpToolCall,
  type McpToolSchema,
  McpToolsFailure,
  RPC_MISSING_CLIENT_CAPABILITY,
} from "./mcp-tools.js";

export type ConnectionDoorServices =
  | DatabaseServices
  | IntegrationConnect
  | GitHubApp
  | HttpClient.HttpClient;

const GRANT_TIMEOUT = Duration.seconds(10);

const TOOLS_KEPT = Duration.days(7);

const LIST_TIMEOUT = Duration.seconds(10);

export interface ConnectionRefusal {
  readonly status: typeof ACTION_RESULT_STATUS.REJECTED;
  readonly error: string;
  readonly connection?: string;
  readonly requiresSignIn?: true;
}

type ConnectionCall = Result.Result<WireRecord, ConnectionRefusal>;

function refused(error: string, extra: Partial<ConnectionRefusal> = {}): ConnectionRefusal {
  return { status: ACTION_RESULT_STATUS.REJECTED, error, ...extra };
}

function turnMentionsOf(
  admitted: AdmittedConversation,
): Effect.Effect<readonly string[], never, DatabaseServices> {
  return readNativeProjection(admitted.target).pipe(
    Effect.flatMap((saved) => heldProjection(Option.getOrNull(saved))),
    Effect.map(turnServersOf),
    Effect.catchCause((cause) =>
      Effect.as(
        Effect.logWarning(`a native turn's mentioned servers were not read: ${causeKind(cause)}`),
        [],
      ),
    ),
  );
}

interface Handed {
  readonly connections: readonly HandedConnection[];
  readonly customServers: readonly HandedCustomServer[];
  readonly unconnected: readonly IntegrationProvider[];
}

const NONE_HANDED: Handed = { connections: [], customServers: [], unconnected: [] };

function handedServers(
  admitted: AdmittedConversation,
): Effect.Effect<Handed, never, ConnectionDoorServices> {
  return Effect.map(
    Effect.flatMap(turnMentionsOf(admitted), (mentioned) =>
      turnServers(admitted, CONNECTION_POLICY.AGENT_SWITCHES, mentioned),
    ),
    (standing) => (standing.on ? standing : NONE_HANDED),
  );
}

function handedConnection(
  admitted: AdmittedConversation,
  name: string,
): Effect.Effect<Option.Option<HandedConnection>, never, ConnectionDoorServices> {
  return Effect.map(handedServers(admitted), (handed) =>
    Option.fromUndefinedOr(handed.connections.find((each) => each.connectionName === name)),
  );
}

function handedCustomServer(
  admitted: AdmittedConversation,
  name: string,
): Effect.Effect<Option.Option<HandedCustomServer>, never, ConnectionDoorServices> {
  return Effect.map(handedServers(admitted), (handed) =>
    Option.fromUndefinedOr(handed.customServers.find((each) => each.connectionName === name)),
  );
}

function asksSignIn(provider: IntegrationProvider, sentence: string): boolean {
  const sentences = integrationUnavailable(provider);

  return [sentences.NOT_CONNECTED, sentences.EXPIRED].includes(sentence);
}

function refusedFor(connection: HandedConnection, sentence: string): ConnectionRefusal {
  return refused(sentence, {
    connection: connection.connectionName,
    ...(asksSignIn(connection.provider, sentence) && { requiresSignIn: true as const }),
  });
}

function noToolsLogged(name: string, refusal: ConnectionRefusal): Effect.Effect<void> {
  const line = `integration server ${name} lists no tools: ${refusal.error}`;

  return refusal.requiresSignIn ? Effect.logDebug(line) : Effect.logWarning(line);
}

function accountOf({ provider, connectionName, instanceKey }: HandedConnection) {
  return { provider, connectionName, connectSubject: instanceKey };
}

function connectionGrant(
  admitted: AdmittedConversation,
  connection: HandedConnection,
): Effect.Effect<
  Result.Result<IntegrationGrantRef, ConnectionRefusal>,
  never,
  ConnectionDoorServices
> {
  return Effect.map(
    integrationGrant(accountOf(connection), admitted),
    Result.mapError((sentence) => refusedFor(connection, sentence)),
  );
}

function grantToken(
  connection: HandedConnection,
  grant: IntegrationGrantRef,
  fresh: boolean,
): Effect.Effect<Result.Result<string, ConnectionRefusal>, never, ConnectionDoorServices> {
  const { connectionName } = connection;

  return grantAccessToken(grant, { fresh }).pipe(
    Effect.map((answer) =>
      Result.isSuccess(answer)
        ? Result.succeed(answer.success.token)
        : Result.fail(refusedFor(connection, answer.failure)),
    ),
    Effect.timeoutOrElse({
      duration: GRANT_TIMEOUT,
      orElse: () =>
        Effect.succeed(
          Result.fail(
            refused(`Failed to reach "${connectionName}": its credential could not be read.`, {
              connection: connectionName,
            }),
          ),
        ),
    }),
  );
}

function onGrantToken<A>(
  connection: HandedConnection,
  grant: IntegrationGrantRef,
  work: (token: string) => Effect.Effect<A, McpToolsFailure, ConnectionDoorServices>,
): Effect.Effect<
  Result.Result<Result.Result<A, McpToolsFailure>, ConnectionRefusal>,
  never,
  ConnectionDoorServices
> {
  const attempt = (fresh: boolean) =>
    Effect.gen(function* () {
      const bearer = yield* grantToken(connection, grant, fresh);

      if (Result.isFailure(bearer)) return Result.fail(bearer.failure);

      return Result.succeed(yield* Effect.result(work(bearer.success)));
    });

  return Effect.flatMap(attempt(false), (first) => {
    if (Result.isFailure(first)) return Effect.succeed(first);
    const done = first.success;

    const refusedByProvider =
      Result.isFailure(done) && done.failure.reason === MCP_TOOLS_FAILURE.REFUSED;

    return refusedByProvider ? attempt(true) : Effect.succeed(first);
  });
}

const decodeFailedAnswer = Schema.decodeUnknownOption(
  Schema.Struct({
    isError: Schema.Literal(true),
    content: Schema.Array(Schema.Struct({ text: Schema.optionalKey(Schema.String) })),
  }),
);

function answerRefusesCredential(provider: IntegrationProvider, call: McpToolCall): boolean {
  const { REFUSED_CREDENTIAL_ANSWER: pattern }: IntegrationDefinition = INTEGRATION[provider];

  if (pattern === undefined || !("result" in call)) return false;

  return Option.exists(decodeFailedAnswer(call.result), ({ content }) =>
    content.some(({ text }) => text !== undefined && pattern.test(text)),
  );
}

function refusedInAnswer(
  provider: IntegrationProvider,
  call: McpToolCall,
): Effect.Effect<McpToolCall, McpToolsFailure> {
  return answerRefusesCredential(provider, call)
    ? Effect.fail(new McpToolsFailure({ reason: MCP_TOOLS_FAILURE.REFUSED, listed: call.tools }))
    : Effect.succeed(call);
}

function keepTools(
  name: string,
  grant: IntegrationGrantRef,
  tools: readonly McpToolSchema[],
  from: Date,
): Effect.Effect<void, never, ConnectionDoorServices> {
  return storeTools(grant, tools, from).pipe(
    Effect.catchCause((cause) =>
      Effect.logWarning(`integration server ${name}'s tools were not kept: ${causeKind(cause)}`),
    ),
  );
}

function sessionFailed(connectionName: string, doing: string, failure: McpToolsFailure): string {
  if (failure.reason === MCP_TOOLS_FAILURE.REFUSED) {
    return `Authorization failed for "${connectionName}": the service refused the connection's credential.`;
  }

  const said = failure.serverMessage === undefined ? "" : `: ${failure.serverMessage}`;

  return `Failed to ${doing} "${connectionName}": the service was ${failure.reason}${said}.`;
}

export function connectionInstructions(
  admitted: AdmittedConversation,
  name: string,
): Effect.Effect<Option.Option<string>, never, ConnectionDoorServices> {
  const read = Effect.gen(function* () {
    const connection = yield* handedConnection(admitted, name);

    if (Option.isSome(connection)) {
      const { provider, accountNote } = connection.value;

      return Option.some(integrationInstructions(provider, accountNote));
    }

    return Option.map(yield* handedCustomServer(admitted, name), (server) =>
      customServerInstructions(server.connectionName, server.url),
    );
  });

  return catchAllButInterrupt(read, (cause) =>
    Effect.as(
      Effect.logWarning(
        `integration server ${name}'s instructions were not read: ${causeKind(cause)}`,
      ),
      Option.none(),
    ),
  );
}

export function nativeAgentConnections(
  admitted: AdmittedConversation,
): Effect.Effect<readonly string[], never, ConnectionDoorServices> {
  return Effect.map(handedServers(admitted), ({ connections, customServers }) => [
    ...connections.map((each) => each.connectionName),
    ...customServers.map((each) => each.connectionName),
  ]);
}

export interface HandedServerNote {
  readonly name: string;
  readonly instructions: string;
}

export function handedServerNotes(
  admitted: AdmittedConversation,
): Effect.Effect<readonly HandedServerNote[], never, ConnectionDoorServices> {
  return Effect.map(handedServers(admitted), ({ connections, customServers }) => [
    ...connections.map((each) => ({
      name: each.connectionName,
      instructions: integrationInstructions(each.provider, each.accountNote),
    })),
    ...customServers.map((each) => ({
      name: each.connectionName,
      instructions: customServerInstructions(each.connectionName, each.url),
    })),
  ]);
}

export function nativeAgentUnconnected(
  admitted: AdmittedConversation,
): Effect.Effect<readonly IntegrationProvider[], never, ConnectionDoorServices> {
  return Effect.map(handedServers(admitted), ({ unconnected }) => unconnected);
}

function providerTools(
  name: string,
  connection: HandedConnection,
  grant: IntegrationGrantRef,
  from: Date,
): Effect.Effect<readonly McpToolSchema[] | undefined, never, ConnectionDoorServices> {
  const listed = Effect.gen(function* () {
    const url = INTEGRATION[connection.provider].MCP_URL;

    const read = yield* onGrantToken(connection, grant, (token) =>
      listMcpToolSchemas(url, bearerCredential(token), integrationDialect(connection.provider)),
    );

    if (Result.isFailure(read)) {
      yield* noToolsLogged(name, read.failure);

      return [];
    }

    const tools = read.success;

    if (Result.isFailure(tools)) {
      yield* Effect.logWarning(
        `integration server ${name} lists no tools: ${sessionFailed(name, "load tools for", tools.failure)}`,
      );

      return tools.failure.reason === MCP_TOOLS_FAILURE.REFUSED ? [] : undefined;
    }

    yield* keepTools(name, grant, tools.success, from);

    return tools.success;
  });

  return listed.pipe(
    Effect.timeoutOrElse({
      duration: LIST_TIMEOUT,
      orElse: () =>
        Effect.as(
          Effect.logWarning(`integration server ${name} lists no tools: timed out`),
          undefined,
        ),
    }),
    Effect.catchCause((cause) =>
      Effect.as(
        Effect.logWarning(`integration server ${name} lists no tools: ${causeKind(cause)}`),
        undefined,
      ),
    ),
  );
}

export function listConnectionTools(
  admitted: AdmittedConversation,
  name: string,
): Effect.Effect<readonly McpToolSchema[], never, ConnectionDoorServices> {
  const listed = Effect.gen(function* () {
    const connection = yield* handedConnection(admitted, name);

    if (Option.isNone(connection)) {
      const custom = yield* handedCustomServer(admitted, name);

      return Option.isNone(custom) ? [] : yield* customServerTools(admitted.caller, name);
    }

    const grant = yield* connectionGrant(admitted, connection.value);

    if (Result.isFailure(grant)) {
      yield* noToolsLogged(name, grant.failure);

      return [];
    }

    const from = yield* DateTime.nowAsDate;
    const kept = yield* readStoredTools(grant.success);

    if (
      kept !== undefined &&
      from.getTime() - kept.listedAt.getTime() < Duration.toMillis(TOOLS_KEPT)
    ) {
      return kept.tools;
    }

    const fresh = yield* providerTools(name, connection.value, grant.success, from);

    return fresh ?? kept?.tools ?? [];
  });

  return listed.pipe(
    Effect.catchCause((cause) =>
      Effect.as(
        Effect.logWarning(`integration server ${name} lists no tools: ${causeKind(cause)}`),
        [],
      ),
    ),
  );
}

function customServerCall(
  caller: string,
  name: string,
  tool: string,
  input: WireRecord,
): Effect.Effect<ConnectionCall, never, ConnectionDoorServices | HostedEnvironment> {
  return Effect.map(
    callCustomServerTool(caller, name, tool, input),
    Result.mapError((sentence) => refused(sentence, { connection: name })),
  );
}

function knownTools(
  name: string,
  connection: HandedConnection,
  grant: IntegrationGrantRef,
  from: Date,
): Effect.Effect<readonly McpToolSchema[], never, ConnectionDoorServices> {
  const kept = readStoredTools(grant).pipe(
    Effect.catchCause((cause) =>
      Effect.as(
        Effect.logWarning(
          `integration server ${name}'s kept tools were not read: ${causeKind(cause)}`,
        ),
        undefined,
      ),
    ),
  );

  return Effect.flatMap(kept, (kept) =>
    kept === undefined
      ? Effect.map(providerTools(name, connection, grant, from), (fresh) => fresh ?? [])
      : Effect.succeed(kept.tools),
  );
}

function missesCapability(
  read: Result.Result<Result.Result<McpToolCall, McpToolsFailure>, ConnectionRefusal>,
): boolean {
  return (
    Result.isSuccess(read) &&
    Result.isFailure(read.success) &&
    read.success.failure.code === RPC_MISSING_CLIENT_CAPABILITY
  );
}

function confirmingOf(
  read: Result.Result<Result.Result<McpToolCall, McpToolsFailure>, ConnectionRefusal>,
): McpConfirmation | undefined {
  if (Result.isFailure(read) || Result.isFailure(read.success)) return undefined;
  const call = read.success.success;

  return "confirming" in call ? call.confirming : undefined;
}

function unconfirmedWords(provider: IntegrationProvider): string {
  return `Not run: ${INTEGRATION_NAME[provider]} asked the member to confirm this call and no one allowed it within ${Duration.toMinutes(CONNECTION_CONFIRM.WITHIN)} minutes. Nothing was done; ask the member, then call it again.`;
}

export function callConnectionTool(
  admitted: AdmittedConversation,
  name: string,
  tool: string,
  input: WireRecord,
  toolUseId?: string,
): Effect.Effect<ConnectionCall, never, ConnectionDoorServices | HostedEnvironment> {
  return Effect.gen(function* () {
    const handed = yield* handedServers(admitted);

    const connection = Option.fromUndefinedOr(
      handed.connections.find((each) => each.connectionName === name),
    );

    const custom = Option.fromUndefinedOr(
      handed.customServers.find((each) => each.connectionName === name),
    );

    if (Option.isNone(connection) && Option.isNone(custom)) {
      return Result.fail(refused(`Connection "${name}" is not available to this agent.`));
    }

    if (Option.isNone(connection)) {
      return yield* customServerCall(admitted.caller, name, tool, input);
    }

    const grant = yield* connectionGrant(admitted, connection.value);

    if (Result.isFailure(grant)) return Result.fail(grant.failure);
    const from = yield* DateTime.nowAsDate;
    const url = INTEGRATION[connection.value.provider].MCP_URL;

    const { provider } = connection.value;

    const round = (answers: McpCallRound) =>
      onGrantToken(connection.value, grant.success, (token) =>
        Effect.flatMap(callMcpTool(url, bearerCredential(token), tool, input, answers), (call) =>
          refusedInAnswer(provider, call),
        ),
      );

    const eliciting = integrationDialect(provider);

    const known =
      eliciting === MCP_DIALECT.STATELESS_ELICITING
        ? yield* knownTools(name, connection.value, grant.success, from)
        : [];

    const knownTool = known.find((each) => each.name === tool);
    const dialect = toolCallDialect(provider, knownTool);

    const plain = yield* round({ dialect });

    const first =
      dialect !== eliciting && missesCapability(plain)
        ? yield* round({ dialect: eliciting })
        : plain;

    const confirming = confirmingOf(first);

    const choice =
      confirming === undefined
        ? undefined
        : yield* memberChoice(
            admitted,
            { connectionName: connection.value.connectionName, provider, tool, input, toolUseId },
            confirming,
          );

    const read =
      confirming === undefined || choice === undefined
        ? first
        : yield* round(confirmationAnswered(confirming, choice));

    if (Result.isFailure(read)) return Result.fail(read.failure);
    const call = read.success;
    const listed = Result.isSuccess(call) ? call.success.tools : call.failure.listed;

    if (listed !== undefined) yield* keepTools(name, grant.success, listed, from);

    if (Result.isFailure(call)) {
      return Result.fail(refused(sessionFailed(name, "call a tool of", call.failure)));
    }

    if (!call.success.called) {
      return Result.fail(refused(`Connection "${name}" has no tool named "${tool}".`));
    }

    if ("confirming" in call.success) {
      return Result.fail(refused(unconfirmedWords(provider), { connection: name }));
    }

    const { result } = call.success;

    if (!isRecord(result)) {
      return Result.fail(
        refused(`Failed to call a tool of "${name}": the service was unreadable.`),
      );
    }

    return Result.succeed(result);
  }).pipe(
    Effect.catchCause((cause) =>
      Effect.as(
        Effect.logWarning(`integration server ${name} call failed: ${causeKind(cause)}`),
        Result.fail(
          refused("This integration could not be reached just now; try again in a moment."),
        ),
      ),
    ),
  );
}
