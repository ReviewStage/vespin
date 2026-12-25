import { randomUUID } from "node:crypto";
import {
  Data,
  Deferred,
  Duration,
  Effect,
  Option,
  Queue,
  Ref,
  Result,
  Schema,
  type Scope,
  Struct,
} from "effect";
import {
  type Approvals,
  cutInput,
  DENIED,
  denyForMessage,
  denyWaiting,
  holdAsk,
  openApprovals,
  settleAsk,
} from "./approvals.js";
import { CheckoutSnapshots } from "./checkout-snapshot.js";
import {
  type JsonRpcChild,
  type JsonRpcCommand,
  type JsonRpcError,
  type JsonRpcRequest,
  JsonRpcRequestFailed,
  spawnJsonRpc,
} from "./json-rpc.js";
import type { LaunchContext, LaunchOutcome } from "./launch.js";
import {
  awaitCancel,
  cancelUnanswered,
  controlLoop,
  ended,
  forwardLines,
  INSTRUCTIONS_OPENING,
  LOOP_SIGNAL,
  type Heard as LoopHeard,
  merged,
  monotonicMillis,
  type Outgoing,
  outgoingOf,
  watchSilence,
  wentSilent,
  withInstructions,
} from "./launch-loop.js";
import {
  ACP_SESSION_UPDATE,
  ACP_UPDATE,
  type AcpNotification,
  APPROVAL_BY,
  APPROVAL_DECISION,
  type ApprovalBy,
  type ApprovalDecision,
  type CheckoutSnapshot,
  INPUT_LINE,
  type InputLine,
  InputLineSchema,
  RUNNER_CONTROL,
  RUNNER_END,
  RUNNER_EVENT,
  type RunnerApprovalRequested,
  type RunnerMessage,
  type TurnFilesSummary,
} from "./protocol.js";
import { RUNNER_SPAN } from "./trace.js";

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

const decodeLine = Schema.decodeUnknownOption(Schema.fromJsonString(InputLineSchema));

const CALL_UNDER_WAY: ReadonlySet<string> = new Set(["pending", "in_progress"]);

const COMMAND_KIND = "execute";

const STOP_CANCELED = "cancelled";

const EXTENSION_PREFIX = "_";

const UNSAID_CALL_STATUS = "pending";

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

const AcpUsageSchema = Schema.Struct({
  inputTokens: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
  outputTokens: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
  cachedReadTokens: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
  cachedWriteTokens: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
  thoughtTokens: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
  totalTokens: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
});

export type AcpUsage = typeof AcpUsageSchema.Type;

const PromptResultSchema = Schema.Struct({ stopReason: Schema.String });

