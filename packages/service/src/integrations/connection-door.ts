import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { readAgentOfConversation } from "@repo/database/models/agent-store";
import { ledByAnotherAccount } from "@repo/database/models/machine-command-store";
import { readNativeProjection } from "@repo/database/models/native-projection-store";
import { turnAsker } from "@repo/database/models/turn-asker";
import { AGENT_KIND } from "@repo/features/agent-wire";
import type { IntegrationProvider } from "@repo/features/integration-wire";
import { causeKind } from "@repo/runtime/effect";
import { isRecord, type WireRecord } from "@repo/wire";
import { DateTime, Duration, Effect, Option, Result } from "effect";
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
import type { IntegrationConnect } from "./integration-connect.js";
import {
  evictGrantToken,
  grantAccessToken,
  type IntegrationAdmission,
  type IntegrationGrantRef,
  integrationGrant,
  integrationUnavailable,
} from "./integration-token.js";
import { readStoredTools, storeTools } from "./integration-tool-store.js";
import { INTEGRATION, integrationInstructions } from "./integrations.js";
import {
  bearerCredential,
  callMcpTool,
  listMcpToolSchemas,
  MCP_TOOLS_FAILURE,
  type McpToolSchema,
  type McpToolsFailure,
} from "./mcp-tools.js";

export type ConnectionDoorServices =
  | DatabaseServices
  | IntegrationConnect
  | GitHubApp
  | HttpClient.HttpClient;

const GRANT_TIMEOUT = Duration.seconds(10);

const TOOLS_KEPT = Duration.days(7);

const LIST_TIMEOUT = Duration.seconds(10);

const LED_BY_TEAMMATE =
  "Not run: this agent's integrations are its starter's own accounts, and they are off while " +
  "the newest message to it is a teammate's. They come back once its starter writes to it " +
  "again. Carry on without them. If this agent works on a task, tell the teammate they can take " +
  "it over to go on with their own integrations; a Manager's integrations stay its owner's " +
  "and are simply off while a teammate leads it.";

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

function admissionOf(admitted: AdmittedConversation): IntegrationAdmission {
  return Effect.succeed(Result.succeed(admitted));
}

interface CallActor {
  readonly admitted: AdmittedConversation;
  readonly forAsker: boolean;
}

function callActor(
  admitted: AdmittedConversation,
): Effect.Effect<CallActor, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const starter: CallActor = { admitted, forAsker: false };
    const { userId, conversationId } = admitted.target;
    const agent = yield* readAgentOfConversation(userId, conversationId);

    if (Option.isNone(agent) || agent.value.kind !== AGENT_KIND.MANAGER) return starter;

    const asker = yield* turnAsker(admitted.target);

    return { admitted: { ...admitted, caller: asker }, forAsker: true };
  });
}

