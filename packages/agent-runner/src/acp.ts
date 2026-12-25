import { randomUUID } from "node:crypto";
import { Data, Duration, Effect, Option, Result, Schema } from "effect";
import { type Approvals, cutInput, holdAsk } from "./approvals.js";
import {
  type JsonRpcChild,
  type JsonRpcCommand,
  type JsonRpcError,
  JsonRpcRequestFailed,
  spawnJsonRpc,
} from "./json-rpc.js";
import type { Outgoing } from "./launch-loop.js";
import {
  ACP_SESSION_UPDATE,
  type AcpNotification,
  APPROVAL_BY,
  APPROVAL_DECISION,
  type ApprovalBy,
  type ApprovalDecision,
  RUNNER_EVENT,
  type RunnerApprovalRequested,
} from "./protocol.js";

const ACP = {
  INITIALIZE: "initialize",
  AUTHENTICATE: "authenticate",
  SESSION_NEW: "session/new",
  SESSION_LOAD: "session/load",
  SET_CONFIG_OPTION: "session/set_config_option",
  SET_MODEL: "session/set_model",
  PROMPT: "session/prompt",
  CANCEL: "session/cancel",
  REQUEST_PERMISSION: "session/request_permission",
} as const;

const ACP_PROTOCOL_VERSION = 1;

export const CONFIG_OPTION = {
  MODEL: "model",
  THOUGHT_LEVEL: "thought_level",
  MODE: "mode",
} as const;

type ConfigOptionKind = (typeof CONFIG_OPTION)[keyof typeof CONFIG_OPTION];

const SESSION_NOT_FOUND = -32002;

const OPTION_KIND = {
  ALLOW_ONCE: "allow_once",
  ALLOW_ALWAYS: "allow_always",
  REJECT_ONCE: "reject_once",
  REJECT_ALWAYS: "reject_always",
} as const;

type OptionKind = (typeof OPTION_KIND)[keyof typeof OPTION_KIND];

const OPTION_CHOICE = {
  ALLOW: "allow",
  REJECT: "reject",
} as const;

type OptionChoice = (typeof OPTION_CHOICE)[keyof typeof OPTION_CHOICE];

const OPTION_KINDS_OF: Record<OptionChoice, readonly OptionKind[]> = {
  [OPTION_CHOICE.ALLOW]: [OPTION_KIND.ALLOW_ONCE, OPTION_KIND.ALLOW_ALWAYS],
  [OPTION_CHOICE.REJECT]: [OPTION_KIND.REJECT_ONCE, OPTION_KIND.REJECT_ALWAYS],
};

const CANCELED_OUTCOME = { outcome: { outcome: "cancelled" } } as const;

const REQUEST_TIMEOUT = {
  OPEN: Duration.minutes(2),
  DEFAULT: Duration.seconds(30),
} as const;

export class AcpFailed extends Data.TaggedError("AcpFailed")<{
  readonly detail: string;
  readonly code?: number | undefined;
}> {}

const InitializeResultSchema = Schema.Struct({
  protocolVersion: Schema.optionalKey(Schema.Number),
  agentCapabilities: Schema.optionalKey(
    Schema.Struct({
      loadSession: Schema.optionalKey(Schema.Boolean),
      promptCapabilities: Schema.optionalKey(
        Schema.Struct({ image: Schema.optionalKey(Schema.Boolean) }),
      ),
    }),
  ),
});

const SessionOpenedSchema = Schema.Struct({ sessionId: Schema.String });

const SessionConfigSchema = Schema.Struct({
  configOptions: Schema.optionalKey(Schema.NullOr(Schema.Array(Schema.Json))),
});

const ConfigValueSchema = Schema.Struct({ value: Schema.String });

const ConfigOptionSchema = Schema.Struct({
  id: Schema.String,
  category: Schema.optionalKey(Schema.NullOr(Schema.String)),
  currentValue: Schema.String,
  options: Schema.Array(
    Schema.Union([ConfigValueSchema, Schema.Struct({ options: Schema.Array(ConfigValueSchema) })]),
  ),
});

export const AcpUsageSchema = Schema.Struct({
  inputTokens: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
  outputTokens: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
  cachedReadTokens: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
  cachedWriteTokens: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
  thoughtTokens: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
  totalTokens: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
});

export type AcpUsage = typeof AcpUsageSchema.Type;

const PromptResultSchema = Schema.Struct({
  stopReason: Schema.String,
  usage: Schema.optionalKey(Schema.NullOr(AcpUsageSchema)),
});