const PromptUsageSchema = Schema.Struct({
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

const HeardUpdateSchema = Schema.Struct({
  sessionUpdate: Schema.String,
  toolCallId: Schema.optionalKey(Schema.String),
  kind: Schema.optionalKey(Schema.NullOr(Schema.String)),
  status: Schema.optionalKey(Schema.NullOr(Schema.String)),
  content: Schema.optionalKey(Schema.Unknown),
});

const ChunkTextSchema = Schema.Struct({ text: Schema.String });

const decodeHeardUpdate = Schema.decodeUnknownOption(HeardUpdateSchema);
const decodeChunkText = Schema.decodeUnknownOption(ChunkTextSchema);

const decodeInitialize = Schema.decodeUnknownOption(InitializeResultSchema);
const decodeSessionOpened = Schema.decodeUnknownOption(SessionOpenedSchema);
const decodeSessionConfig = Schema.decodeUnknownOption(SessionConfigSchema);
const decodeConfigOption = Schema.decodeUnknownOption(ConfigOptionSchema);
const decodePromptResult = Schema.decodeUnknownOption(PromptResultSchema);
const decodePromptUsage = Schema.decodeUnknownOption(PromptUsageSchema);
const decodeRequestPermission = Schema.decodeUnknownOption(RequestPermissionSchema);
const decodeSessionUpdate = Schema.decodeUnknownOption(SessionUpdateSchema);

interface ConfigOption {
  readonly id: string;
  readonly category: string | undefined;
  readonly currentValue: string;
  readonly values: readonly string[];
}

export interface AcpPermissions {
  readonly allowed: (call: AcpToolCall) => boolean;
  readonly allowForAgent: (call: AcpToolCall) => void;
  readonly denialMeta: (said: string) => Schema.Json | undefined;
}

interface AcpModel {
  readonly model: string;
  readonly effort: string;
}

interface AcpPromptEnd {
  readonly sessionId: string;
  readonly stopReason: string;
  readonly usage: AcpUsage | undefined;
  readonly compact: boolean;
}

interface AcpConfig {
  readonly cwd: string;
  readonly agentId?: string | undefined;
  readonly session?: string | undefined;
  readonly model: string;
  readonly effort: string;
  readonly instructions?: string | undefined;
  readonly firstSequence: number;
  readonly warm?: boolean | undefined;
  readonly warmForMs?: number | undefined;
}

export interface AcpHarness {
  readonly name: string;
  readonly command: JsonRpcCommand;
  readonly signIn: { readonly methodId: string; readonly _meta?: Schema.Json } | undefined;
  readonly mcpServers: readonly Schema.Json[];
  readonly permissions: AcpPermissions;
  readonly efforts: readonly string[];
  readonly compactCommand: string;
  readonly silence: { readonly afterMs: number; readonly detail: string };
  readonly sessionLostDetail: string;
  readonly sessionReady: () => Effect.Effect<void, AcpFailed>;
  readonly applyMode: (session: AcpSession) => Effect.Effect<void, AcpFailed>;
  readonly applyModel: (session: AcpSession, chosen: AcpModel) => Effect.Effect<void, AcpFailed>;
  readonly rewriteUpdate: (update: Schema.Json) => Effect.Effect<Schema.Json>;
  readonly answerRequest: (request: JsonRpcRequest) => Schema.Json | undefined;
  readonly usageOf: (answer: Schema.Json) => AcpUsage | undefined;
  readonly failureDetail: (failure: JsonRpcError) => string;
  readonly sessionLost: (failure: JsonRpcError) => boolean;
  readonly refusedSteer: (failure: AcpFailed) => boolean;
  readonly foldedSteer: (answer: Schema.Json) => boolean;
  readonly errorSaid: (said: string) => string | undefined;
  readonly afterPrompt: (failed: boolean) => Effect.Effect<void>;
  readonly sessionMessage: (session: AcpSession, chosen: AcpModel) => RunnerMessage;
  readonly promptEndedMessage: (end: AcpPromptEnd) => RunnerMessage;
}

interface AcpListener {
  readonly approvals: Approvals;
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
  readonly folded: boolean;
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

interface Heard extends LoopHeard {
  readonly commands: Set<string>;
  said: string;
}

interface Prompt {
  readonly heard: Heard;
  readonly compact: boolean;
  readonly steered: Steered | undefined;
  answered: boolean;
}

interface Steered {
  readonly prompt: Prompt;
  readonly outgoing: Outgoing;
}

interface Superseded {
  readonly stopReason: string | undefined;
  readonly usage: AcpUsage | undefined;
}

const SIGNAL = {
  ...LOOP_SIGNAL,
  PROMPT_ENDED: "prompt_ended",
  CANCEL_UNANSWERED: "cancel_unanswered",
  PROMPT_SILENT: "prompt_silent",
  EXITED: "exited",
  CUT_OFF: "cut_off",
} as const;

type Signal =
  | { readonly kind: typeof SIGNAL.LINE; readonly text: string }
  | { readonly kind: typeof SIGNAL.INPUT_CLOSED }
  | {
      readonly kind: typeof SIGNAL.PROMPT_ENDED;
      readonly prompt: Prompt;
      readonly stopReason: string | undefined;
      readonly usage: AcpUsage | undefined;
      readonly error: string | undefined;
      readonly refused: boolean;
      readonly folded: boolean;
    }
  | { readonly kind: typeof SIGNAL.CANCEL_UNANSWERED; readonly prompt: Prompt }
  | { readonly kind: typeof SIGNAL.PROMPT_SILENT; readonly prompt: Prompt }
  | { readonly kind: typeof SIGNAL.EXITED; readonly why: string }
  | { readonly kind: typeof SIGNAL.CUT_OFF; readonly why: string };

const LAUNCH_STATE = {
  IDLE: "idle",
  PROMPT: "prompt",
} as const;

type LaunchState =
  | { readonly kind: typeof LAUNCH_STATE.IDLE; readonly warm: boolean }
  | {
      readonly kind: typeof LAUNCH_STATE.PROMPT;
      readonly prompt: Prompt;
      readonly stopping: boolean;
    };

const IDLE: LaunchState = { kind: LAUNCH_STATE.IDLE, warm: false };

interface Hearing {
  readonly context: LaunchContext<AcpConfig>;
  readonly rewriteUpdate: AcpHarness["rewriteUpdate"];
  posting: boolean;
  replayedMember: boolean;
  replayedInstructions: boolean;
  heard: Heard | undefined;
}

interface AcpLaunch {
  readonly harness: AcpHarness;
  readonly hearing: Hearing;
  readonly context: LaunchContext<AcpConfig>;
  readonly signals: Queue.Queue<Signal>;
  readonly session: AcpSession;
  readonly approvals: Approvals;
  state: LaunchState;
  waiting: Outgoing[];
  compactNext: Outgoing | undefined;
  superseded: Superseded | undefined;
  inputClosed: boolean;
  model: string;
  effort: string;
  applied: AcpModel | undefined;
  instructionsDue: boolean;
  conversed: boolean;
  readonly accepted: Set<string>;
  open: boolean;
  readonly snapshot: (lineId: string) => Effect.Effect<CheckoutSnapshot | undefined>;
  opening: string | undefined;
  readonly filesSince: (from: string) => Effect.Effect<TurnFilesSummary | undefined>;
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
  meta?: Schema.Json,
): Effect.Effect<Schema.Json, JsonRpcRequestFailed> {
  const option = OPTION_KINDS_OF[choice]
    .map((kind) => options.find((each) => each.kind === kind))
    .find((each) => each !== undefined);

  return option === undefined
    ? Effect.fail(
        new JsonRpcRequestFailed({ detail: `the permission request offers no ${choice}` }),
      )
    : Effect.succeed({
        outcome: { outcome: "selected", optionId: option.optionId },
        ...(meta === undefined ? undefined : { _meta: meta }),
      });
}

function answerPermission(
  approvals: Approvals,
  { allowed, allowForAgent, denialMeta }: AcpPermissions,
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

  return holdAsk(approvals, requested, (decision: ApprovalDecision, by: ApprovalBy, message) => ({
    decision,
    by,
    message,
  })).pipe(
    Effect.flatMap(({ decision, by, message }) => {
      if (decision === APPROVAL_DECISION.ALLOW_FOR_AGENT) allowForAgent(toolCall);

      if (decision !== APPROVAL_DECISION.DENY) return selected(options, OPTION_CHOICE.ALLOW);

      return by === APPROVAL_BY.ABORTED || by === APPROVAL_BY.ENDED
        ? Effect.succeed(CANCELED_OUTCOME)
        : selected(options, OPTION_CHOICE.REJECT, denialMeta(message ?? DENIED));
    }),
  );
}

function takeNotification(
  name: string,
  onUpdate: AcpListener["onUpdate"],
  method: string,
  message: Schema.Json,
): Effect.Effect<void> {
  if (method.startsWith(EXTENSION_PREFIX)) return Effect.void;

  return Option.match(decodeSessionUpdate(message), {
    onNone: () => Effect.logWarning(`agent-runner: skipped ${name}'s ${method} notification`),
    onSome: onUpdate,
  });
}

function exitedDetailOf(name: string, stderrTail: string): string {
  const tail = stderrTail.trim();

  return tail === "" ? `${name} exited` : `${name} exited: ${tail}`;
}

function failedAs({ failureDetail }: Pick<AcpHarness, "failureDetail">, what: string) {
  return (failure: JsonRpcError) =>
    new AcpFailed({ detail: `${what}: ${failureDetail(failure)}`, code: failure.code });
}

export function acpUsageOf(answer: Schema.Json): AcpUsage | undefined {
  return Option.getOrUndefined(decodePromptUsage(answer))?.usage ?? undefined;
}

export function sessionNotFound({ code }: JsonRpcError): boolean {
  return code === SESSION_NOT_FOUND;
}

function sessionOf(
  harness: AcpHarness,
  images: boolean,
  child: JsonRpcChild,
  opened: Pick<AcpSession, "id" | "made" | "lost">,
  listed: readonly ConfigOption[] | undefined,
): AcpSession {
  const { name } = harness;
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
      .pipe(Effect.mapError(failedAs(harness, `${name} refused the ${kind} ${value}`)));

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
      .pipe(
        Effect.mapError(
          (failure) =>
            new AcpFailed({ detail: harness.failureDetail(failure), code: failure.code }),
        ),
      );

    const read = decodePromptResult(answered);

    if (Option.isNone(read)) {
      return yield* new AcpFailed({ detail: `${name}'s answer to the prompt is unreadable` });
    }

    return {
      stopReason: read.value.stopReason,
      usage: harness.usageOf(answered),
      folded: harness.foldedSteer(answered),
    };
  });

  return {
    ...opened,
    offered: (kind) => optionOf(kind)?.values,
    configurable: configOptions !== undefined,
    choose,
    setModel: (modelId) =>
      child
        .request(ACP.SET_MODEL, { sessionId, modelId }, REQUEST_TIMEOUT.DEFAULT)
        .pipe(
          Effect.mapError(failedAs(harness, `${name} refused the model ${modelId}`)),
          Effect.asVoid,
        ),
    prompt,
    cancel: child.notify(ACP.CANCEL, { sessionId }),
  };
}

const openSession = Effect.fn("agent-runner/acp/openSession")(function* (
  harness: AcpHarness,
  child: JsonRpcChild,
  capabilities: { readonly images: boolean; readonly loads: boolean },
  { cwd, mcpServers, session }: SessionRequest,
) {
  const { name } = harness;
  const { images, loads } = capabilities;
  const opening = { cwd, mcpServers: [...mcpServers] };

  const make = (lost: boolean) =>
    Effect.gen(function* () {
      const result = yield* child
        .request(ACP.SESSION_NEW, opening, REQUEST_TIMEOUT.OPEN)
        .pipe(Effect.mapError(failedAs(harness, `${name} made no session`)));

      const made = decodeSessionOpened(result);

      if (Option.isNone(made)) {
        return yield* new AcpFailed({ detail: `${name}'s session is unreadable` });
      }

      return sessionOf(
        harness,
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
      harness,
      images,
      child,
      { id: session, made: false, lost: false },
      configOptionsOf(loaded.success),
    );
  }

  if (harness.sessionLost(loaded.failure)) {
    yield* Effect.logWarning(`agent-runner: ${name} no longer holds the session`);

    return yield* make(true);
  }

  return yield* failedAs(harness, `${name} could not load the session`)(loaded.failure);
});

const connectAcp = Effect.fn("agent-runner/acp/connect")(function* (
  harness: AcpHarness,
  { approvals, onUpdate, onExit }: AcpListener,
) {
  const { name, command, signIn, permissions } = harness;

  const child = yield* spawnJsonRpc({ name, versioned: true }, command, {
    onNotification: (method, message) => takeNotification(name, onUpdate, method, message),
    onRequest: (request) => {
      if (request.method === ACP.REQUEST_PERMISSION) {
        return answerPermission(approvals, permissions, request.params);
      }

      const answer = harness.answerRequest(request);

      return answer === undefined ? undefined : Effect.succeed(answer);
    },
    onExit: (stderrTail) => onExit(exitedDetailOf(name, stderrTail)),
  }).pipe(Effect.mapError(({ detail }) => new AcpFailed({ detail })));

  const initialized = yield* child
    .request(
      ACP.INITIALIZE,
      { protocolVersion: ACP_PROTOCOL_VERSION, clientCapabilities: {} },
      REQUEST_TIMEOUT.DEFAULT,
    )
    .pipe(Effect.mapError(failedAs(harness, `${name} did not start`)));

  const answered = Option.getOrUndefined(decodeInitialize(initialized));
  const version = answered?.protocolVersion;

  if (version !== ACP_PROTOCOL_VERSION) {
    return yield* new AcpFailed({
      detail: `${name} speaks ACP protocol version ${version ?? "unknown"}, and the runner speaks only version ${ACP_PROTOCOL_VERSION}`,
    });
  }

  if (signIn !== undefined) {
    yield* child
      .request(ACP.AUTHENTICATE, signIn, REQUEST_TIMEOUT.DEFAULT)
      .pipe(Effect.mapError(failedAs(harness, `${name} could not sign in`)));
  }

  const capabilities = {
    images: answered?.agentCapabilities?.promptCapabilities?.image === true,
    loads: answered?.agentCapabilities?.loadSession === true,
  };

  return {
    openSession: (request) => openSession(harness, child, capabilities, request),
  } satisfies AcpAgent;
});

const accepted = Effect.fn("agent-runner/acp/accepted")(function* (
  launch: AcpLaunch,
  lines: readonly string[],
  snapshot: CheckoutSnapshot | undefined,
) {
  for (const uuid of lines) {
    if (launch.accepted.has(uuid)) continue;
    launch.accepted.add(uuid);
    const opening = uuid === lines[0] ? snapshot : undefined;
    yield* launch.context.sink.emit({
      type: RUNNER_EVENT.ACCEPTED,
      uuid,
      ...(opening === undefined ? undefined : { snapshot: opening }),
    });
  }
});

function hear(heard: Heard, update: Schema.Json, now: number) {
  heard.at = now;
  const read = decodeHeardUpdate(update);

  if (Option.isNone(read)) return;
  const { sessionUpdate, toolCallId, kind, content } = read.value;

  const status =
    read.value.status ?? (sessionUpdate === ACP_UPDATE.TOOL_CALL ? UNSAID_CALL_STATUS : undefined);

  if (
    sessionUpdate === ACP_UPDATE.AGENT_MESSAGE_CHUNK ||
    sessionUpdate === ACP_UPDATE.AGENT_THOUGHT_CHUNK
  ) {
    for (const call of heard.calls) if (!heard.commands.has(call)) heard.calls.delete(call);
  }

  if (sessionUpdate === ACP_UPDATE.AGENT_MESSAGE_CHUNK) {
    heard.said += Option.match(decodeChunkText(content), {
      onSome: ({ text }) => text,
      onNone: () => "",
    });
  }

  const isCall =
    sessionUpdate === ACP_UPDATE.TOOL_CALL || sessionUpdate === ACP_UPDATE.TOOL_CALL_UPDATE;

  if (!isCall || toolCallId === undefined) return;

  if (kind === COMMAND_KIND) heard.commands.add(toolCallId);

  if (status === undefined) return;

  if (CALL_UNDER_WAY.has(status)) heard.calls.add(toolCallId);
  else heard.calls.delete(toolCallId);
}

function takeUpdate(seen: Hearing, notification: AcpNotification): Effect.Effect<void> {
  const heard = decodeHeardUpdate(notification.params.update);

  if (!seen.posting) {
    if (Option.isSome(heard) && heard.value.sessionUpdate === ACP_UPDATE.USER_MESSAGE_CHUNK) {
      seen.replayedMember = true;

      const text = Option.match(decodeChunkText(heard.value.content), {
        onSome: (chunk) => chunk.text,
        onNone: () => "",
      });

      if (text.startsWith(INSTRUCTIONS_OPENING)) {
        const current = withInstructions(seen.context.config.instructions ?? "", "");
        seen.replayedInstructions = text.startsWith(current);
      }
    }

    return Effect.void;
  }

  return Effect.gen(function* () {
    if (seen.heard !== undefined)
      hear(seen.heard, notification.params.update, yield* monotonicMillis);
    const { sessionId, update: told } = notification.params;

    yield* seen.context.sink.emit({
      ...notification,
      params: { sessionId, update: yield* seen.rewriteUpdate(told) },
    });
  });
}

function isApplied({ applied, model, effort }: AcpLaunch): boolean {
  return applied !== undefined && applied.model === model && applied.effort === effort;
}

const applyModel = Effect.fn("agent-runner/acp/applyModel")(function* (launch: AcpLaunch) {
  if (isApplied(launch)) return;
  const chosen = { model: launch.model, effort: launch.effort };
  yield* launch.harness.applyModel(launch.session, chosen);
  launch.applied = chosen;
});

const follow = Effect.fn("agent-runner/acp/follow")(function* (
  launch: AcpLaunch,
  prompt: Prompt,
  message: Pick<Outgoing, "text" | "images">,
) {
  const { session, context, signals } = launch;

  const answered = session.prompt(message).pipe(
    Effect.match({
      onSuccess: ({ stopReason, usage, folded }): Signal => ({
        kind: SIGNAL.PROMPT_ENDED,
        prompt,
        stopReason,
        usage,
        error: undefined,
        refused: false,
        folded,
      }),
      onFailure: (failure): Signal => ({
        kind: SIGNAL.PROMPT_ENDED,
        prompt,
        stopReason: undefined,
        usage: undefined,
        error: failure.detail,
        refused: launch.harness.refusedSteer(failure),
        folded: false,
      }),
    }),
    Effect.flatMap((signal) => Effect.andThen(context.trace.settled, Queue.offer(signals, signal))),
  );

  const silent = watchSilence(
    prompt.heard,
    launch.harness.silence.afterMs,
    launch.signals,
    { kind: SIGNAL.PROMPT_SILENT, prompt },
    `the ${launch.harness.name} prompt`,
  );

  yield* context.trace.prompted;
  yield* Effect.forkScoped(Effect.andThen(Effect.forkChild(silent), answered), {
    startImmediately: true,
  });
});

const sendPrompt = Effect.fn("agent-runner/acp/sendPrompt")(function* (
  launch: AcpLaunch,
  messages: readonly Outgoing[],
  compact: boolean,
) {
  const outgoing = merged(messages);
  yield* applyModel(launch);
  const first = outgoing.lines[0];

  const snapshot =
    compact || launch.open || first === undefined ? undefined : yield* launch.snapshot(first);

  if (!compact && !launch.open && launch.opening === undefined) launch.opening = snapshot?.commit;

  if (!compact) launch.open = true;
  yield* accepted(launch, outgoing.lines, snapshot);

  const instructions = launch.instructionsDue ? (launch.context.config.instructions ?? "") : "";

  const text = compact
    ? launch.harness.compactCommand
    : instructions.length > 0
      ? withInstructions(instructions, outgoing.text)
      : outgoing.text;

  launch.instructionsDue = compact;
  launch.conversed = true;
  launch.superseded = undefined;

  const heard: Heard = {
    at: yield* monotonicMillis,
    calls: new Set(),
    commands: new Set(),
    said: "",
  };

  const prompt: Prompt = { heard, compact, steered: undefined, answered: false };
  launch.hearing.heard = prompt.heard;
  launch.state = { kind: LAUNCH_STATE.PROMPT, prompt, stopping: false };
  yield* follow(launch, prompt, { text, images: outgoing.images });
});

const steer = Effect.fn("agent-runner/acp/steer")(function* (
  launch: AcpLaunch,
  running: Prompt,
  outgoing: Outgoing,
) {
  yield* accepted(launch, outgoing.lines, undefined);
  running.heard.said = "";

  const prompt: Prompt = {
    heard: running.heard,
    compact: false,
    steered: { prompt: running, outgoing },
    answered: false,
  };

  launch.state = { kind: LAUNCH_STATE.PROMPT, prompt, stopping: false };
  yield* follow(launch, prompt, outgoing);
});

function steerable(launch: AcpLaunch, running: Prompt, asked: boolean): boolean {
  const unsettledSteer = running.steered !== undefined && !running.steered.prompt.answered;

  const modelStands = isApplied(launch);

  return (
    !asked && !running.compact && !unsettledSteer && modelStands && launch.waiting.length === 0
  );
}

const startCompact = Effect.fn("agent-runner/acp/startCompact")(function* (
  launch: AcpLaunch,
  outgoing: Outgoing,
) {
  if (!launch.conversed) {
    yield* accepted(launch, outgoing.lines, undefined);

    return yield* turnOver(launch);
  }

  yield* sendPrompt(launch, [outgoing], true);

  return undefined;
});

const cancel = Effect.fn("agent-runner/acp/cancel")(function* (launch: AcpLaunch, prompt: Prompt) {
  yield* denyWaiting(launch.approvals, APPROVAL_BY.ABORTED);
  yield* launch.session.cancel;
  yield* awaitCancel(launch.signals, { kind: SIGNAL.CANCEL_UNANSWERED, prompt });
});

const takeMessage = Effect.fn("agent-runner/acp/takeMessage")(function* (
  launch: AcpLaunch,
  line: Extract<InputLine, { type: typeof INPUT_LINE.MESSAGE }>,
) {
  yield* launch.context.trace.taken;
  const asked = (yield* Ref.get(launch.approvals.waiting)).size > 0;
  yield* denyForMessage(launch.approvals, line.content);
  const outgoing = outgoingOf(line.uuid ?? randomUUID(), line.content);

  if (launch.session.lost) {
    const opening = line.uuid === undefined ? undefined : yield* launch.snapshot(line.uuid);
    yield* accepted(launch, outgoing.lines, opening);

    return ended(RUNNER_END.FAILED, launch.harness.sessionLostDetail);
  }

  const { state } = launch;

  if (line.compact === true) {
    if (state.kind === LAUNCH_STATE.IDLE) return yield* startCompact(launch, outgoing);
    const asked = launch.compactNext;
    launch.compactNext = asked === undefined ? outgoing : merged([asked, outgoing]);

    return undefined;
  }

  if (state.kind === LAUNCH_STATE.IDLE) {
    yield* sendPrompt(launch, [outgoing], false);

    return undefined;
  }

  if (!state.stopping && steerable(launch, state.prompt, asked)) {
    yield* steer(launch, state.prompt, outgoing);

    return undefined;
  }

  launch.waiting.push(outgoing);

  return undefined;
});

const takeStop = Effect.fn("agent-runner/acp/takeStop")(function* (
  launch: AcpLaunch,
  line: Extract<InputLine, { type: typeof INPUT_LINE.STOP }>,
) {
  if (line.launch !== undefined && line.launch !== launch.context.config.firstSequence) {
    yield* Effect.logWarning("agent-runner: skipped a stop for another launch");

    return undefined;
  }

  const { state } = launch;

  if (state.kind !== LAUNCH_STATE.PROMPT) return ended(RUNNER_END.STOPPED);
  launch.state = { ...state, stopping: true };
  yield* cancel(launch, state.prompt);

  return undefined;
});

const takeRetire = Effect.fn("agent-runner/acp/takeRetire")(function* (launch: AcpLaunch) {
  const { state } = launch;

  if (state.kind === LAUNCH_STATE.IDLE && state.warm && launch.waiting.length === 0) {
    return ended(RUNNER_END.IDLED);
  }

  yield* Effect.logWarning("agent-runner: skipped a retire for a launch at work");

  return undefined;
});

const takeModel = Effect.fn("agent-runner/acp/takeModel")(function* (
  launch: AcpLaunch,
  line: Extract<InputLine, { type: typeof INPUT_LINE.MODEL }>,
) {
  if (line.model !== undefined) launch.model = line.model;

  if (line.effort === undefined) return;

  if (launch.harness.efforts.includes(line.effort)) launch.effort = line.effort;
  else
    yield* Effect.logWarning(
      `agent-runner: skipped an effort ${launch.harness.name} does not take`,
    );
});

const takeLine = Effect.fn("agent-runner/acp/takeLine")(function* (
  launch: AcpLaunch,
  text: string,
) {
  const line = decodeLine(text);

  if (Option.isNone(line)) {
    yield* Effect.logWarning("agent-runner: skipped a stdin line it could not read");

    return undefined;
  }

  const value = line.value;

  switch (value.type) {
    case INPUT_LINE.MESSAGE:
      return yield* takeMessage(launch, value);
    case INPUT_LINE.STOP:
      return yield* takeStop(launch, value);
    case INPUT_LINE.RETIRE:
      return yield* takeRetire(launch);
    case INPUT_LINE.WARM:
      return undefined;
    case INPUT_LINE.APPROVAL: {
      const { requestId, decision, message } = value;

      if (!(yield* settleAsk(launch.approvals, requestId, decision, APPROVAL_BY.MEMBER, message))) {
        yield* Effect.logWarning("agent-runner: skipped an approval for no waiting call");
      }

      return undefined;
    }

    case INPUT_LINE.MODEL:
      yield* takeModel(launch, value);

      return undefined;
  }
});

const settle = Effect.fn("agent-runner/acp/settle")(function* (launch: AcpLaunch) {
  if (launch.waiting.length > 0) {
    const waiting = launch.waiting;
    launch.waiting = [];
    yield* sendPrompt(launch, waiting, false);

    return undefined;
  }

  launch.open = false;
  const compact = launch.compactNext;

  if (compact !== undefined) {
    launch.compactNext = undefined;

    return yield* startCompact(launch, compact);
  }

  return yield* turnOver(launch);
});

const turnOver = Effect.fn("agent-runner/acp/turnOver")(function* (launch: AcpLaunch) {
  if (launch.context.config.warm !== true || launch.inputClosed) {
    return ended(RUNNER_END.TURN_ENDED);
  }

  launch.state = { kind: LAUNCH_STATE.IDLE, warm: true };
  const files = yield* turnFilesOf(launch);
  yield* launch.context.sink.emit({
    type: RUNNER_EVENT.IDLE,
    ...(files === undefined ? undefined : { files }),
  });

  return undefined;
});

function turnFilesOf(launch: AcpLaunch): Effect.Effect<TurnFilesSummary | undefined> {
  const from = launch.opening;
  launch.opening = undefined;

  return from === undefined ? Effect.succeed(undefined) : launch.filesSince(from);
}

const announceEnded = Effect.fn("agent-runner/acp/announceEnded")(function* (
  launch: AcpLaunch,
  prompt: Prompt,
  stopReason: string | undefined,
  usage: AcpUsage | undefined,
) {
  const superseded = launch.superseded;
  launch.superseded = undefined;
  const reason = stopReason ?? superseded?.stopReason;
  const total = usageAdded(superseded?.usage, usage);

  if (reason === undefined) return;

  yield* launch.context.sink.emit(
    launch.harness.promptEndedMessage({
      sessionId: launch.session.id,
      stopReason: reason,
      usage: total,
      compact: prompt.compact,
    }),
  );
});

const takePromptEnded = Effect.fn("agent-runner/acp/takePromptEnded")(function* (
  launch: AcpLaunch,
  signal: Extract<Signal, { kind: typeof SIGNAL.PROMPT_ENDED }>,
) {
  const { state } = launch;
  const { prompt } = signal;
  prompt.answered = true;

  if (state.kind !== LAUNCH_STATE.PROMPT || state.prompt !== prompt) {
    launch.superseded = {
      stopReason: signal.stopReason,
      usage: usageAdded(launch.superseded?.usage, signal.usage),
    };

    const spentCancel =
      state.kind === LAUNCH_STATE.PROMPT && state.stopping && signal.stopReason === STOP_CANCELED;

    if (spentCancel) yield* launch.session.cancel;

    return undefined;
  }

  const steered = signal.refused || signal.folded ? prompt.steered : undefined;

  if (steered !== undefined) {
    if (signal.refused) {
      launch.waiting.unshift(steered.outgoing);
      yield* denyWaiting(
        launch.approvals,
        APPROVAL_BY.MESSAGE,
        steered.outgoing.text === "" ? undefined : steered.outgoing.text,
      );
    }

    if (!steered.prompt.answered) {
      launch.state = { ...state, prompt: steered.prompt };

      if (state.stopping) {
        yield* awaitCancel(launch.signals, {
          kind: SIGNAL.CANCEL_UNANSWERED,
          prompt: steered.prompt,
        });
      }

      return undefined;
    }
  }

  launch.state = IDLE;
  launch.hearing.heard = undefined;
  const steerOnly = steered !== undefined;
  const stopReason = steerOnly ? launch.superseded?.stopReason : signal.stopReason;
  yield* announceEnded(
    launch,
    prompt,
    steerOnly ? undefined : signal.stopReason,
    steerOnly ? undefined : signal.usage,
  );

  if (state.stopping) {
    const waiting = launch.waiting;
    launch.waiting = [];

    if (waiting.length === 0) return ended(RUNNER_END.STOPPED);
    yield* sendPrompt(launch, waiting, false);

    return undefined;
  }

  const error = steerOnly
    ? undefined
    : (signal.error ??
      (stopReason === STOP_CANCELED ? undefined : launch.harness.errorSaid(prompt.heard.said)));

  yield* launch.harness.afterPrompt(error !== undefined);

  if (error !== undefined) return ended(RUNNER_END.FAILED, error);

  if (stopReason === STOP_CANCELED) {
    return ended(RUNNER_END.FAILED, `${launch.harness.name} canceled the turn`);
  }

  return yield* settle(launch);
});

const USAGE_FIELDS = Struct.keys(AcpUsageSchema.fields);

function usageAdded(
  before: AcpUsage | undefined,
  after: AcpUsage | undefined,
): AcpUsage | undefined {
  if (before === undefined || after === undefined) return after ?? before;

  return Object.fromEntries(
    USAGE_FIELDS.flatMap((field) => {
      const [earlier, later] = [before[field] ?? undefined, after[field] ?? undefined];

      return earlier === undefined && later === undefined
        ? []
        : [[field, (earlier ?? 0) + (later ?? 0)]];
    }),
  );
}

function turnOf(launch: AcpLaunch, prompt: Prompt) {
  const { state } = launch;
  const current = state.kind === LAUNCH_STATE.PROMPT && state.prompt === prompt;

  return { current, stopping: current && state.stopping };
}

function takeSignal(
  launch: AcpLaunch,
  signal: Signal,
): Effect.Effect<LaunchOutcome | undefined, AcpFailed, Scope.Scope> {
  switch (signal.kind) {
    case SIGNAL.LINE:
      return takeLine(launch, signal.text);
    case SIGNAL.INPUT_CLOSED: {
      launch.inputClosed = true;

      const idle =
        launch.state.kind === LAUNCH_STATE.IDLE &&
        launch.waiting.length === 0 &&
        launch.compactNext === undefined;

      return Effect.succeed(idle ? ended(RUNNER_END.INPUT_CLOSED) : undefined);
    }

    case SIGNAL.PROMPT_ENDED:
      return takePromptEnded(launch, signal);
    case SIGNAL.CANCEL_UNANSWERED:
      return Effect.succeed(cancelUnanswered(turnOf(launch, signal.prompt)));
    case SIGNAL.PROMPT_SILENT:
      return Effect.succeed(
        wentSilent(turnOf(launch, signal.prompt), launch.harness.silence.detail),
      );

    case SIGNAL.EXITED:
    case SIGNAL.CUT_OFF:
      return Effect.succeed(ended(RUNNER_END.FAILED, signal.why));
  }
}

const openLaunch = Effect.fn("agent-runner/acp/openLaunch")(function* <R>(
  context: LaunchContext<AcpConfig>,
  approvals: Approvals,
  prepare: Effect.Effect<AcpHarness, AcpFailed, R>,
) {
  const { config } = context;
  const snapshots = yield* CheckoutSnapshots;
  const signals = yield* Queue.unbounded<Signal>();
  const stopped = yield* Deferred.make<string>();
  yield* context.cutOff.pipe(
    Effect.tap((why) => Deferred.succeed(stopped, why)),
    Effect.flatMap((why) => Queue.offer(signals, { kind: SIGNAL.CUT_OFF, why })),
    Effect.forkScoped,
  );

  const failStopped = Effect.flatMap(Deferred.await(stopped), (detail) =>
    Effect.fail(new AcpFailed({ detail })),
  );

  const unlessStopped = Effect.flatMap(Deferred.isDone(stopped), (done) =>
    done ? failStopped : Effect.void,
  );

  const { harness, hearing, session } = yield* context.trace.step(
    RUNNER_SPAN.CLI,
    Effect.gen(function* () {
      const harness = yield* prepare;

      const hearing: Hearing = {
        context,
        rewriteUpdate: harness.rewriteUpdate,
        posting: false,
        replayedMember: false,
        replayedInstructions: false,
        heard: undefined,
      };

      const agent = yield* connectAcp(harness, {
        approvals,
        onUpdate: (notification) => takeUpdate(hearing, notification),
        onExit: (why) =>
          Deferred.succeed(stopped, why).pipe(
            Effect.andThen(Queue.offer(signals, { kind: SIGNAL.EXITED, why })),
          ),
      });

      yield* unlessStopped;

      const session = yield* Effect.raceFirst(
        Effect.tap(
          agent.openSession({
            cwd: config.cwd,
            mcpServers: harness.mcpServers,
            session: config.session,
          }),
          harness.sessionReady,
        ),
        failStopped,
      );

      yield* unlessStopped;

      return { harness, hearing, session };
    }),
  );

  const launch: AcpLaunch = {
    harness,
    hearing,
    context,
    signals,
    session,
    approvals,
    state: { kind: LAUNCH_STATE.IDLE, warm: config.warm === true },
    waiting: [],
    compactNext: undefined,
    superseded: undefined,
    inputClosed: false,
    model: config.model,
    effort: config.effort,
    applied: undefined,
    instructionsDue: session.made || !hearing.replayedInstructions,
    conversed: !session.made && hearing.replayedMember,
    accepted: new Set(),
    open: false,
    snapshot: (lineId) =>
      config.agentId === undefined
        ? Effect.succeed(undefined)
        : snapshots.take(config.cwd, config.agentId, lineId),
    opening: undefined,
    filesSince: (from) => snapshots.summarize(config.cwd, from),
  };

  yield* harness.applyMode(session);
  yield* applyModel(launch);
  hearing.posting = true;

  if (!session.lost) {
    yield* context.sink.emit(
      harness.sessionMessage(session, { model: config.model, effort: config.effort }),
    );
  }

  yield* forwardLines(context, signals);

  return launch;
});

const control = Effect.fn("agent-runner/acp/control")(
  function* (launch: AcpLaunch) {
    return yield* controlLoop({
      signals: launch.signals,
      config: launch.context.config,
      warm: () => launch.state.kind === LAUNCH_STATE.IDLE && launch.state.warm,
      take: (signal: Signal) => takeSignal(launch, signal),
    });
  },
  Effect.catch((error) => Effect.succeed(ended(RUNNER_END.FAILED, error.detail))),
);

function promptAnswered(launch: AcpLaunch, prompt: Prompt): Effect.Effect<void> {
  return Queue.take(launch.signals).pipe(
    Effect.repeat({
      until: (signal) =>
        (signal.kind === SIGNAL.PROMPT_ENDED && signal.prompt === prompt) ||
        signal.kind === SIGNAL.EXITED,
    }),
    Effect.flatMap((signal) =>
      signal.kind === SIGNAL.PROMPT_ENDED
        ? announceEnded(launch, prompt, signal.stopReason, signal.usage)
        : Effect.void,
    ),
  );
}

const closeLaunch = Effect.fn("agent-runner/acp/closeLaunch")(function* (
  launch: AcpLaunch,
  outcome: LaunchOutcome,
) {
  const { state } = launch;

  if (state.kind === LAUNCH_STATE.PROMPT) {
    yield* denyWaiting(launch.approvals, APPROVAL_BY.ENDED);
    yield* launch.session.cancel;
    yield* promptAnswered(launch, state.prompt).pipe(
      Effect.timeoutOption(Duration.millis(RUNNER_CONTROL.ANSWER_MS)),
    );
  }

  const files = yield* turnFilesOf(launch);

  return files === undefined ? outcome : { ...outcome, files };
});

export const runAcp = Effect.fn("agent-runner/runAcp")(function* <R>(
  context: LaunchContext<AcpConfig>,
  prepare: Effect.Effect<AcpHarness, AcpFailed, R>,
) {
  const approvals = yield* openApprovals(context.sink);

  const outcome = yield* Effect.gen(function* () {
    const opened = yield* openLaunch(context, approvals, prepare).pipe(Effect.result);

    if (Result.isFailure(opened)) return ended(RUNNER_END.FAILED, opened.failure.detail);
    const done = yield* control(opened.success);

    return yield* closeLaunch(opened.success, done);
  });

  yield* denyWaiting(approvals, APPROVAL_BY.ENDED);

  return outcome;
});
