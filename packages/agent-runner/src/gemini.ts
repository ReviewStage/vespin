import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  Clock,
  Data,
  Duration,
  Effect,
  Option,
  Queue,
  Redacted,
  Result,
  Schema,
  type Scope,
  Stream,
} from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { type AcpAgent, AcpRequestFailed, spawnAcpAgent } from "./acp.js";
import { agyInstallScript } from "./agy-install.js";
import { AGY_RELAY_BEARER, agyToolPlanFor, agyTrimNoteOf, writeAgyMcpConfig } from "./agy-mcp.js";
import {
  type Approvals,
  cutInput,
  denyForMessage,
  denyWaiting,
  holdAsk,
  openApprovals,
  settleAsk,
} from "./approvals.js";
import { CheckoutSnapshots } from "./checkout-snapshot.js";
import {
  AgyToolCallSchema,
  kindOf,
  PERMISSION_ANSWER,
  type PermissionRules,
  permissionAnswer,
  subjectOf,
} from "./gemini-permissions.js";
import {
  type LaunchContext,
  type LaunchOutcome,
  runsOnHost,
  toolEnvOf,
  withheldExcept,
} from "./launch.js";
import { mcpServersOf } from "./mcp-servers.js";
import { AGY_FOLDER } from "./pins.js";
import {
  APPROVAL_BY,
  APPROVAL_DECISION,
  type ApprovalBy,
  type ApprovalDecision,
  type CheckoutSnapshot,
  type ContentBlock,
  GEMINI_CLOUD_ONLY_DETAIL,
  GEMINI_EFFORT,
  GEMINI_EVENT,
  GEMINI_PLAN_SIGNED_OUT_DETAIL,
  GEMINI_SESSION_LOST_DETAIL,
  GEMINI_SESSION_UPDATE,
  GEMINI_SILENT_DETAIL,
  GEMINI_TOOLS_MISSING_DETAIL,
  GEMINI_UNANSWERED,
  type GeminiConfig,
  type GeminiEffort,
  type GeminiNotification,
  INPUT_LINE,
  type InputLine,
  InputLineSchema,
  MCP_SERVER,
  PERMISSION_MODE,
  RUNNER_CONTROL,
  RUNNER_END,
  RUNNER_ENV,
  RUNNER_EVENT,
  RUNNER_WARM,
  type RunnerApprovalRequested,
  type RunnerEnd,
  type TurnFilesSummary,
} from "./protocol.js";
import { RUNNER_SPAN } from "./trace.js";

const decodeLine = Schema.decodeUnknownOption(Schema.fromJsonString(InputLineSchema));

const ACP = {
  INITIALIZE: "initialize",
  SESSION_NEW: "session/new",
  SESSION_LOAD: "session/load",
  SET_CONFIG_OPTION: "session/set_config_option",
  SET_MODEL: "session/set_model",
  PROMPT: "session/prompt",
  CANCEL: "session/cancel",
  REQUEST_PERMISSION: "session/request_permission",
} as const;

const ACP_PROTOCOL_VERSION = 1;

/**
 * The categories ACP reserves for a session's pickers, which agy answers
 * as `configOptions` on `session/new` and `session/load`. An option is read
 * by its category, or by its id where it names none.
 */
const CONFIG_OPTION = {
  MODEL: "model",
  THOUGHT_LEVEL: "thought_level",
  MODE: "mode",
} as const;

type ConfigOptionKind = (typeof CONFIG_OPTION)[keyof typeof CONFIG_OPTION];

/**
 * agy's mode that asks before edits and commands, so every tool call
 * reaches `session/request_permission` and our own rules
 * (`gemini-permissions.ts`) decide it, in Ask, Auto, and Full access alike.
 * Note that we never take its `accept-edits` or `auto`, because agy would
 * then approve calls without asking us.
 */
const ASKING_MODE = "default";

const SESSION_NOT_FOUND = -32002;

const UPDATE = {
  USER_MESSAGE_CHUNK: "user_message_chunk",
  AGENT_MESSAGE_CHUNK: "agent_message_chunk",
  AGENT_THOUGHT_CHUNK: "agent_thought_chunk",
  TOOL_CALL: "tool_call",
  TOOL_CALL_UPDATE: "tool_call_update",
} as const;

const CALL_UNDER_WAY: ReadonlySet<string> = new Set(["pending", "in_progress"]);

const STOP_CANCELED = "cancelled";

/**
 * How agy writes an error in the agent's place before it ends the prompt as
 * if the agent had answered: one line, `"\n⚠ %s\n"`, whatever went wrong (a
 * provider's quota refusal, a model it could not reach), which the model's
 * own words never open with.
 */
const AGY_ERROR = /^\n⚠ [^\n]+\n?$/u;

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

/** ACP's option kinds for each answer, the one-time kind first. */
const OPTION_KINDS_OF: Record<OptionChoice, readonly OptionKind[]> = {
  [OPTION_CHOICE.ALLOW]: [OPTION_KIND.ALLOW_ONCE, OPTION_KIND.ALLOW_ALWAYS],
  [OPTION_CHOICE.REJECT]: [OPTION_KIND.REJECT_ONCE, OPTION_KIND.REJECT_ALWAYS],
};

const CANCELED_OUTCOME = { outcome: { outcome: "cancelled" } } as const;

const COMPACT_COMMAND = "/compact";

// Note that the log stays on disk and is never surfaced in a trace or a failure
// detail, because agy's log may carry a key or token and nothing here can prove it does not.
const AGY_LOG_FILE = `${AGY_FOLDER.IN_HOME}/vespin-acp.log`;

function agyArgs(home: string): readonly string[] {
  return ["acp", "--disable-telemetry", "--log-file", join(home, AGY_LOG_FILE)];
}

const AGY_ENV = { AGY_CLI_DISABLE_AUTO_UPDATE: "true" } as const;