const AcpToolCallSchema = Schema.Struct({
  toolCallId: Schema.String,
  name: Schema.optionalKey(Schema.String),
  kind: Schema.optionalKey(Schema.NullOr(Schema.String)),
  title: Schema.optionalKey(Schema.NullOr(Schema.String)),
  locations: Schema.optionalKey(
    Schema.NullOr(Schema.Array(Schema.Struct({ path: Schema.String }))),
  ),
  rawInput: Schema.optionalKey(Schema.NullOr(Schema.Record(Schema.String, Schema.Json))),
});

export type AcpToolCall = typeof AcpToolCallSchema.Type;

const RequestPermissionSchema = Schema.Struct({
  toolCall: AcpToolCallSchema,
  options: Schema.Array(Schema.Struct({ optionId: Schema.String, kind: Schema.String })),
});

const SessionUpdateSchema = Schema.Struct({
  jsonrpc: Schema.optionalKey(Schema.Literal("2.0")),
  method: Schema.Literal(ACP_SESSION_UPDATE),
  params: Schema.Struct({ sessionId: Schema.String, update: Schema.Json }),
});

const decodeInitialize = Schema.decodeUnknownOption(InitializeResultSchema);
const decodeSessionOpened = Schema.decodeUnknownOption(SessionOpenedSchema);
const decodeSessionConfig = Schema.decodeUnknownOption(SessionConfigSchema);
const decodeConfigOption = Schema.decodeUnknownOption(ConfigOptionSchema);
const decodePromptResult = Schema.decodeUnknownOption(PromptResultSchema);
const decodeRequestPermission = Schema.decodeUnknownOption(RequestPermissionSchema);
const decodeSessionUpdate = Schema.decodeUnknownOption(SessionUpdateSchema);

interface ConfigOption {
  readonly id: string;
  readonly category: string | undefined;
  readonly currentValue: string;
  readonly values: readonly string[];
}

export interface AcpPermissions {
  readonly approvals: Approvals;
  readonly allowed: (call: AcpToolCall) => boolean;
  readonly allowForAgent: (call: AcpToolCall) => void;
}

interface AcpHarness {
  readonly name: string;
  readonly command: JsonRpcCommand;
  readonly authMethod: string | undefined;
  readonly permissions: AcpPermissions;
  readonly onUpdate: (notification: AcpNotification) => Effect.Effect<void>;
  readonly onExit: (detail: string) => Effect.Effect<void>;
}

interface SessionRequest {
  readonly cwd: string;
  readonly mcpServers: readonly Schema.Json[];
  readonly session: string | undefined;
}

interface PromptAnswer {
  readonly stopReason: string;
  readonly usage: AcpUsage | undefined;
}

export interface AcpSession {
  readonly id: string;
  readonly made: boolean;
  readonly lost: boolean;
  readonly offered: (kind: ConfigOptionKind) => readonly string[] | undefined;
  readonly configurable: boolean;
  readonly choose: (kind: ConfigOptionKind, value: string) => Effect.Effect<void, AcpFailed>;
  readonly setModel: (modelId: string) => Effect.Effect<void, AcpFailed>;
  readonly prompt: (
    message: Pick<Outgoing, "text" | "images">,
  ) => Effect.Effect<PromptAnswer, AcpFailed>;
  readonly cancel: Effect.Effect<void>;
}

interface AcpAgent {
  readonly openSession: (request: SessionRequest) => Effect.Effect<AcpSession, AcpFailed>;
}

function configOptionsOf(result: Schema.Json): readonly ConfigOption[] | undefined {
  const listed = Option.getOrUndefined(decodeSessionConfig(result))?.configOptions;

  if (listed === undefined || listed === null) return undefined;

  return listed.flatMap((each) =>
    Option.match(decodeConfigOption(each), {
      onNone: () => [],
      onSome: (option) => [
        {
          id: option.id,
          category: option.category ?? undefined,
          currentValue: option.currentValue,
          values: option.options.flatMap((item) =>
            "value" in item ? [item.value] : item.options.map((grouped) => grouped.value),
          ),
        },
      ],
    }),
  );
}

function selected(
  options: readonly { readonly optionId: string; readonly kind: string }[],
  choice: OptionChoice,
): Effect.Effect<Schema.Json, JsonRpcRequestFailed> {
  const option = OPTION_KINDS_OF[choice]
    .map((kind) => options.find((each) => each.kind === kind))
    .find((each) => each !== undefined);

  return option === undefined
    ? Effect.fail(
        new JsonRpcRequestFailed({ detail: `the permission request offers no ${choice}` }),
      )
    : Effect.succeed({ outcome: { outcome: "selected", optionId: option.optionId } });
}

