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
import { CheckoutSnapshots } from "./checkout-snapshot.js";
import type { EventSink } from "./events.js";
import { exchangeWords, type ForkCall, type ForkExchange, noteForkCall } from "./fork-exchange.js";
import {
  type Approvals,
  denyForMessage,
  denyWaiting,
  holdAsk,
  openApprovals,
  takeApproval,
} from "./harness/approvals.js";
import {
  forwardLines,
  type LineOf,
  LOOP_SIGNAL,
  type MessageQueue,
  messageQueue,
  takeInputLine,
} from "./harness/input-queue.js";
import {
  type JsonRpcChild,
  type JsonRpcCommand,
  type JsonRpcError,
  JsonRpcRequestFailed,
  spawnJsonRpc,
} from "./json-rpc.js";
import type { LaunchContext, LaunchOutcome } from "./launch.js";
import {
  awaitCancel,
  cancelUnanswered,
  controlLoop,
  crashed,
  ended,
  failed,
  INSTRUCTIONS_OPENING,
  type Heard as LoopHeard,
  merged,
  monotonicMillis,
  type Outgoing,
  outgoingOf,
  refused,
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
  checkoutOf,
  type INPUT_LINE,
  type LaunchFailure,
  RUNNER_CONTROL,
  RUNNER_END,
  RUNNER_EVENT,
  RUNNER_FAILURE,
  type RunnerFailure,
  type RunnerMessage,
  type TurnFilesSummary,
} from "./protocol.js";
import { RUNNER_SPAN } from "./trace.js";