/** How agy runs our MCP relays: this runner's own bundle under the Node that runs it (`agy-mcp.ts`). */
const AGY_RELAY = { command: process.execPath, script: process.argv[1] ?? "" } as const;

const REQUEST_TIMEOUT = {
  OPEN: Duration.minutes(2),
  DEFAULT: Duration.seconds(30),
} as const;

const INSTALL_TIMEOUT = Duration.minutes(5);

const SETTINGS = { FOLDER: AGY_FOLDER.IN_HOME, FILE: "settings.json" } as const;

const GEMINI_LOGIN = { API_KEY: "api_key", PLAN: "plan" } as const;

type GeminiLogin = (typeof GEMINI_LOGIN)[keyof typeof GEMINI_LOGIN];

type Login =
  | { readonly kind: typeof GEMINI_LOGIN.API_KEY; readonly apiKey: string }
  | { readonly kind: typeof GEMINI_LOGIN.PLAN };

const PROVIDER_SETTING = "modelProvider";

const LOGIN_SETTINGS: Record<GeminiLogin, Record<string, string>> = {
  [GEMINI_LOGIN.API_KEY]: { [PROVIDER_SETTING]: "gemini" },
  [GEMINI_LOGIN.PLAN]: {},
};

const PLAN_SIGNED_OUT = /Authentication required|invalid_grant|Token has been expired or revoked/i;

const PLAN_AGY_ENV = { AGY_CLI_FORCE_FILE_TOKEN_STORAGE: "true" } as const;

const BASH_ENV = "BASH_ENV";

const NO_KEY = "no Gemini API key was handed to the launch";

const NO_HOME = "the launch's environment names no HOME for agy";

class GeminiFailed extends Data.TaggedError("GeminiFailed")<{ readonly detail: string }> {}

function detailOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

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

const PromptResultSchema = Schema.Struct({
  stopReason: Schema.String,
  usage: Schema.optionalKey(Schema.Json),
});

const RequestPermissionSchema = Schema.Struct({
  toolCall: AgyToolCallSchema,
  options: Schema.Array(Schema.Struct({ optionId: Schema.String, kind: Schema.String })),
});

const SessionUpdateSchema = Schema.Struct({
  jsonrpc: Schema.optionalKey(Schema.Literal("2.0")),
  method: Schema.Literal(GEMINI_SESSION_UPDATE),
  params: Schema.Struct({ sessionId: Schema.String, update: Schema.Json }),
});

const HeardUpdateSchema = Schema.Struct({
  sessionUpdate: Schema.String,
  toolCallId: Schema.optionalKey(Schema.String),
  status: Schema.optionalKey(Schema.NullOr(Schema.String)),
  content: Schema.optionalKey(Schema.Struct({ text: Schema.optionalKey(Schema.String) })),
});

const decodeSettings = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.Json)),
);

const decodeInitialize = Schema.decodeUnknownOption(InitializeResultSchema);
const decodeSessionOpened = Schema.decodeUnknownOption(SessionOpenedSchema);
const decodeSessionConfig = Schema.decodeUnknownOption(SessionConfigSchema);
const decodeConfigOption = Schema.decodeUnknownOption(ConfigOptionSchema);
const decodePromptResult = Schema.decodeUnknownOption(PromptResultSchema);
const decodeRequestPermission = Schema.decodeUnknownOption(RequestPermissionSchema);
const decodeSessionUpdate = Schema.decodeUnknownOption(SessionUpdateSchema);
const decodeHeardUpdate = Schema.decodeUnknownOption(HeardUpdateSchema);

/** One of agy's session pickers, its values flattened out of any groups. */
interface ConfigOption {
  readonly id: string;
  readonly category: string | undefined;
  readonly currentValue: string;
  readonly values: readonly string[];
}

interface Heard {
  at: number;
  readonly calls: Set<string>;
  /** The agent's words in this prompt so far, read for agy's own executor error. */
  said: string;
}

interface Prompt {
  readonly heard: Heard;
  readonly compact: boolean;
}

const SIGNAL = {
  LINE: "line",
  INPUT_CLOSED: "input_closed",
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
      readonly error: string | undefined;
    }
  | { readonly kind: typeof SIGNAL.CANCEL_UNANSWERED; readonly prompt: Prompt }
  | { readonly kind: typeof SIGNAL.PROMPT_SILENT; readonly prompt: Prompt }
  | { readonly kind: typeof SIGNAL.EXITED; readonly stderrTail: string }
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

interface Outgoing {
  readonly lines: readonly string[];
  readonly text: string;
  readonly images: readonly { readonly data: string; readonly mimeType: string }[];
}

interface Seen {
  readonly context: LaunchContext<GeminiConfig>;
  readonly signals: Queue.Queue<Signal>;
  readonly approvals: Approvals;
  readonly rules: PermissionRules;
  readonly allowedForAgent: Map<string, Set<string>>;
  posting: boolean;
  replayedMember: boolean;
  heard: Heard | undefined;
}

interface GeminiLaunch {
  readonly seen: Seen;
  readonly context: LaunchContext<GeminiConfig>;
  readonly signals: Queue.Queue<Signal>;
  readonly agent: AcpAgent;
  readonly approvals: Approvals;
  readonly sessionId: string;
  readonly lost: boolean;
  readonly images: boolean;
  state: LaunchState;
  waiting: Outgoing[];
  compactNext: Outgoing | undefined;
  inputClosed: boolean;
  model: string;
  effort: GeminiEffort;
  modelId: string;
  /** agy's session pickers as it last answered them; none where it offers none. */
  configOptions: readonly ConfigOption[] | undefined;
  /** What of its integrations agy does not hold this launch (`agyTrimNoteOf`), told with the launch's first prompt, its instructions or not. */
  readonly toolNote: string | undefined;
  toolNoteDue: boolean;
  instructionsDue: boolean;
  conversed: boolean;
  readonly accepted: Set<string>;
  open: boolean;
  readonly snapshot: (lineId: string) => Effect.Effect<CheckoutSnapshot | undefined>;
  opening: string | undefined;
  readonly filesSince: (from: string) => Effect.Effect<TurnFilesSummary | undefined>;
}

