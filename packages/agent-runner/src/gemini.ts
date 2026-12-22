import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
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
  Stream,
  Struct,
} from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { writeAgyContext } from "./agy-context.js";
import { agyInstallScript, quoted } from "./agy-install.js";
import {
  agyServersUnlisted,
  agyToolPlanFor,
  clearAgyRelayAccess,
  writeAgyMcpConfig,
} from "./agy-mcp.js";
import { type AgySessionProxy, GEMINI_BASE_URL, openAgySessionProxy } from "./agy-session-proxy.js";
import { readAgyUsage } from "./agy-usage.js";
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
  exchangeWords,
  type ForkCall,
  type ForkExchange,
  noteForkCall,
  readForkExchanges,
  writeForkExchanges,
} from "./fork-exchange.js";
import {
  AgyToolCallSchema,
  kindOf,
  PERMISSION_ANSWER,
  type PermissionRules,
  permissionAnswer,
  subjectOf,
} from "./gemini-permissions.js";
import { type JsonRpcChild, JsonRpcRequestFailed, spawnJsonRpc } from "./json-rpc.js";
import {
  type LaunchContext,
  type LaunchOutcome,
  runsOnHost,
  toolEnvOf,
  withheldExcept,
} from "./launch.js";
import {
  awaitCancel,
  cancelUnanswered,
  controlLoop,
  detailOf,
  ended,
  forwardLines,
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
import { mcpServersOf } from "./mcp-servers.js";
import { AGY_FOLDER, AGY_PIN } from "./pins.js";
import {
  APPROVAL_BY,
  APPROVAL_DECISION,
  type ApprovalBy,
  type ApprovalDecision,
  type CheckoutSnapshot,
  GEMINI_EFFORT,
  GEMINI_EVENT,
  GEMINI_PLAN_SIGNED_OUT_DETAIL,
  GEMINI_SESSION_LOST_DETAIL,
  GEMINI_SESSION_UPDATE,
  GEMINI_SILENT_DETAIL,
  GEMINI_TOOLS_MISSING_DETAIL,
  GEMINI_UNANSWERED,
  GEMINI_UPDATE,
  type GeminiConfig,
  type GeminiEffort,
  type GeminiNotification,
  type GeminiQuotaWindow,
  INPUT_LINE,
  type InputLine,
  InputLineSchema,
  MCP_SERVER,
  PERMISSION_MODE,
  RUNNER_CONTROL,
  RUNNER_END,
  RUNNER_ENV,
  RUNNER_EVENT,
  type RunnerApprovalRequested,
  type TurnFilesSummary,
} from "./protocol.js";
import { RUNNER_SPAN } from "./trace.js";

const decodeLine = Schema.decodeUnknownOption(Schema.fromJsonString(InputLineSchema));

const ACP = {
  INITIALIZE: "initialize",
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

const CONFIG_OPTION = {
  MODEL: "model",
  THOUGHT_LEVEL: "thought_level",
  MODE: "mode",
} as const;

type ConfigOptionKind = (typeof CONFIG_OPTION)[keyof typeof CONFIG_OPTION];

const ASKING_MODE = "default";

const SESSION_NOT_FOUND = -32002;

const JSON_RPC_INTERNAL = -32603;

const STEER_REFUSED = /^Can't add this prompt to session /u;

const CALL_UNDER_WAY: ReadonlySet<string> = new Set(["pending", "in_progress"]);

const COMMAND_KIND = "execute";

const STOP_CANCELED = "cancelled";

const STOP_DONE = "end_turn";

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

const OPTION_KINDS_OF: Record<OptionChoice, readonly OptionKind[]> = {
  [OPTION_CHOICE.ALLOW]: [OPTION_KIND.ALLOW_ONCE, OPTION_KIND.ALLOW_ALWAYS],
  [OPTION_CHOICE.REJECT]: [OPTION_KIND.REJECT_ONCE, OPTION_KIND.REJECT_ALWAYS],
};

const CANCELED_OUTCOME = { outcome: { outcome: "cancelled" } } as const;

const COMPACT_COMMAND = "/compact";

const FORK_NOTE =
  "<parallel_answer>You are a copy of your main session, which is at work on another thread right now. Answer this message alone, and leave the other thread's work to your main session.</parallel_answer>";

const AGY_LOG_FILE = `${AGY_FOLDER.IN_HOME}/vespin-acp.log`;

function agyArgs(home: string): readonly string[] {
  return [
    "acp",
    "--disable-telemetry",
    "--log-file",
    join(home, AGY_LOG_FILE),
    "--gemini-dir",
    join(home, AGY_FOLDER.GEMINI),
  ];
}

const AGY_HOST_HOME = "agy";

const AGY_SIGN_IN_FILES = [AGY_PIN.LOGIN_FILES.TOKEN, AGY_PIN.LOGIN_FILES.AUTH_STATE] as const;

const PLAN_SIGN_IN = {
  [RUNNER_ENV.AGY_TOKEN]: AGY_PIN.LOGIN_FILES.TOKEN,
  [RUNNER_ENV.AGY_AUTH_STATE]: AGY_PIN.LOGIN_FILES.AUTH_STATE,
} as const;

const OUTSIDE_LOGINS = [
  RUNNER_ENV.GEMINI_API_KEY,
  "GOOGLE_API_KEY",
  "GOOGLE_APPLICATION_CREDENTIALS",
  "GOOGLE_GENAI_USE_VERTEXAI",
  "GOOGLE_CLOUD_PROJECT",
  "GOOGLE_CLOUD_LOCATION",
  "GEMINI_HOME",
  "ANTIGRAVITY_GEMINI_DIR",
  "AGY_CLI_FORCE_FILE_TOKEN_STORAGE",
] as const;

const AGY_ENV = { AGY_CLI_DISABLE_AUTO_UPDATE: "true" } as const;

const AGY_RELAY = { command: process.execPath, script: process.argv[1] ?? "" } as const;

const AGY = { name: "agy", versioned: true } as const;

const REQUEST_TIMEOUT = {
  OPEN: Duration.minutes(2),
  DEFAULT: Duration.seconds(30),
} as const;

const INSTALL_TIMEOUT = Duration.minutes(5);

const SETTINGS = { FOLDER: AGY_FOLDER.IN_HOME, FILE: "settings.json" } as const;

const GEMINI_LOGIN = { API_KEY: "api_key", PLAN: "plan", MACHINE: "machine" } as const;

type GeminiLogin = (typeof GEMINI_LOGIN)[keyof typeof GEMINI_LOGIN];

type Login =
  | { readonly kind: typeof GEMINI_LOGIN.API_KEY; readonly apiKey: string }
  | { readonly kind: typeof GEMINI_LOGIN.PLAN }
  | { readonly kind: typeof GEMINI_LOGIN.MACHINE };

const PROVIDER_SETTING = "modelProvider";

const LOGIN_SETTINGS: Record<GeminiLogin, Record<string, string>> = {
  [GEMINI_LOGIN.API_KEY]: { [PROVIDER_SETTING]: "gemini" },
  [GEMINI_LOGIN.PLAN]: {},
  [GEMINI_LOGIN.MACHINE]: {},
};

const PLAN_SIGNED_OUT = /Authentication required|invalid_grant|Token has been expired or revoked/i;

const PLAN_AGY_ENV = { AGY_CLI_FORCE_FILE_TOKEN_STORAGE: "true" } as const;

const BASH_ENV = "BASH_ENV";

const NO_KEY = "no Gemini API key was handed to the launch";

const NO_HOME = "the launch's environment names no HOME for agy";

const NO_EXECUTABLE = "the host named no agy to run";

class GeminiFailed extends Data.TaggedError("GeminiFailed")<{ readonly detail: string }> {}

const InitializeResultSchema = Schema.Struct({
  protocolVersion: Schema.optionalKey(Schema.Number),
  agentCapabilities: Schema.optionalKey(
    Schema.Struct({
      loadSession: Schema.optionalKey(Schema.Boolean),
      promptCapabilities: Schema.optionalKey(
        Schema.Struct({ image: Schema.optionalKey(Schema.Boolean) }),
      ),
      sessionCapabilities: Schema.optionalKey(
        Schema.NullOr(Schema.Struct({ fork: Schema.optionalKey(Schema.Json) })),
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

const UsageSchema = Schema.Struct({
  inputTokens: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
  outputTokens: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
  cachedReadTokens: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
  cachedWriteTokens: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
  thoughtTokens: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
  totalTokens: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
});

type Usage = typeof UsageSchema.Type;

const PromptResultSchema = Schema.Struct({
  stopReason: Schema.String,
  usage: Schema.optionalKey(Schema.NullOr(UsageSchema)),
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
  messageId: Schema.optionalKey(Schema.NullOr(Schema.String)),
  toolCallId: Schema.optionalKey(Schema.String),
  kind: Schema.optionalKey(Schema.NullOr(Schema.String)),
  status: Schema.optionalKey(Schema.NullOr(Schema.String)),
  content: Schema.optionalKey(Schema.Unknown),
});

const ChunkTextSchema = Schema.Struct({ text: Schema.String });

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
const decodeChunkText = Schema.decodeUnknownOption(ChunkTextSchema);

interface ConfigOption {
  readonly id: string;
  readonly category: string | undefined;
  readonly currentValue: string;
  readonly values: readonly string[];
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

interface PromptAnswer {
  readonly stopReason: string | undefined;
  readonly usage: Usage | undefined;
  readonly error: string | undefined;
  readonly refused: boolean;
}

interface ForkPrompt {
  readonly heard: Heard;
  readonly calls: Map<string, ForkCall>;
  readonly outgoing: Outgoing;
}

interface Fork {
  readonly sessionId: string;
  readonly thread: string;
  running: ForkPrompt | undefined;
  waiting: Outgoing[];
}

interface Superseded {
  readonly stopReason: string | undefined;
  readonly usage: Usage | undefined;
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
  | ({ readonly kind: typeof SIGNAL.PROMPT_ENDED; readonly prompt: Prompt } & PromptAnswer)
  | {
      readonly kind: typeof SIGNAL.FORK_ENDED;
      readonly fork: Fork;
      readonly prompt: ForkPrompt;
      readonly answer: PromptAnswer;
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

interface Seen {
  readonly context: LaunchContext<GeminiConfig>;
  readonly signals: Queue.Queue<Signal>;
  readonly approvals: Approvals;
  readonly rules: PermissionRules;
  readonly allowedForAgent: Map<string, Set<string>>;
  posting: boolean;
  replayedMember: boolean;
  heard: Heard | undefined;
  sessionId: string | undefined;
  lastMessage: string | undefined;
  readonly forks: Map<string, Fork>;
}

interface GeminiLaunch {
  readonly seen: Seen;
  readonly context: LaunchContext<GeminiConfig>;
  readonly signals: Queue.Queue<Signal>;
  readonly agent: JsonRpcChild;
  readonly approvals: Approvals;
  readonly sessionId: string;
  readonly lost: boolean;
  readonly images: boolean;
  readonly proxy: AgySessionProxy | undefined;
  readonly threads: Set<string>;
  settledMessage: string | undefined;
  forkUsage: Usage | undefined;
  exchanges: readonly ForkExchange[];
  readonly keepExchanges: (exchanges: readonly ForkExchange[]) => Effect.Effect<void>;
  state: LaunchState;
  waiting: Outgoing[];
  compactNext: Outgoing | undefined;
  superseded: Superseded | undefined;
  inputClosed: boolean;
  model: string;
  effort: GeminiEffort;
  modelId: string;
  configOptions: readonly ConfigOption[] | undefined;
  instructionsDue: boolean;
  conversed: boolean;
  readonly accepted: Set<string>;
  open: boolean;
  readonly snapshot: (lineId: string) => Effect.Effect<CheckoutSnapshot | undefined>;
  opening: string | undefined;
  readonly filesSince: (from: string) => Effect.Effect<TurnFilesSummary | undefined>;
  readonly readUsage: Effect.Effect<readonly GeminiQuotaWindow[] | undefined> | undefined;
}

function modelIdOf(model: string, effort: GeminiEffort): string {
  return `${model}-${effort}`;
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

function configOptionOf(
  options: readonly ConfigOption[] | undefined,
  kind: ConfigOptionKind,
): ConfigOption | undefined {
  return options?.find((option) => (option.category ?? option.id) === kind);
}

function thinkingLevelOf(effort: GeminiEffort, offered: readonly string[]): string {
  const efforts: readonly string[] = Object.values(GEMINI_EFFORT);
  const below = efforts.slice(0, efforts.indexOf(effort) + 1).reverse();

  return below.find((level) => offered.includes(level)) ?? effort;
}

function isGeminiEffort(effort: string): effort is GeminiEffort {
  return Object.values<string>(GEMINI_EFFORT).includes(effort);
}

function agyEnvironment(
  env: Readonly<Record<string, string | undefined>>,
  login: Login,
  bashEnv: string,
  baseUrl: string | undefined,
) {
  return {
    ...env,
    [RUNNER_ENV.BEARER]: undefined,
    [RUNNER_ENV.AGY_TOKEN]: undefined,
    [RUNNER_ENV.AGY_AUTH_STATE]: undefined,
    ...withheldExcept([RUNNER_ENV.GEMINI_API_KEY]),
    ...toolEnvOf(env),
    ...Object.fromEntries(OUTSIDE_LOGINS.map((name) => [name, undefined])),
    ...AGY_ENV,
    ...(login.kind === GEMINI_LOGIN.PLAN ? PLAN_AGY_ENV : undefined),
    [RUNNER_ENV.GEMINI_API_KEY]: login.kind === GEMINI_LOGIN.API_KEY ? login.apiKey : undefined,
    [BASH_ENV]: bashEnv,
    [GEMINI_BASE_URL]: baseUrl,
  };
}

function usageEnvironment(env: Readonly<Record<string, string | undefined>>, home: string) {
  return { PATH: env.PATH, HOME: home, ...AGY_ENV, ...PLAN_AGY_ENV };
}

function writeBashEnv(baseUrl: string | undefined): string {
  const folder = mkdtempSync(join(tmpdir(), "vespin-agy-"));
  const path = join(folder, "bash-env.sh");

  const ownBaseUrl =
    baseUrl === undefined
      ? `unset ${GEMINI_BASE_URL}`
      : `export ${GEMINI_BASE_URL}=${quoted(baseUrl)}`;

  writeFileSync(path, `unset ${RUNNER_ENV.GEMINI_API_KEY} ${BASH_ENV}\n${ownBaseUrl}\n`, {
    mode: 0o644,
  });

  return path;
}

function writePrivately(to: string, contents: string | Buffer): void {
  const copying = `${to}.${randomUUID()}`;
  mkdirSync(dirname(to), { recursive: true, mode: 0o700 });

  try {
    writeFileSync(copying, contents, { flag: "wx", mode: 0o600 });
    renameSync(copying, to);
  } catch (cause) {
    rmSync(copying, { force: true });
    throw cause;
  }
}

function copyMachineSignIn(machineHome: string, home: string): void {
  for (const file of AGY_SIGN_IN_FILES) {
    const from = join(machineHome, AGY_FOLDER.IN_HOME, file);
    const to = join(home, AGY_FOLDER.IN_HOME, file);

    if (!existsSync(from)) {
      rmSync(to, { force: true });
      continue;
    }

    writePrivately(to, readFileSync(from));
  }
}

function writePlanSignIn(env: Readonly<Record<string, string | undefined>>, home: string): void {
  for (const [variable, file] of Object.entries(PLAN_SIGN_IN)) {
    const contents = env[variable];
    const to = join(home, AGY_FOLDER.IN_HOME, file);

    if (contents === undefined || contents === "") rmSync(to, { force: true });
    else writePrivately(to, contents);
  }
}

function writeSettings(home: string, login: GeminiLogin): void {
  const folder = join(home, SETTINGS.FOLDER);
  const path = join(folder, SETTINGS.FILE);
  mkdirSync(folder, { recursive: true, mode: 0o700 });

  const read = existsSync(path)
    ? Option.getOrUndefined(decodeSettings(readFileSync(path, "utf8")))
    : undefined;

  const kept =
    login !== GEMINI_LOGIN.API_KEY && read !== undefined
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
  const { sessionUpdate, toolCallId, kind, status, content } = read.value;

  if (
    sessionUpdate === GEMINI_UPDATE.AGENT_MESSAGE_CHUNK ||
    sessionUpdate === GEMINI_UPDATE.AGENT_THOUGHT_CHUNK
  ) {
    for (const call of heard.calls) if (!heard.commands.has(call)) heard.calls.delete(call);
  }

  if (sessionUpdate === GEMINI_UPDATE.AGENT_MESSAGE_CHUNK) {
    heard.said += Option.match(decodeChunkText(content), {
      onSome: ({ text }) => text,
      onNone: () => "",
    });
  }

  const isCall =
    sessionUpdate === GEMINI_UPDATE.TOOL_CALL || sessionUpdate === GEMINI_UPDATE.TOOL_CALL_UPDATE;

  if (!isCall || toolCallId === undefined) return;

  if (kind === COMMAND_KIND) heard.commands.add(toolCallId);

  if (status === undefined || status === null) return;

  if (CALL_UNDER_WAY.has(status)) heard.calls.add(toolCallId);
  else heard.calls.delete(toolCallId);
}

function noteLastMessage(seen: Seen, heard: typeof HeardUpdateSchema.Type) {
  switch (heard.sessionUpdate) {
    case GEMINI_UPDATE.AGENT_MESSAGE_CHUNK:
      seen.lastMessage = heard.messageId ?? undefined;

      return;
    case GEMINI_UPDATE.USER_MESSAGE_CHUNK:
    case GEMINI_UPDATE.TOOL_CALL:
      seen.lastMessage = undefined;
  }
}

const takeForkUpdate = Effect.fnUntraced(function* (
  seen: Seen,
  fork: Fork,
  { params, ...notification }: GeminiNotification,
) {
  if (fork.running !== undefined) hear(fork.running.heard, params.update, yield* monotonicMillis);
  const kind = Option.getOrUndefined(decodeHeardUpdate(params.update))?.sessionUpdate;
  const parent = seen.sessionId;

  if (
    parent === undefined ||
    (kind !== GEMINI_UPDATE.TOOL_CALL && kind !== GEMINI_UPDATE.TOOL_CALL_UPDATE)
  ) {
    return;
  }

  if (fork.running !== undefined) noteForkCall(fork.running.calls, params.update);
  yield* seen.context.sink.emit({ ...notification, params: { ...params, sessionId: parent } });
});

function takeNotification(seen: Seen, method: string, message: Schema.Json): Effect.Effect<void> {
  const update = decodeSessionUpdate(message);

  if (method !== GEMINI_SESSION_UPDATE || Option.isNone(update)) {
    return Effect.logWarning(`agent-runner: skipped agy's ${method} notification`);
  }

  const notification: GeminiNotification = update.value;
  const { sessionId } = notification.params;
  const fork = [...seen.forks.values()].find((each) => each.sessionId === sessionId);

  if (fork !== undefined) return takeForkUpdate(seen, fork, notification);

  if (seen.sessionId !== undefined && seen.sessionId !== sessionId) return Effect.void;
  const heard = decodeHeardUpdate(notification.params.update);

  if (Option.isSome(heard)) noteLastMessage(seen, heard.value);

  if (!seen.posting) {
    if (Option.isSome(heard) && heard.value.sessionUpdate === GEMINI_UPDATE.USER_MESSAGE_CHUNK) {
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
  seen: Seen,
  params: Schema.Json | undefined,
): Effect.Effect<Schema.Json, JsonRpcRequestFailed> {
  const request = decodeRequestPermission(params);

  if (Option.isNone(request)) {
    return Effect.fail(
      new JsonRpcRequestFailed({ detail: "the permission request is unreadable" }),
    );
  }

  const { toolCall, options } = request.value;

  const answer = permissionAnswer(toolCall, seen.rules);

  if (answer === PERMISSION_ANSWER.ALLOW) return selected(options, OPTION_CHOICE.ALLOW);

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

const applyMode = Effect.fn("agent-runner/gemini/applyMode")(function* (launch: GeminiLaunch) {
  const values = configOptionOf(launch.configOptions, CONFIG_OPTION.MODE)?.values ?? [];

  if (!values.includes(ASKING_MODE)) {
    return yield* Effect.logWarning(
      `agent-runner: agy offers no ${ASKING_MODE} mode, so its own stands`,
    );
  }

  yield* chooseOption(launch, CONFIG_OPTION.MODE, ASKING_MODE);
});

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

function agyErrorOf(said: string): string | undefined {
  return AGY_ERROR.test(said) ? said.trim() : undefined;
}

const UNREADABLE_ANSWER: PromptAnswer = {
  stopReason: undefined,
  usage: undefined,
  error: "agy's answer to the prompt is unreadable",
  refused: false,
};

function promptAnswer(
  agent: JsonRpcChild,
  sessionId: string,
  content: readonly Schema.Json[],
): Effect.Effect<PromptAnswer> {
  return agent.request(ACP.PROMPT, { sessionId, prompt: [...content] }, undefined).pipe(
    Effect.match({
      onSuccess: (result) =>
        Option.match(decodePromptResult(result), {
          onNone: () => UNREADABLE_ANSWER,
          onSome: ({ stopReason, usage }) => ({
            stopReason,
            usage: usage ?? undefined,
            error: undefined,
            refused: false,
          }),
        }),
      onFailure: (failure) => ({
        stopReason: undefined,
        usage: undefined,
        error: failure.detail,
        refused: failure.code === JSON_RPC_INTERNAL && STEER_REFUSED.test(failure.detail),
      }),
    }),
  );
}

const follow = Effect.fn("agent-runner/gemini/follow")(function* (
  launch: GeminiLaunch,
  prompt: Prompt,
  content: readonly Schema.Json[],
) {
  const { agent, sessionId, context, signals } = launch;

  const answered = promptAnswer(agent, sessionId, content).pipe(
    Effect.flatMap((answer) =>
      Effect.andThen(
        context.trace.settled,
        Queue.offer(signals, { kind: SIGNAL.PROMPT_ENDED, prompt, ...answer }),
      ),
    ),
  );

  const silent = watchSilence(
    prompt.heard,
    GEMINI_UNANSWERED.SILENCE_MS,
    launch.signals,
    { kind: SIGNAL.PROMPT_SILENT, prompt },
    "the Gemini prompt",
  );

  yield* context.trace.prompted;
  yield* Effect.forkScoped(Effect.andThen(Effect.forkChild(silent), answered), {
    startImmediately: true,
  });
});

const freshHeard = Effect.map(
  monotonicMillis,
  (at): Heard => ({ at, calls: new Set(), commands: new Set(), said: "" }),
);

const sendPrompt = Effect.fn("agent-runner/gemini/sendPrompt")(function* (
  launch: GeminiLaunch,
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
  yield* accepted(launch, outgoing.lines, snapshot);

  const instructions = launch.instructionsDue ? (launch.context.config.instructions ?? "") : "";

  const words = compact ? outgoing.text : yield* withExchanges(launch, outgoing.text);

  const text = compact
    ? COMPACT_COMMAND
    : instructions.length > 0
      ? withInstructions(instructions, words)
      : words;

  const content = yield* contentOf(launch, outgoing, text);
  launch.instructionsDue = compact;
  launch.conversed = true;
  launch.superseded = undefined;

  launch.settledMessage = compact ? undefined : launch.seen.lastMessage;
  launch.seen.lastMessage = undefined;
  const heard = yield* freshHeard;
  const prompt: Prompt = { heard, compact, steered: undefined, answered: false };
  launch.seen.heard = prompt.heard;
  launch.state = { kind: LAUNCH_STATE.PROMPT, prompt, stopping: false };
  yield* follow(launch, prompt, content);
});

const contentOf = Effect.fn("agent-runner/gemini/contentOf")(function* (
  launch: GeminiLaunch,
  outgoing: Outgoing,
  text: string,
) {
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

  return [{ type: "text", text }, ...pictures] satisfies Schema.Json[];
});

const steer = Effect.fn("agent-runner/gemini/steer")(function* (
  launch: GeminiLaunch,
  running: Prompt,
  outgoing: Outgoing,
) {
  yield* accepted(launch, outgoing.lines, undefined);
  const content = yield* contentOf(launch, outgoing, outgoing.text);
  running.heard.said = "";

  const prompt: Prompt = {
    heard: running.heard,
    compact: false,
    steered: { prompt: running, outgoing },
    answered: false,
  };

  launch.state = { kind: LAUNCH_STATE.PROMPT, prompt, stopping: false };
  yield* follow(launch, prompt, content);
});

function steerable(launch: GeminiLaunch, running: Prompt, asked: boolean): boolean {
  const unsettledSteer = running.steered !== undefined && !running.steered.prompt.answered;

  const modelStands = modelIdOf(launch.model, launch.effort) === launch.modelId;

  return (
    !asked && !running.compact && !unsettledSteer && modelStands && launch.waiting.length === 0
  );
}

function forksRunning(launch: GeminiLaunch): boolean {
  return [...launch.seen.forks.values()].some((fork) => fork.running !== undefined);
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

const keepExchanges = Effect.fn("agent-runner/gemini/keepExchanges")(function* (
  launch: GeminiLaunch,
) {
  const underWay = [...launch.seen.forks.values()].flatMap((fork) =>
    fork.running === undefined ? [] : [exchangeOf(fork, fork.running, false)],
  );

  yield* launch.keepExchanges([...launch.exchanges, ...underWay]);
});

const withExchanges = Effect.fn("agent-runner/gemini/withExchanges")(function* (
  launch: GeminiLaunch,
  text: string,
) {
  const { exchanges } = launch;

  if (exchanges.length === 0) return text;
  launch.exchanges = [];

  for (const { thread } of exchanges) launch.threads.add(thread);
  yield* keepExchanges(launch);

  return [text, ...exchanges.map(exchangeWords)].join("\n\n");
});

const promptFork = Effect.fn("agent-runner/gemini/promptFork")(function* (
  launch: GeminiLaunch,
  fork: Fork,
  outgoing: Outgoing,
) {
  yield* accepted(launch, outgoing.lines, undefined);
  const content = yield* contentOf(launch, outgoing, `${outgoing.text}\n\n${FORK_NOTE}`);
  const prompt: ForkPrompt = { heard: yield* freshHeard, calls: new Map(), outgoing };
  fork.running = prompt;
  yield* keepExchanges(launch);

  const ended = (answer: PromptAnswer): Signal => ({
    kind: SIGNAL.FORK_ENDED,
    fork,
    prompt,
    answer,
  });

  const silent = watchSilence(
    prompt.heard,
    GEMINI_UNANSWERED.SILENCE_MS,
    launch.signals,
    ended({ ...UNREADABLE_ANSWER, error: GEMINI_SILENT_DETAIL }),
    "a forked Gemini prompt",
  );

  const answered = promptAnswer(launch.agent, fork.sessionId, content).pipe(
    Effect.flatMap((answer) => Queue.offer(launch.signals, ended(answer))),
  );

  yield* Effect.forkScoped(Effect.andThen(Effect.forkChild(silent), answered), {
    startImmediately: true,
  });
});

const openFork = Effect.fn("agent-runner/gemini/openFork")(function* (
  launch: GeminiLaunch,
  thread: string,
) {
  const { proxy, settledMessage, sessionId } = launch;

  if (
    proxy === undefined ||
    settledMessage === undefined ||
    launch.seen.rules.mode !== PERMISSION_MODE.FULL_ACCESS
  ) {
    return undefined;
  }

  const made = yield* launch.agent
    .request(
      ACP.SESSION_FORK,
      {
        sessionId,
        cwd: launch.context.config.cwd,
        mcpServers: [],
        _meta: { jetbrains: { air: { fork: { messageId: settledMessage } } } },
      },
      REQUEST_TIMEOUT.DEFAULT,
    )
    .pipe(Effect.map(decodeSessionOpened), Effect.option, Effect.map(Option.flatten));

  if (Option.isNone(made)) {
    yield* Effect.logWarning("agent-runner: agy made no fork, so the message joins the turn");

    return undefined;
  }

  const fork: Fork = { sessionId: made.value.sessionId, thread, running: undefined, waiting: [] };
  proxy.speakAs(fork.sessionId, sessionId);
  launch.seen.forks.set(thread, fork);

  return fork;
});

const takenByFork = Effect.fn("agent-runner/gemini/takenByFork")(function* (
  launch: GeminiLaunch,
  thread: string | undefined,
  outgoing: Outgoing,
) {
  const { state } = launch;

  if (thread === undefined || launch.threads.has(thread)) return false;

  if (state.kind === LAUNCH_STATE.PROMPT && (state.stopping || state.prompt.compact)) return false;
  const standing = launch.seen.forks.get(thread);

  if (standing?.running !== undefined) {
    standing.waiting.push(outgoing);

    return true;
  }

  if (state.kind === LAUNCH_STATE.IDLE) return false;
  const fork = standing ?? (yield* openFork(launch, thread));

  if (fork === undefined) return false;
  yield* promptFork(launch, fork, outgoing);

  return true;
});

const closeFork = Effect.fn("agent-runner/gemini/closeFork")(function* (
  launch: GeminiLaunch,
  fork: Fork,
) {
  launch.seen.forks.delete(fork.thread);
  launch.threads.add(fork.thread);
  yield* launch.agent
    .request(ACP.SESSION_CLOSE, { sessionId: fork.sessionId }, REQUEST_TIMEOUT.DEFAULT)
    .pipe(Effect.ignore, Effect.forkScoped);
});

const retireForks = Effect.fn("agent-runner/gemini/retireForks")(function* (launch: GeminiLaunch) {
  const settled = [...launch.seen.forks.values()].filter((fork) => fork.running === undefined);
  yield* Effect.forEach(settled, (fork) => closeFork(launch, fork), { discard: true });
});

const cancelForks = Effect.fn("agent-runner/gemini/cancelForks")(function* (launch: GeminiLaunch) {
  for (const fork of launch.seen.forks.values()) {
    if (fork.waiting.length > 0) launch.threads.add(fork.thread);
    launch.waiting.push(...fork.waiting);
    fork.waiting = [];

    if (fork.running !== undefined) {
      yield* launch.agent.notify(ACP.CANCEL, { sessionId: fork.sessionId });
    }
  }
});

const takeForkEnded = Effect.fn("agent-runner/gemini/takeForkEnded")(function* (
  launch: GeminiLaunch,
  { fork, prompt, answer }: Extract<Signal, { kind: typeof SIGNAL.FORK_ENDED }>,
) {
  if (fork.running !== prompt) return undefined;
  fork.running = undefined;
  launch.forkUsage = usageAdded(launch.forkUsage, answer.usage);
  yield* Effect.logInfo(
    `agent-runner: a fork read ${answer.usage?.cachedReadTokens ?? 0} cached and ${answer.usage?.inputTokens ?? 0} uncached input tokens`,
  );
  const waiting = fork.waiting;
  fork.waiting = [];

  const error =
    answer.error ??
    (answer.stopReason === STOP_CANCELED ? undefined : agyErrorOf(prompt.heard.said));

  if (error !== undefined) {
    yield* Effect.logWarning(
      "agent-runner: a fork failed, so its message goes to the main session",
    );
    yield* launch.agent.notify(ACP.CANCEL, { sessionId: fork.sessionId });
    yield* closeFork(launch, fork);
    yield* keepExchanges(launch);
    const handed = merged([prompt.outgoing, ...waiting]);

    yield* handToParent(
      launch,
      prompt.calls.size === 0
        ? handed
        : {
            ...handed,
            text: `${handed.text}\n\n${exchangeWords(exchangeOf(fork, prompt, false))}`,
          },
      false,
    );

    return undefined;
  }

  launch.exchanges = [
    ...launch.exchanges,
    exchangeOf(fork, prompt, answer.stopReason !== STOP_CANCELED),
  ];
  yield* keepExchanges(launch);

  if (waiting.length > 0) {
    yield* promptFork(launch, fork, merged(waiting));

    return undefined;
  }

  const parentDone = launch.state.kind === LAUNCH_STATE.IDLE && !launch.state.warm;

  return parentDone && !forksRunning(launch) ? yield* settle(launch) : undefined;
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
  yield* cancelForks(launch);
  yield* launch.agent.notify(ACP.CANCEL, { sessionId: launch.sessionId });
  yield* awaitCancel(launch.signals, { kind: SIGNAL.CANCEL_UNANSWERED, prompt });
});

const handToParent = Effect.fn("agent-runner/gemini/handToParent")(function* (
  launch: GeminiLaunch,
  outgoing: Outgoing,
  asked: boolean,
) {
  const { state } = launch;

  if (state.kind === LAUNCH_STATE.IDLE) return yield* sendPrompt(launch, [outgoing], false);

  if (!state.stopping && steerable(launch, state.prompt, asked)) {
    return yield* steer(launch, state.prompt, outgoing);
  }

  launch.waiting.push(outgoing);

  return undefined;
});

const takeMessage = Effect.fn("agent-runner/gemini/takeMessage")(function* (
  launch: GeminiLaunch,
  line: Extract<InputLine, { type: typeof INPUT_LINE.MESSAGE }>,
) {
  yield* launch.context.trace.taken;
  const outgoing = outgoingOf(line.uuid ?? randomUUID(), line.content);

  if (line.compact !== true && (yield* takenByFork(launch, line.thread, outgoing))) {
    return undefined;
  }

  const asked = (yield* Ref.get(launch.approvals.waiting)).size > 0;
  yield* denyForMessage(launch.approvals, line.content);

  if (launch.lost) {
    const opening = line.uuid === undefined ? undefined : yield* launch.snapshot(line.uuid);
    yield* accepted(launch, outgoing.lines, opening);

    return ended(RUNNER_END.FAILED, GEMINI_SESSION_LOST_DETAIL);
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

  if (line.thread !== undefined) launch.threads.add(line.thread);
  yield* handToParent(launch, outgoing, asked);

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

  if (state.kind !== LAUNCH_STATE.PROMPT) {
    yield* cancelForks(launch);

    return launch.waiting.length === 0 ? ended(RUNNER_END.STOPPED) : yield* settle(launch);
  }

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

  if (forksRunning(launch)) return undefined;

  if (launch.forkUsage !== undefined) {
    yield* sayEnded(launch, STOP_DONE, undefined, false);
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

  yield* retireForks(launch);
  launch.threads.clear();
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

const sayQuota = Effect.fn("agent-runner/gemini/sayQuota")(function* (
  launch: GeminiLaunch,
  failed: boolean,
) {
  if (launch.readUsage === undefined) return;
  const windows = yield* launch.readUsage;

  if (windows === undefined) return;
  yield* launch.context.sink.emit({
    type: GEMINI_EVENT.QUOTA,
    windows,
    ...(failed ? { failed: true } : undefined),
  });
});

const sayEnded = Effect.fn("agent-runner/gemini/sayEnded")(function* (
  launch: GeminiLaunch,
  stopReason: string,
  own: Usage | undefined,
  compact: boolean,
) {
  const usage = usageAdded(own, launch.forkUsage);
  launch.forkUsage = undefined;

  yield* launch.context.sink.emit({
    type: GEMINI_EVENT.PROMPT_ENDED,
    sessionId: launch.sessionId,
    stopReason,
    ...(usage === undefined ? undefined : { usage }),
    ...(compact ? { compact: true } : undefined),
  });
});

const announceEnded = Effect.fn("agent-runner/gemini/announceEnded")(function* (
  launch: GeminiLaunch,
  prompt: Prompt,
  stopReason: string | undefined,
  usage: Usage | undefined,
) {
  const superseded = launch.superseded;
  launch.superseded = undefined;
  const reason = stopReason ?? superseded?.stopReason;
  const total = usageAdded(superseded?.usage, usage);

  if (reason === undefined) return;

  yield* sayEnded(launch, reason, total, prompt.compact);
});

const takePromptEnded = Effect.fn("agent-runner/gemini/takePromptEnded")(function* (
  launch: GeminiLaunch,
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
    launch.waiting.unshift(steered.outgoing);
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
  launch.seen.heard = undefined;

  if (prompt.compact) launch.seen.lastMessage = undefined;
  const stopReason = refusedSteer ? launch.superseded?.stopReason : signal.stopReason;
  yield* announceEnded(
    launch,
    prompt,
    refusedSteer ? undefined : signal.stopReason,
    refusedSteer ? undefined : signal.usage,
  );

  if (state.stopping) {
    const waiting = launch.waiting;
    launch.waiting = [];

    if (waiting.length === 0) return ended(RUNNER_END.STOPPED);
    yield* sendPrompt(launch, waiting, false);

    return undefined;
  }

  const error = refusedSteer
    ? undefined
    : (signal.error ?? (stopReason === STOP_CANCELED ? undefined : agyErrorOf(prompt.heard.said)));

  yield* sayQuota(launch, error !== undefined);

  if (error !== undefined) return ended(RUNNER_END.FAILED, error);

  if (stopReason === STOP_CANCELED) {
    return ended(RUNNER_END.FAILED, "agy canceled the turn");
  }

  return yield* settle(launch);
});

const USAGE_FIELDS = Struct.keys(UsageSchema.fields);

function usageAdded(before: Usage | undefined, after: Usage | undefined): Usage | undefined {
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

function turnOf(launch: GeminiLaunch, prompt: Prompt) {
  const { state } = launch;
  const current = state.kind === LAUNCH_STATE.PROMPT && state.prompt === prompt;

  return { current, stopping: current && state.stopping };
}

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
      return Effect.succeed(wentSilent(turnOf(launch, signal.prompt), GEMINI_SILENT_DETAIL));

    case SIGNAL.EXITED:
      return Effect.succeed(ended(RUNNER_END.FAILED, exitedDetailOf(signal.stderrTail)));

    case SIGNAL.CUT_OFF:
      return Effect.succeed(ended(RUNNER_END.FAILED, signal.why));
  }
}

function exitedDetailOf(stderrTail: string): string {
  const tail = stderrTail.trim();

  return tail === "" ? "agy exited" : `agy exited: ${tail}`;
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
  agent: JsonRpcChild,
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

const openLaunch = Effect.fn("agent-runner/gemini/openLaunch")(function* (
  context: LaunchContext<GeminiConfig>,
  login: Login,
  home: string,
  approvals: Approvals,
  machineHome: string,
) {
  const { config, env, bearer } = context;
  const snapshots = yield* CheckoutSnapshots;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const signals = yield* Queue.unbounded<Signal>();
  const stopped = yield* Deferred.make<string>();
  yield* context.cutOff.pipe(
    Effect.tap((why) => Deferred.succeed(stopped, why)),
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
      servers: servers.map((server) => server.name),
      allowedCommands: config.allowedCommands ?? [],
      allowedForAgent,
    },
    allowedForAgent,
    posting: false,
    replayedMember: false,
    heard: undefined,
    sessionId: undefined,
    lastMessage: undefined,
    forks: new Map(),
  };

  const plan = agyToolPlanFor(servers, config.toolLists);

  if (plan === undefined) return yield* new GeminiFailed({ detail: GEMINI_TOOLS_MISSING_DETAIL });

  const opened = yield* context.trace.step(
    RUNNER_SPAN.CLI,
    Effect.gen(function* () {
      const executable =
        login.kind === GEMINI_LOGIN.MACHINE ? config.executable : yield* installAgy(env);

      if (executable === undefined) {
        return yield* new GeminiFailed({ detail: NO_EXECUTABLE });
      }

      if (login.kind === GEMINI_LOGIN.MACHINE) {
        yield* Effect.try({
          try: () => copyMachineSignIn(machineHome, home),
          catch: (cause) =>
            new GeminiFailed({
              detail: `this machine's agy sign-in could not be copied: ${detailOf(cause)}`,
            }),
        });
      }

      if (login.kind === GEMINI_LOGIN.PLAN) {
        yield* Effect.try({
          try: () => writePlanSignIn(env, home),
          catch: (cause) =>
            new GeminiFailed({
              detail: `agy's plan sign-in could not be written: ${detailOf(cause)}`,
            }),
        });
      }

      yield* Effect.try({
        try: () => writeSettings(home, login.kind),
        catch: (cause) =>
          new GeminiFailed({ detail: `agy's settings could not be written: ${detailOf(cause)}` }),
      });

      const bashEnv = yield* Effect.try({
        try: () => writeBashEnv(env[GEMINI_BASE_URL]),
        catch: (cause) =>
          new GeminiFailed({ detail: `agy's shell file could not be written: ${detailOf(cause)}` }),
      });

      yield* Effect.addFinalizer(() =>
        Effect.sync(() => rmSync(join(bashEnv, ".."), { recursive: true, force: true })),
      );

      const listed = join(bashEnv, "..", "listed");

      yield* Effect.try({
        try: () => mkdirSync(listed, { mode: 0o700 }),
        catch: (cause) =>
          new GeminiFailed({ detail: `agy's relay folder could not be made: ${detailOf(cause)}` }),
      });

      yield* Effect.try({
        try: () => writeAgyMcpConfig(home, plan, AGY_RELAY, { bearer, listed }),
        catch: (cause) =>
          new GeminiFailed({ detail: `agy's MCP config could not be written: ${detailOf(cause)}` }),
      });

      yield* Effect.addFinalizer(() =>
        Effect.try(() => clearAgyRelayAccess(home, { listed })).pipe(Effect.ignore),
      );

      yield* Effect.try({
        try: () => writeAgyContext(home, config.cwd, AGY_RELAY),
        catch: (cause) =>
          new GeminiFailed({
            detail: `agy's AGENTS.md rules could not be written: ${detailOf(cause)}`,
          }),
      });

      const proxy =
        config.manager === true && login.kind === GEMINI_LOGIN.API_KEY
          ? yield* openAgySessionProxy(env[GEMINI_BASE_URL]).pipe(
              Effect.mapError(
                ({ detail }) =>
                  new GeminiFailed({ detail: `agy's session proxy could not open: ${detail}` }),
              ),
            )
          : undefined;

      const agent = yield* spawnJsonRpc(
        AGY,
        {
          executable,
          args: agyArgs(home),
          cwd: config.cwd,
          env: agyEnvironment(env, login, bashEnv, proxy?.url ?? env[GEMINI_BASE_URL]),
        },
        {
          onNotification: (method, message) => takeNotification(seen, method, message),
          onRequest: (request) =>
            request.method === ACP.REQUEST_PERMISSION
              ? answerPermission(seen, request.params)
              : undefined,
          onExit: (stderrTail) =>
            Deferred.succeed(stopped, exitedDetailOf(stderrTail)).pipe(
              Effect.andThen(Queue.offer(signals, { kind: SIGNAL.EXITED, stderrTail })),
            ),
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
      const forks = capabilities?.sessionCapabilities?.fork !== undefined;

      const stoppedBeforeSession = Option.getOrUndefined(yield* Deferred.poll(stopped));

      if (stoppedBeforeSession !== undefined) {
        return yield* new GeminiFailed({ detail: yield* stoppedBeforeSession });
      }

      const session = yield* Effect.raceFirst(
        openSession(agent, config, loads),
        Deferred.await(stopped).pipe(
          Effect.flatMap((detail) => Effect.fail(new GeminiFailed({ detail }))),
        ),
      );

      const unlisted = yield* agyServersUnlisted(
        listed,
        plan.servers.map(({ server }) => server.name),
        Deferred.await(stopped).pipe(Effect.asVoid),
      );

      const why = Option.getOrUndefined(yield* Deferred.poll(stopped));

      if (why !== undefined) return yield* new GeminiFailed({ detail: yield* why });

      if (unlisted.includes(MCP_SERVER)) {
        return yield* new GeminiFailed({ detail: GEMINI_TOOLS_MISSING_DETAIL });
      }

      for (const server of unlisted) {
        yield* Effect.logWarning(
          `agent-runner: agy had not listed ${server}'s tools as it started`,
        );
      }

      return { agent, images, session, executable, proxy: forks ? proxy : undefined };
    }),
  );

  seen.sessionId = opened.session.sessionId;

  const launch: GeminiLaunch = {
    seen,
    context,
    signals,
    agent: opened.agent,
    approvals,
    sessionId: opened.session.sessionId,
    lost: opened.session.lost,
    images: opened.images,
    proxy: opened.proxy,
    threads: new Set(),
    settledMessage: undefined,
    forkUsage: undefined,
    exchanges: readForkExchanges(home, opened.session.sessionId),
    keepExchanges: (exchanges) =>
      Effect.try(() => writeForkExchanges(home, opened.session.sessionId, exchanges)).pipe(
        Effect.catch((failure) =>
          Effect.logWarning(
            `agent-runner: the forks' exchanges were not kept: ${detailOf(failure.cause)}`,
          ),
        ),
      ),
    state: { kind: LAUNCH_STATE.IDLE, warm: config.warm === true },
    waiting: [],
    compactNext: undefined,
    superseded: undefined,
    inputClosed: false,
    model: config.model,
    effort: config.effort,
    modelId: "",
    configOptions: opened.session.configOptions,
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
    readUsage:
      login.kind === GEMINI_LOGIN.PLAN
        ? readAgyUsage(opened.executable, usageEnvironment(env, home)).pipe(
            Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
          )
        : undefined,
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

const control = Effect.fn("agent-runner/gemini/control")(
  function* (launch: GeminiLaunch) {
    return yield* controlLoop({
      signals: launch.signals,
      config: launch.context.config,
      warm: () => launch.state.kind === LAUNCH_STATE.IDLE && launch.state.warm,
      take: (signal: Signal) => takeSignal(launch, signal),
    });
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
    Effect.flatMap((signal) =>
      signal.kind === SIGNAL.PROMPT_ENDED
        ? announceEnded(launch, prompt, signal.stopReason, signal.usage)
        : Effect.void,
    ),
  );
}

const closeLaunch = Effect.fn("agent-runner/gemini/closeLaunch")(function* (
  launch: GeminiLaunch,
  outcome: LaunchOutcome,
) {
  const { state } = launch;
  yield* keepExchanges(launch);
  yield* cancelForks(launch);

  if (state.kind === LAUNCH_STATE.PROMPT) {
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

  const apiKey = env[RUNNER_ENV.GEMINI_API_KEY];

  const login: Login | undefined = runsOnHost(env)
    ? { kind: GEMINI_LOGIN.MACHINE }
    : config.plan === true
      ? { kind: GEMINI_LOGIN.PLAN }
      : apiKey === undefined || apiKey === ""
        ? undefined
        : { kind: GEMINI_LOGIN.API_KEY, apiKey };

  if (login === undefined) return ended(RUNNER_END.FAILED, NO_KEY);
  const machineHome = env.HOME;

  if (machineHome === undefined || machineHome === "") return ended(RUNNER_END.FAILED, NO_HOME);

  const home =
    login.kind === GEMINI_LOGIN.MACHINE ? join(dirname(config.cwd), AGY_HOST_HOME) : machineHome;

  const approvals = yield* openApprovals(context.sink);

  const outcome = yield* Effect.gen(function* () {
    const opened = yield* openLaunch(context, login, home, approvals, machineHome).pipe(
      Effect.result,
    );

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