function turnMentionsOf(
  admitted: AdmittedConversation,
): Effect.Effect<readonly string[], never, DatabaseServices> {
  return readNativeProjection(admitted.target).pipe(
    Effect.map(
      Option.match({
        onNone: (): readonly string[] => [],
        onSome: (saved) => turnServersOf(heldProjection(saved)),
      }),
    ),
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
}

const NONE_HANDED: Handed = { connections: [], customServers: [] };

function handedServers(
  admitted: AdmittedConversation,
): Effect.Effect<Handed, never, ConnectionDoorServices> {
  return Effect.map(
    Effect.flatMap(turnMentionsOf(admitted), (mentioned) =>
      turnServers(admissionOf(admitted), CONNECTION_POLICY.AGENT_SWITCHES, mentioned),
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
    integrationGrant(accountOf(connection), admissionOf(admitted)),
    Result.mapError((sentence) => refusedFor(connection, sentence)),
  );
}

function grantToken(
  connection: HandedConnection,
  grant: IntegrationGrantRef,
): Effect.Effect<Result.Result<string, ConnectionRefusal>, never, ConnectionDoorServices> {
  const { connectionName } = connection;

  return grantAccessToken(grant).pipe(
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
  const attempt = Effect.gen(function* () {
    const bearer = yield* grantToken(connection, grant);

    if (Result.isFailure(bearer)) return Result.fail(bearer.failure);

    return Result.succeed(yield* Effect.result(work(bearer.success)));
  });

  return Effect.flatMap(attempt, (first) => {
    if (Result.isFailure(first)) return Effect.succeed(first);
    const done = first.success;

    const refusedByProvider =
      Result.isFailure(done) && done.failure.reason === MCP_TOOLS_FAILURE.REFUSED;

    return refusedByProvider
      ? Effect.andThen(evictGrantToken(grant), attempt)
      : Effect.succeed(first);
  });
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
  return Effect.gen(function* () {
    const connection = yield* handedConnection(admitted, name);

    if (Option.isSome(connection)) {
      const { provider, accountNote } = connection.value;

      return Option.some(integrationInstructions(provider, accountNote));
    }

    // Note that a member's own server is read as a call reads it, the asking member's for a Manager's turn a teammate opened.
    const actor = yield* callActor(admitted);

    return Option.map(yield* handedCustomServer(actor.admitted, name), (server) =>
      customServerInstructions(server.connectionName, server.url),
    );
  }).pipe(Effect.catchCause(() => Effect.succeedNone));
}

export function nativeAgentConnections(
  admitted: AdmittedConversation,
): Effect.Effect<readonly string[], never, ConnectionDoorServices> {
  return Effect.map(handedServers(admitted), ({ connections, customServers }) => [
    ...connections.map((each) => each.connectionName),
    ...customServers.map((each) => each.connectionName),
  ]);
}

export function listConnectionTools(
  admitted: AdmittedConversation,
  name: string,
): Effect.Effect<readonly McpToolSchema[], never, ConnectionDoorServices> {
  const listed = Effect.gen(function* () {
    const connection = yield* handedConnection(admitted, name);

    if (Option.isNone(connection)) {
      // Note that a member's own server is listed as a call reaches it, the asking member's for a Manager's turn a teammate opened.
      const actor = yield* callActor(admitted);
      const custom = yield* handedCustomServer(actor.admitted, name);

      return Option.isNone(custom) ? [] : yield* customServerTools(actor.admitted.caller, name);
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

    const url = INTEGRATION[connection.value.provider].MCP_URL;

    const read = yield* onGrantToken(connection.value, grant.success, (token) =>
      listMcpToolSchemas(url, bearerCredential(token)),
    );

    if (Result.isFailure(read)) {
      yield* noToolsLogged(name, read.failure);

      return [];
    }

    const tools = read.success;

    if (Result.isSuccess(tools)) {
      yield* keepTools(name, grant.success, tools.success, from);

      return tools.success;
    }

    yield* Effect.logWarning(
      `integration server ${name} lists no tools: ${sessionFailed(name, "load tools for", tools.failure)}`,
    );

    return [];
  });

  return listed.pipe(
    Effect.timeoutOrElse({
      duration: LIST_TIMEOUT,
      orElse: () =>
        Effect.as(Effect.logWarning(`integration server ${name} lists no tools: timed out`), []),
    }),
    Effect.catchCause((cause) =>
      Effect.as(
        Effect.logWarning(`integration server ${name} lists no tools: ${causeKind(cause)}`),
        [],
      ),
    ),
  );
}

/** A call to one of the member's own servers, the sentence it is refused with worded as any connection's refusal. */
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

export function callConnectionTool(
  admitted: AdmittedConversation,
  name: string,
  tool: string,
  input: WireRecord,
): Effect.Effect<ConnectionCall, never, ConnectionDoorServices | HostedEnvironment> {
  return Effect.gen(function* () {
    const actor = yield* callActor(admitted);
    const handed = yield* handedServers(actor.admitted);

    const connection = Option.fromUndefinedOr(
      handed.connections.find((each) => each.connectionName === name),
    );

    const custom = Option.fromUndefinedOr(
      handed.customServers.find((each) => each.connectionName === name),
    );

    if (Option.isNone(connection) && Option.isNone(custom)) {
      return Result.fail(refused(`Connection "${name}" is not available to this agent.`));
    }

    if (!actor.forAsker && (yield* ledByAnotherAccount(admitted.target))) {
      return Result.fail(refused(LED_BY_TEAMMATE, { connection: name }));
    }

    if (Option.isNone(connection)) {
      return yield* customServerCall(actor.admitted.caller, name, tool, input);
    }

    const grant = yield* connectionGrant(actor.admitted, connection.value);

    if (Result.isFailure(grant)) return Result.fail(grant.failure);
    const from = yield* DateTime.nowAsDate;
    const url = INTEGRATION[connection.value.provider].MCP_URL;

    const read = yield* onGrantToken(connection.value, grant.success, (token) =>
      callMcpTool(url, bearerCredential(token), tool, input),
    );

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