function answerPermission(
  { approvals, allowed, allowForAgent }: AcpPermissions,
  params: Schema.Json | undefined,
): Effect.Effect<Schema.Json, JsonRpcRequestFailed> {
  const request = decodeRequestPermission(params);

  if (Option.isNone(request)) {
    return Effect.fail(
      new JsonRpcRequestFailed({ detail: "the permission request is unreadable" }),
    );
  }

  const { toolCall, options } = request.value;

  if (allowed(toolCall)) return selected(options, OPTION_CHOICE.ALLOW);

  const toolName = toolCall.name ?? toolCall.kind ?? "tool";

  const requested: RunnerApprovalRequested = {
    type: RUNNER_EVENT.APPROVAL_REQUESTED,
    requestId: randomUUID(),
    toolUseId: toolCall.toolCallId,
    toolName,
    title: toolCall.title ?? toolName,
    input: cutInput(toolCall.rawInput ?? {}),
  };

  return holdAsk(approvals, requested, (decision: ApprovalDecision, by: ApprovalBy) => ({
    decision,
    by,
  })).pipe(
    Effect.flatMap(({ decision, by }) => {
      if (decision === APPROVAL_DECISION.ALLOW_FOR_AGENT) allowForAgent(toolCall);

      if (decision !== APPROVAL_DECISION.DENY) return selected(options, OPTION_CHOICE.ALLOW);

      return by === APPROVAL_BY.ABORTED || by === APPROVAL_BY.ENDED
        ? Effect.succeed(CANCELED_OUTCOME)
        : selected(options, OPTION_CHOICE.REJECT);
    }),
  );
}

function takeNotification(
  { name, onUpdate }: AcpHarness,
  method: string,
  message: Schema.Json,
): Effect.Effect<void> {
  return Option.match(decodeSessionUpdate(message), {
    onNone: () => Effect.logWarning(`agent-runner: skipped ${name}'s ${method} notification`),
    onSome: onUpdate,
  });
}

function exitedDetailOf(name: string, stderrTail: string): string {
  const tail = stderrTail.trim();

  return tail === "" ? `${name} exited` : `${name} exited: ${tail}`;
}

function failedAs(what: string) {
  return (failure: JsonRpcError) =>
    new AcpFailed({ detail: `${what}: ${failure.detail}`, code: failure.code });
}

function sessionOf(
  name: string,
  images: boolean,
  child: JsonRpcChild,
  opened: Pick<AcpSession, "id" | "made" | "lost">,
  listed: readonly ConfigOption[] | undefined,
): AcpSession {
  const sessionId = opened.id;
  let configOptions = listed;

  const optionOf = (kind: ConfigOptionKind) =>
    configOptions?.find((option) => (option.category ?? option.id) === kind);

  const choose = Effect.fn("agent-runner/acp/choose")(function* (
    kind: ConfigOptionKind,
    value: string,
  ) {
    const option = optionOf(kind);

    if (option === undefined) {
      return yield* Effect.logWarning(
        `agent-runner: ${name} offers no ${kind} option, so its own stands`,
      );
    }

    if (option.currentValue === value) return;

    if (!option.values.includes(value)) {
      return yield* new AcpFailed({
        detail: `${name} offers no ${kind} ${value}, only ${option.values.join(", ")}`,
      });
    }

    const answered = yield* child
      .request(
        ACP.SET_CONFIG_OPTION,
        { sessionId, configId: option.id, value },
        REQUEST_TIMEOUT.DEFAULT,
      )
      .pipe(Effect.mapError(failedAs(`${name} refused the ${kind} ${value}`)));

    configOptions = configOptionsOf(answered) ?? configOptions;
  });

  const prompt = Effect.fn("agent-runner/acp/prompt")(function* ({
    text,
    images: pictures,
  }: Pick<Outgoing, "text" | "images">) {
    if (!images && pictures.length > 0) {
      yield* Effect.logWarning(
        `agent-runner: ${name} takes no pictures, so a message's were left out`,
      );
    }

    const content: Schema.Json[] = [
      { type: "text", text },
      ...(images ? pictures.map(({ data, mimeType }) => ({ type: "image", data, mimeType })) : []),
    ];

    const answered = yield* child
      .request(ACP.PROMPT, { sessionId, prompt: content }, undefined)
      .pipe(Effect.mapError(({ detail, code }) => new AcpFailed({ detail, code })));

    const read = decodePromptResult(answered);

    if (Option.isNone(read)) {
      return yield* new AcpFailed({ detail: `${name}'s answer to the prompt is unreadable` });
    }

    return { stopReason: read.value.stopReason, usage: read.value.usage ?? undefined };
  });

  return {
    ...opened,
    offered: (kind) => optionOf(kind)?.values,
    configurable: configOptions !== undefined,
    choose,
    setModel: (modelId) =>
      child
        .request(ACP.SET_MODEL, { sessionId, modelId }, REQUEST_TIMEOUT.DEFAULT)
        .pipe(Effect.mapError(failedAs(`${name} refused the model ${modelId}`)), Effect.asVoid),
    prompt,
    cancel: child.notify(ACP.CANCEL, { sessionId }),
  };
}