function ended(end: RunnerEnd, failure = ""): LaunchOutcome {
  return { end, failure };
}

function modelIdOf(model: string, effort: GeminiEffort): string {
  return `${model}-${effort}`;
}

/**
 * The pickers a session answer lists, skipping one it cannot read (a kind
 * ACP adds later); none where agy lists no `configOptions` at all.
 */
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

function configOptionOf(
  options: readonly ConfigOption[] | undefined,
  kind: ConfigOptionKind,
): ConfigOption | undefined {
  return options?.find((option) => (option.category ?? option.id) === kind);
}

/**
 * The thinking level agy offers for an effort: the effort itself where the
 * model takes it, else the nearest below it (Carbon at `xhigh` thinks at
 * `high`), so a saved effort a model lacks never fails the launch.
 */
function thinkingLevelOf(effort: GeminiEffort, offered: readonly string[]): string {
  const efforts: readonly string[] = Object.values(GEMINI_EFFORT);
  const below = efforts.slice(0, efforts.indexOf(effort) + 1).reverse();

  return below.find((level) => offered.includes(level)) ?? effort;
}

function isGeminiEffort(effort: string): effort is GeminiEffort {
  return Object.values<string>(GEMINI_EFFORT).includes(effort);
}

const monotonicMillis = Effect.map(Clock.monotonicTimeNanos, (nanos) => Number(nanos / 1_000_000n));

function outgoingOf(lineId: string, content: readonly ContentBlock[]): Outgoing {
  return {
    lines: [lineId],
    text: content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n\n"),
    images: content.flatMap((block) =>
      block.type === "image"
        ? [{ data: block.source.data, mimeType: block.source.media_type }]
        : [],
    ),
  };
}

function merged(messages: readonly Outgoing[]): Outgoing {
  return {
    lines: messages.flatMap((message) => message.lines),
    text: messages.flatMap((message) => (message.text === "" ? [] : [message.text])).join("\n\n"),
    images: messages.flatMap((message) => message.images),
  };
}

function withInstructions(instructions: string, text: string): string {
  return `<coder_instructions>\n${instructions}\n</coder_instructions>\n\n${text}`;
}

function agyEnvironment(
  env: Readonly<Record<string, string | undefined>>,
  login: Login,
  bashEnv: string,
  bearer: Redacted.Redacted,
) {
  return {
    ...env,
    [RUNNER_ENV.BEARER]: undefined,
    ...withheldExcept([RUNNER_ENV.GEMINI_API_KEY]),
    ...toolEnvOf(env),
    ...AGY_ENV,
    ...(login.kind === GEMINI_LOGIN.PLAN ? PLAN_AGY_ENV : undefined),
    [RUNNER_ENV.GEMINI_API_KEY]: login.kind === GEMINI_LOGIN.API_KEY ? login.apiKey : undefined,
    // Note that agy's MCP relays read the bearer here, which the BASH_ENV file unsets for every shell agy runs.
    [AGY_RELAY_BEARER]: Redacted.value(bearer),
    [BASH_ENV]: bashEnv,
  };
}

function writeBashEnv(): string {
  const folder = mkdtempSync(join(tmpdir(), "vespin-agy-"));
  const path = join(folder, "bash-env.sh");
  writeFileSync(path, `unset ${RUNNER_ENV.GEMINI_API_KEY} ${AGY_RELAY_BEARER} ${BASH_ENV}\n`, {
    mode: 0o644,
  });

  return path;
}

function writeSettings(home: string, login: GeminiLogin): void {
  const folder = join(home, SETTINGS.FOLDER);
  const path = join(folder, SETTINGS.FILE);
  mkdirSync(folder, { recursive: true, mode: 0o700 });

  const read = existsSync(path)
    ? Option.getOrUndefined(decodeSettings(readFileSync(path, "utf8")))
    : undefined;

  const kept =
    login === GEMINI_LOGIN.PLAN && read !== undefined
      ? Object.fromEntries(Object.entries(read).filter(([name]) => name !== PROVIDER_SETTING))
      : read;

  writeFileSync(path, `${JSON.stringify({ ...kept, ...LOGIN_SETTINGS[login] }, null, 2)}\n`, {
    mode: 0o600,
  });
}

