import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { readNativeProjection } from "@repo/database/models/native-projection-store";
import { INTEGRATION_NAME, type IntegrationProvider } from "@repo/features/integration-wire";
import { causeKind } from "@repo/runtime/effect";
import { isRecord, type WireRecord, type WireValue } from "@repo/wire";
import { Clock, DateTime, Duration, Effect, Option, Result, Schema } from "effect";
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
import {
  CONNECTION_CONFIRM,
  type ConfirmedCall,
  memberChoice,
  UNCONFIRMED,
  type Unconfirmed,
} from "./connection-confirm.js";
import type { IntegrationConnect } from "./integration-connect.js";
import {
  grantAccessToken,
  type IntegrationAdmission,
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
} from "./integrations.js";
import {
  bearerCredential,
  callMcpTool,
  confirmationAnswered,
  listMcpToolSchemas,
  MCP_TOOLS_FAILURE,
  type McpCallRound,
  type McpConfirmation,
  type McpToolCall,
  type McpToolSchema,
  McpToolsFailure,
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

function admissionOf(admitted: AdmittedConversation): IntegrationAdmission {
  return Effect.succeed(Result.succeed(admitted));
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
  return Effect.gen(function* () {
    const connection = yield* handedConnection(admitted, name);

    if (Option.isSome(connection)) {
      const { provider, accountNote } = connection.value;

      return Option.some(integrationInstructions(provider, accountNote));
    }

    return Option.map(yield* handedCustomServer(admitted, name), (server) =>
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

type RoundRead = Result.Result<Result.Result<McpToolCall, McpToolsFailure>, ConnectionRefusal>;

function confirmingOf(read: RoundRead): McpConfirmation | undefined {
  if (Result.isFailure(read) || Result.isFailure(read.success)) return undefined;
  const call = read.success.success;

  return call.called && "confirming" in call ? call.confirming : undefined;
}

const UNCONFIRMED_WORDS = {
  [UNCONFIRMED.NOT_ASKED]: (name: string) =>
    `Not run: ${name} asks the member to confirm this call, and it could not be put to them just now. Nothing was done; try again in a moment.`,
  [UNCONFIRMED.UNANSWERED]: (name: string) =>
    `Not run: ${name} asked the member to confirm this call and no one answered within ${Duration.toMinutes(CONNECTION_CONFIRM.WITHIN)} minutes. Nothing was done; ask the member, then call it again.`,
  [UNCONFIRMED.TURN_ENDED]: (name: string) =>
    `Not run: the turn that made this call ended before ${name} could carry it out. Nothing was done.`,
  [UNCONFIRMED.TOO_MANY]: (name: string) =>
    `Not run: ${name} asked for more than ${CONNECTION_CONFIRM.MAX_ROUNDS} confirmations of this call. Nothing was done.`,
} as const satisfies Record<Unconfirmed, (name: string) => string>;

interface ConfirmedRead {
  readonly read: RoundRead;
  readonly why: Unconfirmed;
}

function confirmedRounds<R>(
  admitted: AdmittedConversation,
  asked: ConfirmedCall,
  first: RoundRead,
  until: number,
  round: (answers: McpCallRound, within: Duration.Duration) => Effect.Effect<RoundRead, never, R>,
): Effect.Effect<ConfirmedRead, StoreFailure, R | DatabaseServices> {
  return Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;

    const deadline = Math.min(
      now + Duration.toMillis(CONNECTION_CONFIRM.WITHIN),
      until - Duration.toMillis(CONNECTION_CONFIRM.REPLAY_RESERVE),
    );

    let read = first;
    const answered: { [request: string]: WireValue } = {};

    for (let rounds = 0; rounds < CONNECTION_CONFIRM.MAX_ROUNDS; rounds += 1) {
      const confirming = confirmingOf(read);

      if (confirming === undefined) return { read, why: UNCONFIRMED.UNANSWERED };
      const chose = yield* memberChoice(admitted, asked, confirming, deadline);

      if (!chose.answered) return { read, why: chose.why };
      const answers = confirmationAnswered(confirming, chose.choice);
      Object.assign(answered, answers.inputResponses);
      const left = until - (yield* Clock.currentTimeMillis);
      read = yield* round({ ...answers, inputResponses: { ...answered } }, Duration.millis(left));
    }

    return { read, why: UNCONFIRMED.TOO_MANY };
  });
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

    const until =
      (yield* Clock.currentTimeMillis) + Duration.toMillis(CONNECTION_CONFIRM.WHOLE_CALL);

    const round = (answers: McpCallRound, within?: Duration.Duration) =>
      onGrantToken(connection.value, grant.success, (token) =>
        Effect.flatMap(
          callMcpTool(url, bearerCredential(token), tool, input, answers, within),
          (call) => refusedInAnswer(provider, call),
        ),
      );

    const replay = (answers: McpCallRound, within: Duration.Duration) =>
      Effect.flatMap(handedServers(admitted), (still) =>
        still.connections.some(
          (each) =>
            each.connectionName === name && each.instanceKey === connection.value.instanceKey,
        )
          ? round(answers, within)
          : Effect.succeed(
              Result.fail(refused(`Connection "${name}" is not available to this agent.`)),
            ),
      );

    const asked: ConfirmedCall = {
      connectionName: connection.value.connectionName,
      provider,
      tool,
      input,
      toolUseId,
    };

    const { read, why } = yield* confirmedRounds(
      admitted,
      asked,
      yield* round({ dialect: integrationDialect(provider) }),
      until,
      replay,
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

    if ("confirming" in call.success) {
      return Result.fail(
        refused(UNCONFIRMED_WORDS[why](INTEGRATION_NAME[provider]), { connection: name }),
      );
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