const openSession = Effect.fn("agent-runner/acp/openSession")(function* (
  name: string,
  child: JsonRpcChild,
  capabilities: { readonly images: boolean; readonly loads: boolean },
  { cwd, mcpServers, session }: SessionRequest,
) {
  const { images, loads } = capabilities;
  const opening = { cwd, mcpServers: [...mcpServers] };

  const make = (lost: boolean) =>
    Effect.gen(function* () {
      const result = yield* child
        .request(ACP.SESSION_NEW, opening, REQUEST_TIMEOUT.OPEN)
        .pipe(Effect.mapError(failedAs(`${name} made no session`)));

      const made = decodeSessionOpened(result);

      if (Option.isNone(made)) {
        return yield* new AcpFailed({ detail: `${name}'s session is unreadable` });
      }

      return sessionOf(
        name,
        images,
        child,
        { id: made.value.sessionId, made: true, lost },
        configOptionsOf(result),
      );
    });

  if (session === undefined) return yield* make(false);

  if (!loads) {
    yield* Effect.logWarning(`agent-runner: ${name} cannot load a session`);

    return yield* make(true);
  }

  const loaded = yield* child
    .request(ACP.SESSION_LOAD, { sessionId: session, ...opening }, REQUEST_TIMEOUT.OPEN)
    .pipe(Effect.result);

  if (Result.isSuccess(loaded)) {
    return sessionOf(
      name,
      images,
      child,
      { id: session, made: false, lost: false },
      configOptionsOf(loaded.success),
    );
  }

  if (loaded.failure.code === SESSION_NOT_FOUND) {
    yield* Effect.logWarning(`agent-runner: ${name} no longer holds the session`);

    return yield* make(true);
  }

  return yield* failedAs(`${name} could not load the session`)(loaded.failure);
});

export const connectAcp = Effect.fn("agent-runner/connectAcp")(function* (harness: AcpHarness) {
  const { name, command, authMethod, permissions, onExit } = harness;

  const child = yield* spawnJsonRpc({ name, versioned: true }, command, {
    onNotification: (method, message) => takeNotification(harness, method, message),
    onRequest: (request) =>
      request.method === ACP.REQUEST_PERMISSION
        ? answerPermission(permissions, request.params)
        : undefined,
    onExit: (stderrTail) => onExit(exitedDetailOf(name, stderrTail)),
  }).pipe(Effect.mapError(({ detail }) => new AcpFailed({ detail })));

  const initialized = yield* child
    .request(
      ACP.INITIALIZE,
      { protocolVersion: ACP_PROTOCOL_VERSION, clientCapabilities: {} },
      REQUEST_TIMEOUT.DEFAULT,
    )
    .pipe(Effect.mapError(failedAs(`${name} did not start`)));

  const answered = Option.getOrUndefined(decodeInitialize(initialized));
  const version = answered?.protocolVersion;

  if (version !== ACP_PROTOCOL_VERSION) {
    return yield* new AcpFailed({
      detail: `${name} speaks ACP protocol version ${version ?? "unknown"}, and the runner speaks only version ${ACP_PROTOCOL_VERSION}`,
    });
  }

  if (authMethod !== undefined) {
    yield* child
      .request(ACP.AUTHENTICATE, { methodId: authMethod }, REQUEST_TIMEOUT.DEFAULT)
      .pipe(Effect.mapError(failedAs(`${name} could not sign in`)));
  }

  const capabilities = {
    images: answered?.agentCapabilities?.promptCapabilities?.image === true,
    loads: answered?.agentCapabilities?.loadSession === true,
  };

  return {
    openSession: (request) => openSession(name, child, capabilities, request),
  } satisfies AcpAgent;
});