const ACP = {
  INITIALIZE: "initialize",
  AUTHENTICATE: "authenticate",
  SESSION_NEW: "session/new",
  SESSION_LOAD: "session/load",
  SESSION_FORK: "session/fork",
  SESSION_CLOSE: "session/close",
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

const CALL_UNDER_WAY: ReadonlySet<string> = new Set(["pending", "in_progress"]);

const COMMAND_KIND = "execute";

const STOP_CANCELED = "cancelled";

const STOP_DONE = "end_turn";

const REQUEST_TIMEOUT = {
  OPEN: Duration.minutes(2),
  DEFAULT: Duration.seconds(30),
} as const;

const AUTH_REQUIRED = -32000;

export class AcpFailed extends Data.TaggedError("AcpFailed")<{
  readonly failure: RunnerFailure;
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

type AcpUsage = typeof AcpUsageSchema.Type;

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

const HeardUpdateSchema = Schema.Struct({
  sessionUpdate: Schema.String,
  messageId: Schema.optionalKey(Schema.NullOr(Schema.String)),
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
const decodeRequestPermission = Schema.decodeUnknownOption(RequestPermissionSchema);
const decodeSessionUpdate = Schema.decodeUnknownOption(SessionUpdateSchema);

interface ConfigOption {
  readonly id: string;
  readonly category: string | undefined;
  readonly currentValue: string;
  readonly values: readonly string[];
}

interface AcpPermissions {
  readonly allowed: (call: AcpToolCall) => boolean;
  readonly allowForAgent: (call: AcpToolCall) => void;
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

export interface AcpContext<Config extends AcpConfig = AcpConfig>
  extends Omit<LaunchContext<Config>, "sink"> {
  readonly sink: Pick<EventSink, "emit">;
}

interface AcpForks {
  readonly metaOf: (settledMessage: string) => Schema.Json;
  readonly made: (forkId: string, parentId: string) => void;
  readonly note: string;
}

interface AcpExchanges {
  readonly read: (sessionId: string) => readonly ForkExchange[];
  readonly keep: (sessionId: string, exchanges: readonly ForkExchange[]) => Effect.Effect<void>;
}

export interface AcpHarness {
  readonly name: string;
  readonly command: JsonRpcCommand;
  readonly authMethod: string | undefined;
  readonly mcpServers: readonly Schema.Json[];
  readonly permissions: AcpPermissions;
  readonly forks: AcpForks | undefined;
  readonly exchanges: AcpExchanges;
  readonly efforts: readonly string[];
  readonly compactCommand: string;
  readonly silence: { readonly afterMs: number; readonly detail: string };
  readonly sessionLostDetail: string;
  readonly sessionReady: () => Effect.Effect<void, AcpFailed>;
  readonly applyMode: (session: AcpSession) => Effect.Effect<void, AcpFailed>;
  readonly applyModel: (session: AcpSession, chosen: AcpModel) => Effect.Effect<void, AcpFailed>;
  readonly rewriteUpdate: (update: Schema.Json) => Effect.Effect<Schema.Json>;
  readonly refusedSteer: (failure: AcpFailed) => boolean;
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
  readonly fork: (meta: Schema.Json) => Effect.Effect<AcpSession, AcpFailed>;
  readonly close: Effect.Effect<void>;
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

interface PromptOutcome {
  readonly stopReason: string | undefined;
  readonly usage: AcpUsage | undefined;
  readonly error: LaunchFailure | undefined;
  readonly refused: boolean;
}

interface ForkPrompt {
  readonly heard: Heard;
  readonly calls: Map<string, ForkCall>;
  readonly outgoing: Outgoing;
  stopping: boolean;
}

interface Fork {
  readonly note: string;
  readonly session: AcpSession;
  readonly thread: string;
  running: ForkPrompt | undefined;
  waiting: Outgoing[];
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
  FORK_ENDED: "fork_ended",
} as const;

type Signal =
  | { readonly kind: typeof SIGNAL.LINE; readonly text: string }
  | { readonly kind: typeof SIGNAL.INPUT_CLOSED }
  | ({ readonly kind: typeof SIGNAL.PROMPT_ENDED; readonly prompt: Prompt } & PromptOutcome)
  | {
      readonly kind: typeof SIGNAL.FORK_ENDED;
      readonly fork: Fork;
      readonly prompt: ForkPrompt;
      readonly outcome: PromptOutcome;
    }
  | { readonly kind: typeof SIGNAL.CANCEL_UNANSWERED; readonly prompt: Prompt }
  | { readonly kind: typeof SIGNAL.PROMPT_SILENT; readonly prompt: Prompt }
  | { readonly kind: typeof SIGNAL.EXITED; readonly why: LaunchFailure }
  | { readonly kind: typeof SIGNAL.CUT_OFF; readonly why: LaunchFailure };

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
  readonly context: AcpContext;
  readonly rewriteUpdate: AcpHarness["rewriteUpdate"];
  posting: boolean;
  replayedMember: boolean;
  replayedInstructions: boolean;
  heard: Heard | undefined;
  sessionId: string | undefined;
  lastMessage: string | undefined;
  readonly forkable: boolean;
  readonly forks: Map<string, Fork>;
}

interface AcpLaunch {
  readonly harness: AcpHarness;
  readonly hearing: Hearing;
  readonly context: AcpContext;
  readonly signals: Queue.Queue<Signal>;
  readonly session: AcpSession;
  readonly approvals: Approvals;
  readonly mainThreads: Set<string>;
  settledMessage: string | undefined;
  forkUsage: AcpUsage | undefined;
  exchanges: readonly ForkExchange[];
  telling: readonly ForkExchange[];
  state: LaunchState;
  readonly queue: MessageQueue<Outgoing>;
  compactNext: Outgoing | undefined;
  superseded: Superseded | undefined;
  inputClosed: boolean;
  model: string;
  effort: string;
  applied: AcpModel | undefined;
  instructionsDue: boolean;
  conversed: boolean;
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
  approvals: Approvals,
  { allowed, allowForAgent }: AcpPermissions,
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

  const asked = {
    requestId: randomUUID(),
    toolUseId: toolCall.toolCallId,
    toolName,
    title: toolCall.title ?? toolName,
    input: toolCall.rawInput ?? {},
  };

  return holdAsk(approvals, asked, (decision: ApprovalDecision, by: ApprovalBy) => ({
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
  name: string,
  onUpdate: AcpListener["onUpdate"],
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
    new AcpFailed({
      failure: failure.code === AUTH_REQUIRED ? RUNNER_FAILURE.REFUSED : failure.failure,
      detail: `${what}: ${failure.detail}`,
      code: failure.code,
    });
}

function sessionOf(
  name: string,
  images: boolean,
  child: JsonRpcChild,
  opening: { readonly cwd: string; readonly mcpServers: Schema.Json[] },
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
        failure: RUNNER_FAILURE.REFUSED,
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
      .pipe(
        Effect.mapError(({ failure, detail, code }) => new AcpFailed({ failure, detail, code })),
      );

    const read = decodePromptResult(answered);

    if (Option.isNone(read)) {
      return yield* new AcpFailed({
        failure: RUNNER_FAILURE.CRASHED,
        detail: `${name}'s answer to the prompt is unreadable`,
      });
    }

    return { stopReason: read.value.stopReason, usage: read.value.usage ?? undefined };
  });

  const fork = Effect.fn("agent-runner/acp/fork")(function* (meta: Schema.Json) {
    const result = yield* child
      .request(ACP.SESSION_FORK, { sessionId, ...opening, _meta: meta }, REQUEST_TIMEOUT.DEFAULT)
      .pipe(Effect.mapError(failedAs(`${name} made no fork`)));

    const made = decodeSessionOpened(result);

    if (Option.isNone(made)) {
      return yield* new AcpFailed({
        failure: RUNNER_FAILURE.CRASHED,
        detail: `${name}'s fork is unreadable`,
      });
    }

    return sessionOf(
      name,
      images,
      child,
      opening,
      { id: made.value.sessionId, made: true, lost: false },
      configOptionsOf(result),
    );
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
    fork,
    close: child
      .request(ACP.SESSION_CLOSE, { sessionId }, REQUEST_TIMEOUT.DEFAULT)
      .pipe(Effect.ignore),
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
        return yield* new AcpFailed({
          failure: RUNNER_FAILURE.CRASHED,
          detail: `${name}'s session is unreadable`,
        });
      }

      return sessionOf(
        name,
        images,
        child,
        opening,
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
      opening,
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

const connectAcp = Effect.fn("agent-runner/acp/connect")(function* (
  { name, command, authMethod, permissions }: AcpHarness,
  { approvals, onUpdate, onExit }: AcpListener,
) {
  const child = yield* spawnJsonRpc({ name, versioned: true }, command, {
    onNotification: (method, message) => takeNotification(name, onUpdate, method, message),
    onRequest: (request) =>
      request.method === ACP.REQUEST_PERMISSION
        ? answerPermission(approvals, permissions, request.params)
        : undefined,
    onExit: (stderrTail) => onExit(exitedDetailOf(name, stderrTail)),
  }).pipe(Effect.mapError(({ failure, detail }) => new AcpFailed({ failure, detail })));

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
      failure: RUNNER_FAILURE.REFUSED,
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

function hear(heard: Heard, update: Schema.Json, now: number) {
  heard.at = now;
  const read = decodeHeardUpdate(update);

  if (Option.isNone(read)) return;
  const { sessionUpdate, toolCallId, kind, status, content } = read.value;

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

  if (status === undefined || status === null) return;

  if (CALL_UNDER_WAY.has(status)) heard.calls.add(toolCallId);
  else heard.calls.delete(toolCallId);
}

function noteLastMessage(seen: Hearing, heard: typeof HeardUpdateSchema.Type) {
  switch (heard.sessionUpdate) {
    case ACP_UPDATE.AGENT_MESSAGE_CHUNK:
      seen.lastMessage = heard.messageId ?? undefined;

      return;
    case ACP_UPDATE.USER_MESSAGE_CHUNK:
    case ACP_UPDATE.TOOL_CALL:
      seen.lastMessage = undefined;
  }
}

const takeForkUpdate = Effect.fnUntraced(function* (
  seen: Hearing,
  fork: Fork,
  { params, ...notification }: AcpNotification,
) {
  if (fork.running !== undefined) hear(fork.running.heard, params.update, yield* monotonicMillis);
  const kind = Option.getOrUndefined(decodeHeardUpdate(params.update))?.sessionUpdate;
  const parent = seen.sessionId;
  const isCall = kind === ACP_UPDATE.TOOL_CALL || kind === ACP_UPDATE.TOOL_CALL_UPDATE;

  if (parent === undefined || !isCall) return;

  if (fork.running !== undefined) noteForkCall(fork.running.calls, params.update);

  yield* seen.context.sink.emit({
    ...notification,
    params: { sessionId: parent, update: yield* seen.rewriteUpdate(params.update) },
  });
});

function takeUpdate(seen: Hearing, notification: AcpNotification): Effect.Effect<void> {
  if (seen.forkable && seen.sessionId !== undefined) {
    const from = notification.params.sessionId;
    const fork = [...seen.forks.values()].find((each) => each.session.id === from);

    if (fork !== undefined) return takeForkUpdate(seen, fork, notification);

    if (from !== seen.sessionId) return Effect.void;
  }

  const heard = decodeHeardUpdate(notification.params.update);

  if (Option.isSome(heard)) noteLastMessage(seen, heard.value);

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

const freshHeard = Effect.map(
  monotonicMillis,
  (at): Heard => ({ at, calls: new Set(), commands: new Set(), said: "" }),
);

function promptOutcome(
  harness: AcpHarness,
  session: AcpSession,
  message: Pick<Outgoing, "text" | "images">,
): Effect.Effect<PromptOutcome> {
  return session.prompt(message).pipe(
    Effect.match({
      onSuccess: ({ stopReason, usage }) => ({
        stopReason,
        usage,
        error: undefined,
        refused: false,
      }),
      onFailure: (failure) => ({
        stopReason: undefined,
        usage: undefined,
        error: failure,
        refused: harness.refusedSteer(failure),
      }),
    }),
  );
}

const follow = Effect.fn("agent-runner/acp/follow")(function* (
  launch: AcpLaunch,
  prompt: Prompt,
  message: Pick<Outgoing, "text" | "images">,
) {
  const { session, context, signals } = launch;

  const answered = promptOutcome(launch.harness, session, message).pipe(
    Effect.flatMap((outcome) =>
      Effect.andThen(
        context.trace.settled,
        Queue.offer(signals, { kind: SIGNAL.PROMPT_ENDED, prompt, ...outcome }),
      ),
    ),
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
  yield* retireForks(launch);
  yield* applyModel(launch);
  const first = outgoing.lines[0];

  const snapshot =
    compact || launch.open || first === undefined ? undefined : yield* launch.snapshot(first);

  if (!compact && !launch.open && launch.opening === undefined) launch.opening = snapshot?.commit;

  if (!compact) launch.open = true;
  yield* launch.queue.accept(outgoing.lines, snapshot);

  const instructions = launch.instructionsDue ? (launch.context.config.instructions ?? "") : "";

  const words = compact ? outgoing.text : withExchanges(launch, outgoing.text);

  const text = compact
    ? launch.harness.compactCommand
    : instructions.length > 0
      ? withInstructions(instructions, words)
      : words;

  launch.instructionsDue = compact;
  launch.conversed = true;
  launch.superseded = undefined;

  launch.settledMessage =
    compact || instructions.length > 0 ? undefined : launch.hearing.lastMessage;
  launch.hearing.lastMessage = undefined;
  const heard = yield* freshHeard;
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
  yield* launch.queue.accept(outgoing.lines, undefined);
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

  return !asked && !running.compact && !unsettledSteer && modelStands && launch.queue.isEmpty();
}

function forksRunning({ hearing }: AcpLaunch): boolean {
  return [...hearing.forks.values()].some((fork) => fork.running !== undefined);
}

function exchangeOf(fork: Fork, prompt: ForkPrompt, finished: boolean): ForkExchange {
  return {
    thread: fork.thread,
    message: prompt.outgoing.text,
    said: prompt.heard.said,
    calls: [...prompt.calls.values()],
    finished,
  };
}

const keepExchanges = Effect.fn("agent-runner/acp/keepExchanges")(function* (launch: AcpLaunch) {
  const underWay = [...launch.hearing.forks.values()].flatMap((fork) =>
    fork.running === undefined ? [] : [exchangeOf(fork, fork.running, false)],
  );

  yield* launch.harness.exchanges.keep(launch.session.id, [
    ...launch.telling,
    ...launch.exchanges,
    ...underWay,
  ]);
});

function withExchanges(launch: AcpLaunch, text: string): string {
  launch.telling = [...launch.telling, ...launch.exchanges];
  launch.exchanges = [];

  for (const { thread } of launch.telling) {
    if (!launch.hearing.forks.has(thread)) launch.mainThreads.add(thread);
  }

  return [text, ...launch.telling.map(exchangeWords)].join("\n\n");
}

const exchangesTold = Effect.fn("agent-runner/acp/exchangesTold")(function* (launch: AcpLaunch) {
  if (launch.telling.length === 0) return;
  launch.telling = [];
  yield* keepExchanges(launch);
});

const promptFork = Effect.fn("agent-runner/acp/promptFork")(function* (
  launch: AcpLaunch,
  fork: Fork,
  outgoing: Outgoing,
) {
  yield* launch.queue.accept(outgoing.lines, undefined);

  const prompt: ForkPrompt = {
    heard: yield* freshHeard,
    calls: new Map(),
    outgoing,
    stopping: false,
  };

  fork.running = prompt;
  yield* keepExchanges(launch);

  const ended = (outcome: PromptOutcome): Signal => ({
    kind: SIGNAL.FORK_ENDED,
    fork,
    prompt,
    outcome,
  });

  const { name, silence } = launch.harness;

  const silent = watchSilence(
    prompt.heard,
    silence.afterMs,
    launch.signals,
    ended({
      stopReason: undefined,
      usage: undefined,
      error: { failure: RUNNER_FAILURE.CRASHED, detail: silence.detail },
      refused: false,
    }),
    `a forked ${name} prompt`,
  );

  const answered = promptOutcome(launch.harness, fork.session, {
    text: `${outgoing.text}\n\n${fork.note}`,
    images: outgoing.images,
  }).pipe(Effect.flatMap((outcome) => Queue.offer(launch.signals, ended(outcome))));

  yield* Effect.forkScoped(Effect.andThen(Effect.forkChild(silent), answered), {
    startImmediately: true,
  });
});

const openFork = Effect.fn("agent-runner/acp/openFork")(function* (
  launch: AcpLaunch,
  forks: AcpForks,
  thread: string,
) {
  const { settledMessage, session } = launch;

  if (settledMessage === undefined) return undefined;
  const made = yield* session.fork(forks.metaOf(settledMessage)).pipe(Effect.result);

  if (Result.isFailure(made)) {
    yield* Effect.logWarning(
      `agent-runner: ${made.failure.detail}, so the message joins the running turn`,
    );

    return undefined;
  }

  const fork: Fork = {
    note: forks.note,
    session: made.success,
    thread,
    running: undefined,
    waiting: [],
  };

  forks.made(fork.session.id, session.id);
  launch.hearing.forks.set(thread, fork);

  return fork;
});

const takenByFork = Effect.fn("agent-runner/acp/takenByFork")(function* (
  launch: AcpLaunch,
  thread: string | undefined,
  outgoing: Outgoing,
) {
  const { state } = launch;
  const { forks } = launch.harness;

  if (forks === undefined || thread === undefined || launch.mainThreads.has(thread)) return false;

  if (state.kind === LAUNCH_STATE.PROMPT && (state.stopping || state.prompt.compact)) return false;
  const standing = launch.hearing.forks.get(thread);

  if (standing?.running !== undefined) {
    standing.waiting.push(outgoing);

    return true;
  }

  if (state.kind === LAUNCH_STATE.IDLE) return false;
  const fork = standing ?? (yield* openFork(launch, forks, thread));

  if (fork === undefined) return false;
  yield* promptFork(launch, fork, outgoing);

  return true;
});

const closeFork = Effect.fn("agent-runner/acp/closeFork")(function* (
  launch: AcpLaunch,
  fork: Fork,
) {
  launch.hearing.forks.delete(fork.thread);
  launch.mainThreads.add(fork.thread);
  yield* Effect.forkScoped(fork.session.close);
});

const retireForks = Effect.fn("agent-runner/acp/retireForks")(function* (launch: AcpLaunch) {
  const settled = [...launch.hearing.forks.values()].filter((fork) => fork.running === undefined);
  yield* Effect.forEach(settled, (fork) => closeFork(launch, fork), { discard: true });
});

const cancelForks = Effect.fn("agent-runner/acp/cancelForks")(function* (launch: AcpLaunch) {
  for (const fork of launch.hearing.forks.values()) {
    if (fork.waiting.length > 0) launch.mainThreads.add(fork.thread);

    for (const outgoing of fork.waiting) launch.queue.hold(outgoing);
    fork.waiting = [];

    if (fork.running !== undefined) {
      fork.running.stopping = true;
      yield* fork.session.cancel;
    }
  }
});

const handToMain = Effect.fn("agent-runner/acp/handToMain")(function* (
  launch: AcpLaunch,
  outgoing: Outgoing,
  asked: boolean,
) {
  const { state } = launch;

  if (state.kind === LAUNCH_STATE.IDLE) return yield* sendPrompt(launch, [outgoing], false);

  if (!state.stopping && steerable(launch, state.prompt, asked)) {
    return yield* steer(launch, state.prompt, outgoing);
  }

  launch.queue.hold(outgoing);

  return undefined;
});

function canceledUnasked({ harness }: AcpLaunch, { stopping }: ForkPrompt): string | undefined {
  return stopping ? undefined : `${harness.name} canceled the turn`;
}

const takeForkEnded = Effect.fn("agent-runner/acp/takeForkEnded")(function* (
  launch: AcpLaunch,
  { fork, prompt, outcome }: Extract<Signal, { kind: typeof SIGNAL.FORK_ENDED }>,
) {
  if (fork.running !== prompt) return undefined;
  fork.running = undefined;
  launch.forkUsage = usageAdded(launch.forkUsage, outcome.usage);
  yield* Effect.logInfo(
    `agent-runner: a fork read ${outcome.usage?.cachedReadTokens ?? 0} cached and ${outcome.usage?.inputTokens ?? 0} uncached input tokens`,
  );
  const waiting = fork.waiting;
  fork.waiting = [];

  const error =
    outcome.error ??
    (outcome.stopReason === STOP_CANCELED
      ? canceledUnasked(launch, prompt)
      : launch.harness.errorSaid(prompt.heard.said));

  if (error !== undefined) {
    yield* Effect.logWarning(
      "agent-runner: a fork failed, so its message goes to the main session",
    );
    yield* fork.session.cancel;
    yield* closeFork(launch, fork);
    const handed = merged([prompt.outgoing, ...waiting]);
    const cutOff = exchangeOf(fork, prompt, false);
    const { state } = launch;

    if (
      state.kind === LAUNCH_STATE.PROMPT &&
      !state.stopping &&
      steerable(launch, state.prompt, false)
    ) {
      launch.telling = [...launch.telling, cutOff];
      yield* keepExchanges(launch);
      const text = `${handed.text}\n\n${exchangeWords(cutOff)}`;
      yield* steer(launch, state.prompt, { ...handed, text });
    } else {
      launch.exchanges = [...launch.exchanges, cutOff];
      yield* keepExchanges(launch);
      yield* handToMain(launch, handed, false);
    }

    return undefined;
  }

  launch.exchanges = [
    ...launch.exchanges,
    exchangeOf(fork, prompt, outcome.stopReason !== STOP_CANCELED),
  ];
  yield* keepExchanges(launch);

  if (waiting.length > 0) {
    yield* promptFork(launch, fork, merged(waiting));

    return undefined;
  }

  const mainDone = launch.state.kind === LAUNCH_STATE.IDLE && !launch.state.warm;

  return mainDone && !forksRunning(launch) ? yield* settle(launch) : undefined;
});

const startCompact = Effect.fn("agent-runner/acp/startCompact")(function* (
  launch: AcpLaunch,
  outgoing: Outgoing,
) {
  if (!launch.conversed) {
    yield* launch.queue.accept(outgoing.lines, undefined);

    return yield* turnOver(launch);
  }

  yield* sendPrompt(launch, [outgoing], true);

  return undefined;
});

const cancel = Effect.fn("agent-runner/acp/cancel")(function* (launch: AcpLaunch, prompt: Prompt) {
  yield* denyWaiting(launch.approvals, APPROVAL_BY.ABORTED);
  yield* cancelForks(launch);
  yield* launch.session.cancel;
  yield* awaitCancel(launch.signals, { kind: SIGNAL.CANCEL_UNANSWERED, prompt });
});

const takeMessage = Effect.fn("agent-runner/acp/takeMessage")(function* (
  launch: AcpLaunch,
  line: LineOf<typeof INPUT_LINE.MESSAGE>,
) {
  yield* launch.context.trace.taken;
  const outgoing = outgoingOf(line.uuid ?? randomUUID(), line.content);

  if (line.compact !== true && (yield* takenByFork(launch, line.thread, outgoing))) {
    return undefined;
  }

  const asked = (yield* Ref.get(launch.approvals.waiting)).size > 0;
  yield* denyForMessage(launch.approvals, line.content);

  if (launch.session.lost) {
    const opening = line.uuid === undefined ? undefined : yield* launch.snapshot(line.uuid);
    yield* launch.queue.accept(outgoing.lines, opening);

    return refused(launch.harness.sessionLostDetail);
  }

  const { state } = launch;

  if (line.compact === true) {
    if (state.kind === LAUNCH_STATE.IDLE && !forksRunning(launch)) {
      return yield* startCompact(launch, outgoing);
    }

    const asked = launch.compactNext;
    launch.compactNext = asked === undefined ? outgoing : merged([asked, outgoing]);

    return undefined;
  }

  if (line.thread !== undefined) launch.mainThreads.add(line.thread);
  yield* handToMain(launch, outgoing, asked);

  return undefined;
});

const takeStop = Effect.fn("agent-runner/acp/takeStop")(function* (launch: AcpLaunch) {
  const { state } = launch;

  if (state.kind !== LAUNCH_STATE.PROMPT) {
    yield* cancelForks(launch);

    return launch.queue.isEmpty() ? ended(RUNNER_END.STOPPED) : yield* settle(launch);
  }

  launch.state = { ...state, stopping: true };
  yield* cancel(launch, state.prompt);

  return undefined;
});

const takeModel = Effect.fn("agent-runner/acp/takeModel")(function* (
  launch: AcpLaunch,
  line: LineOf<typeof INPUT_LINE.MODEL>,
) {
  if (line.model !== undefined) launch.model = line.model;

  if (line.effort === undefined) return;

  if (launch.harness.efforts.includes(line.effort)) launch.effort = line.effort;
  else
    yield* Effect.logWarning(
      `agent-runner: skipped an effort ${launch.harness.name} does not take`,
    );
});

function isWarm({ state }: AcpLaunch): boolean {
  return state.kind === LAUNCH_STATE.IDLE && state.warm;
}

function takeLine(launch: AcpLaunch, text: string) {
  return takeInputLine<LaunchOutcome, AcpFailed, Scope.Scope>(text, {
    firstSequence: launch.context.config.firstSequence,
    message: (line) => takeMessage(launch, line),
    stop: takeStop(launch),
    retire: Effect.succeed(
      isWarm(launch) && launch.queue.isEmpty() ? ended(RUNNER_END.IDLED) : undefined,
    ),
    warm: Effect.void,
    approval: (line) => takeApproval(launch.approvals, line),
    model: (line) => takeModel(launch, line),
  });
}

const settle = Effect.fn("agent-runner/acp/settle")(function* (launch: AcpLaunch) {
  if (!launch.queue.isEmpty()) {
    yield* sendPrompt(launch, launch.queue.takeAll(), false);

    return undefined;
  }

  if (forksRunning(launch)) return undefined;

  if (launch.forkUsage !== undefined) yield* sayEnded(launch, STOP_DONE, undefined, false);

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

  yield* retireForks(launch);
  launch.mainThreads.clear();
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

const sayEnded = Effect.fn("agent-runner/acp/sayEnded")(function* (
  launch: AcpLaunch,
  stopReason: string,
  own: AcpUsage | undefined,
  compact: boolean,
) {
  const usage = usageAdded(own, launch.forkUsage);
  launch.forkUsage = undefined;

  yield* launch.context.sink.emit(
    launch.harness.promptEndedMessage({
      sessionId: launch.session.id,
      stopReason,
      usage,
      compact,
    }),
  );
});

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

  yield* sayEnded(launch, reason, total, prompt.compact);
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

    return undefined;
  }

  const { steered } = prompt;
  const refusedSteer = signal.refused && steered !== undefined;

  if (refusedSteer) {
    launch.queue.holdFirst(steered.outgoing);
    yield* denyWaiting(
      launch.approvals,
      APPROVAL_BY.MESSAGE,
      steered.outgoing.text === "" ? undefined : steered.outgoing.text,
    );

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
  const stopReason = refusedSteer ? launch.superseded?.stopReason : signal.stopReason;
  yield* announceEnded(
    launch,
    prompt,
    refusedSteer ? undefined : signal.stopReason,
    refusedSteer ? undefined : signal.usage,
  );

  const said =
    refusedSteer || stopReason === STOP_CANCELED
      ? undefined
      : launch.harness.errorSaid(prompt.heard.said);

  const error = refusedSteer ? undefined : signal.error;

  if (error === undefined && said === undefined && !prompt.compact) yield* exchangesTold(launch);

  if (state.stopping) {
    const waiting = launch.queue.takeAll();

    if (waiting.length === 0) return ended(RUNNER_END.STOPPED);
    yield* sendPrompt(launch, waiting, false);

    return undefined;
  }

  yield* launch.harness.afterPrompt(error !== undefined || said !== undefined);

  if (error !== undefined) return failed(error);

  if (said !== undefined) return crashed(said);

  if (stopReason === STOP_CANCELED) {
    return crashed(`${launch.harness.name} canceled the turn`);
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
        launch.queue.isEmpty() &&
        launch.compactNext === undefined &&
        !forksRunning(launch);

      return Effect.succeed(idle ? ended(RUNNER_END.INPUT_CLOSED) : undefined);
    }

    case SIGNAL.PROMPT_ENDED:
      return takePromptEnded(launch, signal);
    case SIGNAL.FORK_ENDED:
      return takeForkEnded(launch, signal);
    case SIGNAL.CANCEL_UNANSWERED:
      return Effect.succeed(cancelUnanswered(turnOf(launch, signal.prompt)));
    case SIGNAL.PROMPT_SILENT:
      return Effect.succeed(
        wentSilent(turnOf(launch, signal.prompt), launch.harness.silence.detail),
      );

    case SIGNAL.EXITED:
    case SIGNAL.CUT_OFF:
      return Effect.succeed(failed(signal.why));
  }
}

const openLaunch = Effect.fn("agent-runner/acp/openLaunch")(function* <R>(
  context: AcpContext,
  approvals: Approvals,
  prepare: Effect.Effect<AcpHarness, AcpFailed, R>,
) {
  const { config } = context;
  const snapshots = yield* CheckoutSnapshots;
  const signals = yield* Queue.unbounded<Signal>();
  const stopped = yield* Deferred.make<LaunchFailure>();
  yield* context.cutOff.pipe(
    Effect.tap((why) => Deferred.succeed(stopped, why)),
    Effect.flatMap((why) => Queue.offer(signals, { kind: SIGNAL.CUT_OFF, why })),
    Effect.forkScoped,
  );

  const failStopped = Effect.flatMap(Deferred.await(stopped), (why) =>
    Effect.fail(new AcpFailed(why)),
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
        sessionId: undefined,
        lastMessage: undefined,
        forkable: harness.forks !== undefined,
        forks: new Map(),
      };

      const agent = yield* connectAcp(harness, {
        approvals,
        onUpdate: (notification) => takeUpdate(hearing, notification),
        onExit: (detail) => {
          const why = { failure: RUNNER_FAILURE.CRASHED, detail };

          return Deferred.succeed(stopped, why).pipe(
            Effect.andThen(Queue.offer(signals, { kind: SIGNAL.EXITED, why })),
          );
        },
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

  hearing.sessionId = session.id;

  const launch: AcpLaunch = {
    harness,
    hearing,
    context,
    signals,
    session,
    approvals,
    mainThreads: new Set(),
    settledMessage: undefined,
    forkUsage: undefined,
    exchanges: harness.exchanges.read(session.id),
    telling: [],
    state: { kind: LAUNCH_STATE.IDLE, warm: config.warm === true },
    queue: messageQueue(context.sink),
    compactNext: undefined,
    superseded: undefined,
    inputClosed: false,
    model: config.model,
    effort: config.effort,
    applied: undefined,
    instructionsDue: session.made || !hearing.replayedInstructions,
    conversed: !session.made && hearing.replayedMember,
    open: false,
    snapshot: (lineId) =>
      config.agentId === undefined
        ? Effect.succeed(undefined)
        : snapshots.take(checkoutOf(config), config.agentId, lineId),
    opening: undefined,
    filesSince: (from) => snapshots.summarize(checkoutOf(config), from),
  };

  yield* harness.applyMode(session);
  yield* applyModel(launch);
  hearing.posting = true;

  if (!session.lost) {
    yield* context.sink.emit(
      harness.sessionMessage(session, { model: config.model, effort: config.effort }),
    );
  }

  yield* forwardLines(context.lines, signals);

  return launch;
});

const control = Effect.fn("agent-runner/acp/control")(
  function* (launch: AcpLaunch) {
    return yield* controlLoop({
      signals: launch.signals,
      config: launch.context.config,
      warm: () => isWarm(launch),
      take: (signal: Signal) => takeSignal(launch, signal),
    });
  },
  Effect.catch((error) => Effect.succeed(failed(error))),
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
  yield* keepExchanges(launch);
  yield* cancelForks(launch);

  if (state.kind === LAUNCH_STATE.PROMPT) {
    yield* denyWaiting(launch.approvals, APPROVAL_BY.ENDED);
    yield* launch.session.cancel;
    yield* promptAnswered(launch, state.prompt).pipe(
      Effect.timeoutOption(Duration.millis(RUNNER_CONTROL.ANSWER_MS)),
    );
  }

  if (launch.forkUsage !== undefined) yield* sayEnded(launch, STOP_CANCELED, undefined, false);

  const files = yield* turnFilesOf(launch);

  return files === undefined ? outcome : { ...outcome, files };
});

export const runAcp = Effect.fn("agent-runner/runAcp")(function* <R>(
  context: AcpContext,
  prepare: Effect.Effect<AcpHarness, AcpFailed, R>,
) {
  const approvals = yield* openApprovals(context.sink);

  const outcome = yield* Effect.gen(function* () {
    const opened = yield* openLaunch(context, approvals, prepare).pipe(Effect.result);

    if (Result.isFailure(opened)) return failed(opened.failure);
    const done = yield* control(opened.success);

    return yield* closeLaunch(opened.success, done);
  });

  yield* denyWaiting(approvals, APPROVAL_BY.ENDED);

  return outcome;
});