const accepted = Effect.fn("agent-runner/gemini/accepted")(function* (
  launch: GeminiLaunch,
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
  const { sessionUpdate, toolCallId, status, content } = read.value;

  if (
    sessionUpdate === UPDATE.AGENT_MESSAGE_CHUNK ||
    sessionUpdate === UPDATE.AGENT_THOUGHT_CHUNK
  ) {
    heard.calls.clear();
  }

  if (sessionUpdate === UPDATE.AGENT_MESSAGE_CHUNK) heard.said += content?.text ?? "";

  const isCall = sessionUpdate === UPDATE.TOOL_CALL || sessionUpdate === UPDATE.TOOL_CALL_UPDATE;

  if (!isCall || toolCallId === undefined || status === undefined || status === null) return;

  if (CALL_UNDER_WAY.has(status)) heard.calls.add(toolCallId);
  else heard.calls.delete(toolCallId);
}

function takeNotification(seen: Seen, method: string, message: Schema.Json): Effect.Effect<void> {
  const update = decodeSessionUpdate(message);

  if (method !== GEMINI_SESSION_UPDATE || Option.isNone(update)) {
    return Effect.logWarning(`agent-runner: skipped agy's ${method} notification`);
  }

  const notification: GeminiNotification = update.value;
  const heard = decodeHeardUpdate(notification.params.update);

  if (!seen.posting) {
    if (Option.isSome(heard) && heard.value.sessionUpdate === UPDATE.USER_MESSAGE_CHUNK) {
      seen.replayedMember = true;
    }

    return Effect.void;
  }

  return Effect.gen(function* () {
    if (seen.heard !== undefined)
      hear(seen.heard, notification.params.update, yield* monotonicMillis);
    yield* seen.context.sink.emit(notification);
  });
}

/**
 * Note that we fall back to the `*_always` kind where agy offers no `*_once` one, and fail
 * the request where it offers neither, because ACP keeps its cancel outcome for a canceled turn.
 */
function selected(
  options: readonly { readonly optionId: string; readonly kind: string }[],
  choice: OptionChoice,
): Effect.Effect<Schema.Json, AcpRequestFailed> {
  const option = OPTION_KINDS_OF[choice]
    .map((kind) => options.find((each) => each.kind === kind))
    .find((each) => each !== undefined);

  return option === undefined
    ? Effect.fail(new AcpRequestFailed({ detail: `the permission request offers no ${choice}` }))
    : Effect.succeed({ outcome: { outcome: "selected", optionId: option.optionId } });
}

function answerPermission(
  seen: Seen,
  params: Schema.Json | undefined,
): Effect.Effect<Schema.Json, AcpRequestFailed> {
  const request = decodeRequestPermission(params);

  if (Option.isNone(request)) {
    return Effect.fail(new AcpRequestFailed({ detail: "the permission request is unreadable" }));
  }

  const { toolCall, options } = request.value;

  const answer = permissionAnswer(toolCall, seen.rules);

  if (answer === PERMISSION_ANSWER.ALLOW) return selected(options, OPTION_CHOICE.ALLOW);

  if (answer === PERMISSION_ANSWER.REFUSE) return selected(options, OPTION_CHOICE.REJECT);

  const toolName = toolCall.name ?? toolCall.kind ?? "tool";

  const requested: RunnerApprovalRequested = {
    type: RUNNER_EVENT.APPROVAL_REQUESTED,
    requestId: randomUUID(),
    toolUseId: toolCall.toolCallId,
    toolName,
    title: toolCall.title ?? toolName,
    input: cutInput(toolCall.rawInput ?? {}),
  };

  return holdAsk(seen.approvals, requested, (decision: ApprovalDecision, by: ApprovalBy) => ({
    decision,
    by,
  })).pipe(
    Effect.flatMap(({ decision, by }) => {
      if (decision === APPROVAL_DECISION.ALLOW_FOR_AGENT) {
        const kind = kindOf(toolCall);
        const kept = seen.allowedForAgent.get(kind) ?? new Set<string>();
        kept.add(subjectOf(toolCall));
        seen.allowedForAgent.set(kind, kept);
      }

      if (decision !== APPROVAL_DECISION.DENY) return selected(options, OPTION_CHOICE.ALLOW);

      return by === APPROVAL_BY.ABORTED || by === APPROVAL_BY.ENDED
        ? Effect.succeed(CANCELED_OUTCOME)
        : selected(options, OPTION_CHOICE.REJECT);
    }),
  );
}

const watchSilence = Effect.fn("agent-runner/gemini/watchSilence")(function* (
  launch: GeminiLaunch,
  prompt: Prompt,
) {
  const { heard } = prompt;

  for (;;) {
    const quiet = (yield* monotonicMillis) - heard.at;

    if (quiet >= GEMINI_UNANSWERED.SILENCE_MS && heard.calls.size === 0) break;

    const wait =
      heard.calls.size > 0 ? GEMINI_UNANSWERED.SILENCE_MS : GEMINI_UNANSWERED.SILENCE_MS - quiet;

    yield* Effect.sleep(Duration.millis(wait));
  }

  yield* Effect.logWarning("agent-runner: the Gemini prompt went silent");
  yield* Queue.offer(launch.signals, { kind: SIGNAL.PROMPT_SILENT, prompt });
});

/**
 * Sets one of agy's pickers to a value it lists, matched by value and never
 * by label, and keeps the pickers agy answers, since a model's thinking
 * levels change with the model. A picker agy does not offer is let be.
 */
const chooseOption = Effect.fn("agent-runner/gemini/chooseOption")(function* (
  launch: GeminiLaunch,
  kind: ConfigOptionKind,
  value: string,
) {
  const option = configOptionOf(launch.configOptions, kind);

  if (option === undefined) {
    return yield* Effect.logWarning(
      `agent-runner: agy offers no ${kind} option, so its own stands`,
    );
  }

  if (option.currentValue === value) return;

  if (!option.values.includes(value)) {
    return yield* new GeminiFailed({
      detail: `agy offers no ${kind} ${value}, only ${option.values.join(", ")}`,
    });
  }

  const answered = yield* launch.agent
    .request(
      ACP.SET_CONFIG_OPTION,
      { sessionId: launch.sessionId, configId: option.id, value },
      REQUEST_TIMEOUT.DEFAULT,
    )
    .pipe(
      Effect.mapError(
        (failure) =>
          new GeminiFailed({ detail: `agy refused the ${kind} ${value}: ${failure.detail}` }),
      ),
    );

  launch.configOptions = configOptionsOf(answered) ?? launch.configOptions;
});

/**
 * Puts the session in agy's asking mode. Where agy offers no such mode, it
 * is logged and the launch goes on in agy's own.
 */
const applyMode = Effect.fn("agent-runner/gemini/applyMode")(function* (launch: GeminiLaunch) {
  const values = configOptionOf(launch.configOptions, CONFIG_OPTION.MODE)?.values ?? [];

  if (!values.includes(ASKING_MODE)) {
    return yield* Effect.logWarning(
      `agent-runner: agy offers no ${ASKING_MODE} mode, so its own stands`,
    );
  }

  yield* chooseOption(launch, CONFIG_OPTION.MODE, ASKING_MODE);
});

/**
 * Sets the model, then its thinking level, through agy's config options;
 * only where agy lists none does it take the old `session/set_model`, which
 * ACP removed, naming both in one id.
 */
const applyModel = Effect.fn("agent-runner/gemini/applyModel")(function* (launch: GeminiLaunch) {
  const modelId = modelIdOf(launch.model, launch.effort);

  if (modelId === launch.modelId) return;

  if (launch.configOptions === undefined) {
    yield* launch.agent
      .request(ACP.SET_MODEL, { sessionId: launch.sessionId, modelId }, REQUEST_TIMEOUT.DEFAULT)
      .pipe(
        Effect.mapError(
          (failure) =>
            new GeminiFailed({ detail: `agy refused the model ${modelId}: ${failure.detail}` }),
        ),
      );
  } else {
    yield* chooseOption(launch, CONFIG_OPTION.MODEL, launch.model);
    const levels = configOptionOf(launch.configOptions, CONFIG_OPTION.THOUGHT_LEVEL)?.values ?? [];
    yield* chooseOption(
      launch,
      CONFIG_OPTION.THOUGHT_LEVEL,
      thinkingLevelOf(launch.effort, levels),
    );
  }

  launch.modelId = modelId;
});

/**
 * The error agy wrote in the agent's place, where it is the whole of the
 * agent's words in the prompt; none where the agent said anything of its
 * own, so a reply quoting such an error (explaining a 429, say) is never
 * read as one, and a working key is never marked refused. Note that agy
 * ends such a prompt as answered, so the turn would settle with the refusal
 * as the agent's reply, and the service, which reads a provider's refusal
 * off a failed end (`gemini-moments.ts`), would never see it.
 */
function agyErrorOf(said: string): string | undefined {
  return AGY_ERROR.test(said) ? said.trim() : undefined;
}

const follow = Effect.fn("agent-runner/gemini/follow")(function* (
  launch: GeminiLaunch,
  prompt: Prompt,
  content: readonly Schema.Json[],
) {
  const { agent, sessionId, context, signals } = launch;
  const { heard } = prompt;

  const answered = agent.request(ACP.PROMPT, { sessionId, prompt: [...content] }, undefined).pipe(
    Effect.matchEffect({
      onSuccess: (result) => {
        const read = decodePromptResult(result);

        if (Option.isNone(read)) {
          return Effect.succeed<Signal>({
            kind: SIGNAL.PROMPT_ENDED,
            prompt,
            stopReason: undefined,
            error: "agy's answer to the prompt is unreadable",
          });
        }

        const { stopReason, usage } = read.value;
        // Note that a canceled prompt's words are let be, since the stop is the member's.
        const refused = stopReason === STOP_CANCELED ? undefined : agyErrorOf(heard.said);

        return context.sink
          .emit({
            type: GEMINI_EVENT.PROMPT_ENDED,
            sessionId,
            stopReason,
            ...(usage === undefined ? undefined : { usage }),
            ...(prompt.compact ? { compact: true } : undefined),
          })
          .pipe(
            Effect.as<Signal>({ kind: SIGNAL.PROMPT_ENDED, prompt, stopReason, error: refused }),
          );
      },
      onFailure: (failure) =>
        Effect.succeed<Signal>({
          kind: SIGNAL.PROMPT_ENDED,
          prompt,
          stopReason: undefined,
          error: failure.detail,
        }),
    }),
    Effect.flatMap((signal) => Queue.offer(signals, signal)),
  );

  yield* Effect.forkScoped(
    Effect.andThen(Effect.forkChild(watchSilence(launch, prompt)), answered),
  );
});

const sendPrompt = Effect.fn("agent-runner/gemini/sendPrompt")(function* (
  launch: GeminiLaunch,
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

  const note = launch.toolNoteDue ? launch.toolNote : undefined;
  const told = launch.instructionsDue ? launch.context.config.instructions : undefined;
  const instructions = [told, note].filter((words) => words !== undefined).join("\n\n");

  const text = compact
    ? COMPACT_COMMAND
    : instructions.length > 0
      ? withInstructions(instructions, outgoing.text)
      : outgoing.text;

  if (!launch.images && outgoing.images.length > 0) {
    yield* Effect.logWarning("agent-runner: agy takes no pictures, so a message's were left out");
  }

  const pictures = launch.images
    ? outgoing.images.map((image) => ({
        type: "image",
        data: image.data,
        mimeType: image.mimeType,
      }))
    : [];

  launch.instructionsDue = compact;
  launch.toolNoteDue = compact && launch.toolNoteDue;
  launch.conversed = true;
  const heard: Heard = { at: yield* monotonicMillis, calls: new Set(), said: "" };
  const prompt: Prompt = { heard, compact };
  launch.seen.heard = prompt.heard;
  launch.state = { kind: LAUNCH_STATE.PROMPT, prompt, stopping: false };
  yield* follow(launch, prompt, [{ type: "text", text }, ...pictures]);
});

const startCompact = Effect.fn("agent-runner/gemini/startCompact")(function* (
  launch: GeminiLaunch,
  outgoing: Outgoing,
) {
  if (!launch.conversed) {
    yield* accepted(launch, outgoing.lines, undefined);

    return yield* turnOver(launch);
  }

  yield* sendPrompt(launch, [outgoing], true);

  return undefined;
});

const cancel = Effect.fn("agent-runner/gemini/cancel")(function* (
  launch: GeminiLaunch,
  prompt: Prompt,
) {
  yield* denyWaiting(launch.approvals, APPROVAL_BY.ABORTED);
  yield* launch.agent.notify(ACP.CANCEL, { sessionId: launch.sessionId });
  yield* Effect.sleep(Duration.millis(RUNNER_CONTROL.ANSWER_MS)).pipe(
    Effect.andThen(Queue.offer(launch.signals, { kind: SIGNAL.CANCEL_UNANSWERED, prompt })),
    Effect.forkScoped,
  );
});

const takeMessage = Effect.fn("agent-runner/gemini/takeMessage")(function* (
  launch: GeminiLaunch,
  line: Extract<InputLine, { type: typeof INPUT_LINE.MESSAGE }>,
) {
  yield* launch.context.trace.taken;
  yield* denyForMessage(launch.approvals, line.content);
  const outgoing = outgoingOf(line.uuid ?? randomUUID(), line.content);

  if (launch.lost) {
    const opening = line.uuid === undefined ? undefined : yield* launch.snapshot(line.uuid);
    yield* accepted(launch, outgoing.lines, opening);

    return ended(RUNNER_END.FAILED, GEMINI_SESSION_LOST_DETAIL);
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

  launch.waiting.push(outgoing);

  return undefined;
});

const takeStop = Effect.fn("agent-runner/gemini/takeStop")(function* (
  launch: GeminiLaunch,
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

const takeRetire = Effect.fn("agent-runner/gemini/takeRetire")(function* (launch: GeminiLaunch) {
  const { state } = launch;

  if (state.kind === LAUNCH_STATE.IDLE && state.warm && launch.waiting.length === 0) {
    return ended(RUNNER_END.IDLED);
  }

  yield* Effect.logWarning("agent-runner: skipped a retire for a launch at work");

  return undefined;
});

const takeModel = Effect.fn("agent-runner/gemini/takeModel")(function* (
  launch: GeminiLaunch,
  line: Extract<InputLine, { type: typeof INPUT_LINE.MODEL }>,
) {
  if (line.model !== undefined) launch.model = line.model;

  if (line.effort === undefined) return;

  if (isGeminiEffort(line.effort)) launch.effort = line.effort;
  else yield* Effect.logWarning("agent-runner: skipped an effort Gemini does not take");
});

const takeLine = Effect.fn("agent-runner/gemini/takeLine")(function* (
  launch: GeminiLaunch,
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

const settle = Effect.fn("agent-runner/gemini/settle")(function* (launch: GeminiLaunch) {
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

const turnOver = Effect.fn("agent-runner/gemini/turnOver")(function* (launch: GeminiLaunch) {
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

function turnFilesOf(launch: GeminiLaunch): Effect.Effect<TurnFilesSummary | undefined> {
  const from = launch.opening;
  launch.opening = undefined;

  return from === undefined ? Effect.succeed(undefined) : launch.filesSince(from);
}

const takePromptEnded = Effect.fn("agent-runner/gemini/takePromptEnded")(function* (
  launch: GeminiLaunch,
  signal: Extract<Signal, { kind: typeof SIGNAL.PROMPT_ENDED }>,
) {
  const { state } = launch;

  if (state.kind !== LAUNCH_STATE.PROMPT || state.prompt !== signal.prompt) return undefined;
  launch.state = IDLE;
  launch.seen.heard = undefined;

  if (state.stopping) {
    const waiting = launch.waiting;
    launch.waiting = [];

    if (waiting.length === 0) return ended(RUNNER_END.STOPPED);
    yield* sendPrompt(launch, waiting, false);

    return undefined;
  }

  if (signal.error !== undefined) return ended(RUNNER_END.FAILED, signal.error);

  if (signal.stopReason === STOP_CANCELED) {
    return ended(RUNNER_END.FAILED, "agy canceled the turn");
  }

  return yield* settle(launch);
});

function takeSignal(
  launch: GeminiLaunch,
  signal: Signal,
): Effect.Effect<LaunchOutcome | undefined, GeminiFailed, Scope.Scope> {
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
    case SIGNAL.CANCEL_UNANSWERED: {
      const { state } = launch;

      const going =
        state.kind === LAUNCH_STATE.PROMPT && state.prompt === signal.prompt && state.stopping;

      return Effect.succeed(going ? ended(RUNNER_END.STOPPED) : undefined);
    }

    case SIGNAL.PROMPT_SILENT: {
      const { state } = launch;

      const going =
        state.kind === LAUNCH_STATE.PROMPT && state.prompt === signal.prompt && !state.stopping;

      return Effect.succeed(going ? ended(RUNNER_END.FAILED, GEMINI_SILENT_DETAIL) : undefined);
    }

    case SIGNAL.EXITED: {
      const tail = signal.stderrTail.trim();

      return Effect.succeed(
        ended(RUNNER_END.FAILED, tail === "" ? "agy exited" : `agy exited: ${tail}`),
      );
    }

    case SIGNAL.CUT_OFF:
      return Effect.succeed(ended(RUNNER_END.FAILED, signal.why));
  }
}

const installAgy = Effect.fn("agent-runner/gemini/installAgy")(function* (
  env: Readonly<Record<string, string | undefined>>,
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

  const failed = (detail: string) =>
    new GeminiFailed({ detail: `agy could not be installed: ${detail}` });

  return yield* Effect.scoped(
    Effect.gen(function* () {
      const handle = yield* spawner.spawn(
        ChildProcess.make("sudo", ["-n", "sh", "-c", agyInstallScript()], {
          env: { PATH: env.PATH },
          extendEnv: false,
        }),
      );

      const [stdout, stderr, code] = yield* Effect.all(
        [
          Stream.mkString(Stream.decodeText(handle.stdout)),
          Stream.mkString(Stream.decodeText(handle.stderr)),
          handle.exitCode,
        ],
        { concurrency: "unbounded" },
      );

      const path = stdout.trim().split("\n").at(-1) ?? "";

      if (code !== 0 || path === "") return yield* failed(stderr.trim() || `exit ${code}`);

      return path;
    }).pipe(
      Effect.timeoutOrElse({
        duration: INSTALL_TIMEOUT,
        orElse: () =>
          Effect.fail(failed(`it did not finish within ${Duration.format(INSTALL_TIMEOUT)}`)),
      }),
    ),
  ).pipe(Effect.catchTag("PlatformError", (error) => Effect.fail(failed(error.message))));
});

const openSession = Effect.fn("agent-runner/gemini/openSession")(function* (
  agent: AcpAgent,
  config: GeminiConfig,
  loads: boolean,
) {
  const opened = (result: Schema.Json, made: boolean) =>
    Option.match(decodeSessionOpened(result), {
      onNone: () => Effect.fail(new GeminiFailed({ detail: "agy's session is unreadable" })),
      onSome: ({ sessionId }) =>
        Effect.succeed({ sessionId, made, lost: false, configOptions: configOptionsOf(result) }),
    });

  const made = agent
    .request(ACP.SESSION_NEW, { cwd: config.cwd, mcpServers: [] }, REQUEST_TIMEOUT.OPEN)
    .pipe(
      Effect.mapError(
        (failure) => new GeminiFailed({ detail: `agy made no session: ${failure.detail}` }),
      ),
      Effect.flatMap((result) => opened(result, true)),
    );

  const session = config.session;

  if (session === undefined) return yield* made;

  // Note that a session agy cannot load is lost, so the service hands its replay to a fresh one.
  if (!loads) {
    yield* Effect.logWarning("agent-runner: agy cannot load a session");

    return { ...(yield* made), lost: true };
  }

  const loaded = yield* agent
    .request(
      ACP.SESSION_LOAD,
      { sessionId: session, cwd: config.cwd, mcpServers: [] },
      REQUEST_TIMEOUT.OPEN,
    )
    .pipe(Effect.result);

  if (Result.isSuccess(loaded)) {
    return {
      sessionId: session,
      made: false,
      lost: false,
      configOptions: configOptionsOf(loaded.success),
    };
  }

  if (loaded.failure.code === SESSION_NOT_FOUND) {
    yield* Effect.logWarning("agent-runner: agy no longer holds the session");

    return { ...(yield* made), lost: true };
  }

  return yield* new GeminiFailed({
    detail: `agy could not load the session: ${loaded.failure.detail}`,
  });
});

function forwardLines(context: LaunchContext<GeminiConfig>, signals: Queue.Queue<Signal>) {
  return Stream.fromQueue(context.lines).pipe(
    Stream.runForEach((text) => Queue.offer(signals, { kind: SIGNAL.LINE, text })),
    Effect.andThen(Queue.offer(signals, { kind: SIGNAL.INPUT_CLOSED })),
    Effect.forkScoped,
  );
}

const openLaunch = Effect.fn("agent-runner/gemini/openLaunch")(function* (
  context: LaunchContext<GeminiConfig>,
  login: Login,
  home: string,
  approvals: Approvals,
) {
  const { config, env, bearer } = context;
  const snapshots = yield* CheckoutSnapshots;
  const signals = yield* Queue.unbounded<Signal>();
  yield* context.cutOff.pipe(
    Effect.flatMap((why) => Queue.offer(signals, { kind: SIGNAL.CUT_OFF, why })),
    Effect.forkScoped,
  );

  const servers = mcpServersOf(config);
  const allowedForAgent = new Map<string, Set<string>>();

  const seen: Seen = {
    context,
    signals,
    approvals,
    rules: {
      mode: config.permissionMode ?? PERMISSION_MODE.FULL_ACCESS,
      cwd: config.cwd,
      home,
      servers: servers.map((server) => server.name),
      allowedCommands: config.allowedCommands ?? [],
      allowedForAgent,
    },
    allowedForAgent,
    posting: false,
    replayedMember: false,
    heard: undefined,
  };

  // Note that our servers reach agy through its own config, never ACP's `session/new`, which loads every tool eagerly and drops what overflows (`agy-mcp.ts`).
  const plan = yield* agyToolPlanFor(servers, bearer);

  if (plan === undefined) return yield* new GeminiFailed({ detail: GEMINI_TOOLS_MISSING_DETAIL });

  const opened = yield* context.trace.step(
    RUNNER_SPAN.CLI,
    Effect.gen(function* () {
      const executable = yield* installAgy(env);

      yield* Effect.try({
        try: () => writeSettings(home, login.kind),
        catch: (cause) =>
          new GeminiFailed({ detail: `agy's settings could not be written: ${detailOf(cause)}` }),
      });

      yield* Effect.try({
        try: () => writeAgyMcpConfig(home, plan, AGY_RELAY),
        catch: (cause) =>
          new GeminiFailed({ detail: `agy's MCP config could not be written: ${detailOf(cause)}` }),
      });

      const bashEnv = yield* Effect.try({
        try: writeBashEnv,
        catch: (cause) =>
          new GeminiFailed({ detail: `agy's shell file could not be written: ${detailOf(cause)}` }),
      });

      yield* Effect.addFinalizer(() =>
        Effect.sync(() => rmSync(join(bashEnv, ".."), { recursive: true, force: true })),
      );

      const agent = yield* spawnAcpAgent(
        {
          executable,
          args: agyArgs(home),
          cwd: config.cwd,
          env: agyEnvironment(env, login, bashEnv, bearer),
        },
        {
          onNotification: ({ method, message }) => takeNotification(seen, method, message),
          onRequest: (request) =>
            request.method === ACP.REQUEST_PERMISSION
              ? answerPermission(seen, request.params)
              : undefined,
          onExit: (stderrTail) => Queue.offer(signals, { kind: SIGNAL.EXITED, stderrTail }),
        },
      ).pipe(Effect.mapError((failure) => new GeminiFailed({ detail: failure.detail })));

      const initialized = yield* agent
        .request(
          ACP.INITIALIZE,
          { protocolVersion: ACP_PROTOCOL_VERSION, clientCapabilities: {} },
          REQUEST_TIMEOUT.DEFAULT,
        )
        .pipe(
          Effect.mapError(
            (failure) => new GeminiFailed({ detail: `agy did not start: ${failure.detail}` }),
          ),
        );

      const answered = Option.getOrUndefined(decodeInitialize(initialized));
      const version = answered?.protocolVersion;

      if (version !== ACP_PROTOCOL_VERSION) {
        return yield* new GeminiFailed({
          detail: `agy speaks ACP protocol version ${version ?? "unknown"}, and the runner speaks only version ${ACP_PROTOCOL_VERSION}`,
        });
      }

      const capabilities = answered?.agentCapabilities;
      const images = capabilities?.promptCapabilities?.image === true;
      const loads = capabilities?.loadSession === true;
      const session = yield* openSession(agent, config, loads);

      return { agent, images, session };
    }),
  );

  const launch: GeminiLaunch = {
    seen,
    context,
    signals,
    agent: opened.agent,
    approvals,
    sessionId: opened.session.sessionId,
    lost: opened.session.lost,
    images: opened.images,
    state: { kind: LAUNCH_STATE.IDLE, warm: config.warm === true },
    waiting: [],
    compactNext: undefined,
    inputClosed: false,
    model: config.model,
    effort: config.effort,
    modelId: "",
    configOptions: opened.session.configOptions,
    toolNote: agyTrimNoteOf(plan),
    toolNoteDue: true,
    instructionsDue: opened.session.made || !seen.replayedMember,
    conversed: !opened.session.made && seen.replayedMember,
    accepted: new Set(),
    open: false,
    snapshot: (lineId) =>
      config.agentId === undefined
        ? Effect.succeed(undefined)
        : snapshots.take(config.cwd, config.agentId, lineId),
    opening: undefined,
    filesSince: (from) => snapshots.summarize(config.cwd, from),
  };

  yield* applyMode(launch);
  yield* applyModel(launch);
  seen.posting = true;

  if (!launch.lost) {
    yield* context.sink.emit({
      type: GEMINI_EVENT.SESSION,
      sessionId: launch.sessionId,
      made: opened.session.made,
      modelId: launch.modelId,
    });
  }

  yield* forwardLines(context, signals);

  return launch;
});

function nextSignal(launch: GeminiLaunch): Effect.Effect<Option.Option<Signal>> {
  const { state, signals, context } = launch;

  if (state.kind !== LAUNCH_STATE.IDLE || !state.warm) return Effect.asSome(Queue.take(signals));
  const window = Duration.millis(context.config.warmForMs ?? RUNNER_WARM.IDLE_CAP_MS);

  return Queue.take(signals).pipe(Effect.timeoutOption(window));
}

const control = Effect.fn("agent-runner/gemini/control")(
  function* (launch: GeminiLaunch) {
    for (;;) {
      const next = yield* nextSignal(launch);

      if (Option.isNone(next)) return ended(RUNNER_END.IDLED);
      const done = yield* takeSignal(launch, next.value);

      if (done !== undefined) return done;
    }
  },
  Effect.catch((error) => Effect.succeed(ended(RUNNER_END.FAILED, error.detail))),
);

function promptAnswered(launch: GeminiLaunch, prompt: Prompt): Effect.Effect<void> {
  return Queue.take(launch.signals).pipe(
    Effect.repeat({
      until: (signal) =>
        (signal.kind === SIGNAL.PROMPT_ENDED && signal.prompt === prompt) ||
        signal.kind === SIGNAL.EXITED,
    }),
    Effect.asVoid,
  );
}

const closeLaunch = Effect.fn("agent-runner/gemini/closeLaunch")(function* (
  launch: GeminiLaunch,
  outcome: LaunchOutcome,
) {
  const { state } = launch;

  if (state.kind === LAUNCH_STATE.PROMPT) {
    // Note that we answer waiting asks before the cancel, because ACP has a client that
    // cancels answer every pending permission request with its cancel outcome.
    yield* denyWaiting(launch.approvals, APPROVAL_BY.ENDED);
    yield* launch.agent.notify(ACP.CANCEL, { sessionId: launch.sessionId });
    yield* promptAnswered(launch, state.prompt).pipe(
      Effect.timeoutOption(Duration.millis(RUNNER_CONTROL.ANSWER_MS)),
    );
  }

  const files = yield* turnFilesOf(launch);

  return files === undefined ? outcome : { ...outcome, files };
});

export const runGemini = Effect.fn("agent-runner/runGemini")(function* (
  context: LaunchContext<GeminiConfig>,
) {
  const { env, config } = context;

  if (runsOnHost(env)) return ended(RUNNER_END.FAILED, GEMINI_CLOUD_ONLY_DETAIL);
  const apiKey = env[RUNNER_ENV.GEMINI_API_KEY];

  const login: Login | undefined =
    config.plan === true
      ? { kind: GEMINI_LOGIN.PLAN }
      : apiKey === undefined || apiKey === ""
        ? undefined
        : { kind: GEMINI_LOGIN.API_KEY, apiKey };

  if (login === undefined) return ended(RUNNER_END.FAILED, NO_KEY);
  const home = env.HOME;

  if (home === undefined || home === "") return ended(RUNNER_END.FAILED, NO_HOME);
  const approvals = yield* openApprovals(context.sink);

  const outcome = yield* Effect.gen(function* () {
    const opened = yield* openLaunch(context, login, home, approvals).pipe(Effect.result);

    if (Result.isFailure(opened)) return ended(RUNNER_END.FAILED, opened.failure.detail);
    const done = yield* control(opened.success);

    return yield* closeLaunch(opened.success, done);
  });

  yield* denyWaiting(approvals, APPROVAL_BY.ENDED);

  return login.kind === GEMINI_LOGIN.PLAN &&
    outcome.end === RUNNER_END.FAILED &&
    PLAN_SIGNED_OUT.test(outcome.failure)
    ? { ...outcome, failure: GEMINI_PLAN_SIGNED_OUT_DETAIL }
    : outcome;
});
