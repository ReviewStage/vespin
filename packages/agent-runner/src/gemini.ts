/**
 * gemini.ts -- one launch of Gemini for an agent: Google's Antigravity CLI (`agy acp`, pinned and unmodified) fetched and checked where the sandbox lacks it, spawned on the account's Gemini API key in the cloud, spoken to over ACP on its stdio, its conversation made or loaded, the service's lines turned into prompts and cancels, every update it writes posted out, its tool calls answered as the agent's mode says, and the launch ended, or kept warm, once the agent's turn is over.
 *
 * One controller fiber owns the launch's state and acts on one signal at a
 * time, as Cursor's does (`cursor.ts`): a line the service wrote, a prompt
 * answered, `agy` gone. `agy`'s notifications are posted by the reader as it
 * writes them (`acp.ts`), so their order is its own; the controller only
 * decides.
 *
 * Turns. A message with no prompt going is sent as one (`session/prompt`),
 * which takes it as ACCEPTED says, the checkout recorded before it where it
 * opens the agent's turn. `agy` takes nothing into a prompt going, so a
 * message sent meanwhile waits, merged with any others, and goes as the next
 * prompt once that one is answered. The agent's turn is over once a prompt
 * is answered with none left waiting: the launch ends as `turn_ended`, or,
 * where the config asks it to stay warm, posts IDLE and waits for the
 * service's next message (`RUNNER_WARM`). A message line marked `compact`
 * runs `agy`'s own `/compact` as a prompt of its own once no prompt goes;
 * a conversation with nothing in it has nothing to compact, so its turn is
 * over at once. A line marked `goal` goes as words, as it does to a runner
 * from before the mark, and a leading slash command in a message is `agy`'s
 * to run. A Stop cancels the prompt going (`session/cancel`), and ends the
 * launch as `stopped` once `agy` answers it, or within
 * `RUNNER_CONTROL.ANSWER_MS` where it never does. A prompt `agy` fails, or
 * cancels with no Stop, ends the launch as `failed` with its words, as does
 * `agy` exiting. A prompt that hears nothing for
 * `GEMINI_UNANSWERED.SILENCE_MS` while none of its tool calls runs or waits
 * on the member ends the launch as `failed` too (`watchSilence`), as
 * Cursor's does, though for longer (`GEMINI_UNANSWERED`). Each prompt's
 * answer, its `stopReason` and `usage` as `agy` counted them, is posted as
 * `GEMINI_EVENT.PROMPT_ENDED`, marked `compact` where it answered a
 * compaction.
 *
 * Conversations. A config naming `agy`'s `session` loads it
 * (`session/load`), and `agy` replays its history as it loads, which the
 * launch reads but never posts again. A session `agy` no longer holds, as
 * on a sandbox made anew on an empty drive, is said lost: the launch takes
 * its first message, opening the turn, and ends `FAILED` with
 * `GEMINI_SESSION_LOST_DETAIL`, which the service goes on with in a fresh
 * session handed the agent's steps so far. Its sessions stand on the agent's drive, linked from its home
 * (`AGY_FOLDER`), so a stop alone loses none. `agy` opens a
 * session on a model of its own choosing, and a load resets it, so the
 * launch sets the agent's model and thinking level (`session/set_model`,
 * `gemini-4-neon-high`) after each open, and again before a prompt where a
 * model line changed them.
 *
 * Instructions. Our coder instructions lead the first prompt a
 * conversation is sent, and the first after it is compacted, as Cursor's
 * do: a conversation made anew, or one whose replayed history holds no
 * message of the member's, has them due.
 *
 * Modes. `agy` is never handed `--dangerously-skip-permissions`, so every
 * call it does not run on its own reaches the launch as ACP's
 * `session/request_permission`, which `gemini-permissions.ts` answers by the
 * agent's mode: at once, or held for the member as every harness's asks are
 * (`approvals.ts`). A message the member sends while one waits denies it
 * and goes as the next prompt, since a refusal ends `agy`'s turn; a Stop or
 * the launch's end withdraws it.
 *
 * Secrets. `agy` runs on the account's key from `GEMINI_API_KEY`, the
 * provider `settings.json` names (`modelProvider: "gemini"`); in the cloud
 * the key is a placeholder, swapped for the real one at the firewall on
 * Google's API. `agy` is handed none of the runner's other credentials, nor
 * its bearer but as our MCP servers' header. Its commands run under bash,
 * which reads `BASH_ENV` before each, so a file there takes the key out of
 * every command's environment; it stays readable at `/proc/<agy pid>/environ`,
 * as the runner's own environment does beside every harness. A launch on
 * the member's Google AI plan (`plan`) is handed no key: `agy` runs on the
 * sign-in its own login wrote, which the service wrote into its folder
 * under HOME before the config, its token file kept as a file
 * (`AGY_CLI_FORCE_FILE_TOKEN_STORAGE`), and its settings name no provider.
 * `agy` refreshes that sign-in itself; where it cannot sign in on it, as on
 * a grant Google revoked, the launch ends in words that ask for a new one
 * (`GEMINI_PLAN_SIGNED_OUT_DETAIL`). `agy` runs in the cloud's sandbox
 * alone: no Mac or host is handed a Gemini config.
 */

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
import { type LaunchContext, type LaunchOutcome, runsOnHost, toolEnvOf } from "./launch.js";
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
  GEMINI_UNANSWERED,
  type GeminiConfig,
  type GeminiEffort,
  type GeminiNotification,
  INPUT_LINE,
  type InputLine,
  InputLineSchema,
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

/** The ACP methods the launch speaks, as `agy` spells them. */
const ACP = {
  INITIALIZE: "initialize",
  SESSION_NEW: "session/new",
  SESSION_LOAD: "session/load",
  SET_MODEL: "session/set_model",
  PROMPT: "session/prompt",
  CANCEL: "session/cancel",
  REQUEST_PERMISSION: "session/request_permission",
} as const;

/** The ACP version the launch speaks, the one `agy` answers. */
const ACP_PROTOCOL_VERSION = 1;

/** `agy`'s error code for a session it does not hold. */
const SESSION_NOT_FOUND = -32002;

/** The kinds of session update the launch reads, as ACP spells them. */
const UPDATE = {
  USER_MESSAGE_CHUNK: "user_message_chunk",
  AGENT_MESSAGE_CHUNK: "agent_message_chunk",
  AGENT_THOUGHT_CHUNK: "agent_thought_chunk",
  TOOL_CALL: "tool_call",
  TOOL_CALL_UPDATE: "tool_call_update",
} as const;

/** A tool call's statuses that say it has not ended: waiting on its permission, or running. */
const CALL_UNDER_WAY: ReadonlySet<string> = new Set(["pending", "in_progress"]);

/** A prompt's `stopReason` for a turn `agy` canceled. */
const STOP_CANCELED = "cancelled";

/** The kinds of option `agy` offers a permission request, as ACP spells them. */
const OPTION_KIND = {
  ALLOW_ONCE: "allow_once",
  REJECT_ONCE: "reject_once",
} as const;

/** A permission request's answer where the prompt was canceled, as ACP spells it. */
const CANCELED_OUTCOME = { outcome: { outcome: "cancelled" } } as const;

/** `agy`'s own command that compacts the conversation, sent as a prompt's words. */
const COMPACT_COMMAND = "/compact";

/** `agy acp`'s argv: ACP on stdio, telemetry off. */
const AGY_ARGS = ["acp", "--disable-telemetry"] as const;

/** What `agy` is handed of its own switches: its self-updater off, since the pin is the build it runs. */
const AGY_ENV = { AGY_CLI_DISABLE_AUTO_UPDATE: "1" } as const;

/** How long a request waits on `agy`'s answer: an open, which may start its MCP servers, the longer. A prompt waits as long as its turn runs. */
const REQUEST_TIMEOUT = {
  OPEN: Duration.minutes(2),
  DEFAULT: Duration.seconds(30),
} as const;

/**
 * How long the launch waits on `agy`'s install before it ends the launch,
 * the install's process killed: a first launch fetches about 100 MB from
 * Google, and a stalled fetch must not hold the launch past the service's
 * progress deadline without its last event.
 */
const INSTALL_TIMEOUT = Duration.minutes(5);

/** Where `agy` keeps its settings, under the home it runs in. */
const SETTINGS = { FOLDER: AGY_FOLDER.IN_HOME, FILE: "settings.json" } as const;

/**
 * How `agy` signs in to Gemini: on the account's API key, the provider its
 * settings name, or on the member's Google AI plan, the sign-in `agy`'s own
 * login wrote, which the service wrote into its folder before the config,
 * whose settings name no provider, so `agy` reads its token file.
 */
const GEMINI_LOGIN = { API_KEY: "api_key", PLAN: "plan" } as const;

type GeminiLogin = (typeof GEMINI_LOGIN)[keyof typeof GEMINI_LOGIN];

/** The launch's login: the key it runs on, or the plan, whose sign-in is a file of `agy`'s. */
type Login =
  | { readonly kind: typeof GEMINI_LOGIN.API_KEY; readonly apiKey: string }
  | { readonly kind: typeof GEMINI_LOGIN.PLAN };

/** The setting that names the API key's provider, which a plan's launch leaves out, since a key's launch in the same home may have written it. */
const PROVIDER_SETTING = "modelProvider";

/** The settings each login has `agy` read, beside whatever it keeps there itself. */
const LOGIN_SETTINGS: Record<GeminiLogin, Record<string, string>> = {
  [GEMINI_LOGIN.API_KEY]: { [PROVIDER_SETTING]: "gemini" },
  [GEMINI_LOGIN.PLAN]: {},
};

/**
 * What a plan's sign-in `agy` could not use says, in its words: the open's
 * refusal with no sign-in it takes (STAG-7965), and Google's refusal of a
 * grant revoked or lapsed as Go's OAuth client words it, each `agy`'s own
 * sign-in's alone, never a word another service, as an MCP server, answers
 * a refusal of its own with. Note that the
 * grant's refusal is read from Google's OAuth documentation, not yet from
 * `agy` on a real plan, so each is matched anywhere in its error.
 */
const PLAN_SIGNED_OUT = /Authentication required|invalid_grant|Token has been expired or revoked/i;

/** The switch that keeps `agy`'s sign-in in its token file, since a sandbox has no keyring. */
const PLAN_AGY_ENV = { AGY_CLI_FORCE_FILE_TOKEN_STORAGE: "true" } as const;

/** The runner's own variables `agy` is never handed: the bearer, and every other account's credential. */
const WITHHELD_FROM_AGY = [
  RUNNER_ENV.BEARER,
  RUNNER_ENV.CLAUDE_TOKEN,
  RUNNER_ENV.API_KEY,
  RUNNER_ENV.OPENAI_API_KEY,
  RUNNER_ENV.CURSOR_API_KEY,
] as const;

/** The variable bash reads a file of before each command it runs. */
const BASH_ENV = "BASH_ENV";

/** What a launch with no key to run Gemini on ends with. */
const NO_KEY = "no Gemini API key was handed to the launch";

/** What a launch whose sandbox gave the runner no home ends with. */
const NO_HOME = "the launch's environment names no HOME for agy";

/** Why a step of the launch failed, which ends it. */
class GeminiFailed extends Data.TaggedError("GeminiFailed")<{ readonly detail: string }> {}

/** The words of a failure. */
function detailOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

const InitializeResultSchema = Schema.Struct({
  agentCapabilities: Schema.optionalKey(
    Schema.Struct({
      promptCapabilities: Schema.optionalKey(
        Schema.Struct({ image: Schema.optionalKey(Schema.Boolean) }),
      ),
    }),
  ),
});

const SessionOpenedSchema = Schema.Struct({ sessionId: Schema.String });

const PromptResultSchema = Schema.Struct({
  stopReason: Schema.String,
  usage: Schema.optionalKey(Schema.Json),
});

const RequestPermissionSchema = Schema.Struct({
  toolCall: AgyToolCallSchema,
  options: Schema.Array(Schema.Struct({ optionId: Schema.String, kind: Schema.String })),
});

/** A `session/update` notification as the launch posts and hears it. */
const SessionUpdateSchema = Schema.Struct({
  jsonrpc: Schema.optionalKey(Schema.Literal("2.0")),
  method: Schema.Literal(GEMINI_SESSION_UPDATE),
  params: Schema.Struct({ sessionId: Schema.String, update: Schema.Json }),
});

/** What the launch reads of an update to hear it: its kind, and the call and status it names. */
const HeardUpdateSchema = Schema.Struct({
  sessionUpdate: Schema.String,
  toolCallId: Schema.optionalKey(Schema.String),
  status: Schema.optionalKey(Schema.NullOr(Schema.String)),
});

const decodeSettings = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.Json)),
);

const decodeInitialize = Schema.decodeUnknownOption(InitializeResultSchema);
const decodeSessionOpened = Schema.decodeUnknownOption(SessionOpenedSchema);
const decodePromptResult = Schema.decodeUnknownOption(PromptResultSchema);
const decodeRequestPermission = Schema.decodeUnknownOption(RequestPermissionSchema);
const decodeSessionUpdate = Schema.decodeUnknownOption(SessionUpdateSchema);
const decodeHeardUpdate = Schema.decodeUnknownOption(HeardUpdateSchema);

/** What a prompt's silence is read from: when it last heard an update, on `monotonicMillis`, and its tool calls under way. */
interface Heard {
  at: number;
  readonly calls: Set<string>;
}

/** One prompt sent: what its silence is read from, and whether it compacts the conversation. */
interface Prompt {
  readonly heard: Heard;
  readonly compact: boolean;
}

/** What the controller acts on, one at a time. */
const SIGNAL = {
  LINE: "line",
  INPUT_CLOSED: "input_closed",
  PROMPT_ENDED: "prompt_ended",
  /** A Stop's cancel left the prompt going past `RUNNER_CONTROL.ANSWER_MS`. */
  CANCEL_UNANSWERED: "cancel_unanswered",
  /** A prompt heard nothing for `GEMINI_UNANSWERED.SILENCE_MS` with none of its tool calls under way. */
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
      /** `agy`'s reason, where it answered; none where the request failed, with why. */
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

/** Where the launch stands: idle, warm where its turn is over and its IDLE posted or it started warm; or a prompt going, stopping once a Stop canceled it. */
type LaunchState =
  | { readonly kind: typeof LAUNCH_STATE.IDLE; readonly warm: boolean }
  | {
      readonly kind: typeof LAUNCH_STATE.PROMPT;
      readonly prompt: Prompt;
      readonly stopping: boolean;
    };

const IDLE: LaunchState = { kind: LAUNCH_STATE.IDLE, warm: false };

/** A message the service sent, as `agy` takes it, and the service's lines it carries: one, or several merged into one prompt. */
interface Outgoing {
  readonly lines: readonly string[];
  readonly text: string;
  readonly images: readonly { readonly data: string; readonly mimeType: string }[];
}

/**
 * What the reader and the request handler share with the controller: where
 * events and signals go, the asks, the rules a call is answered by, whether
 * updates are posted yet (not while a load replays history), whether the
 * replay held a message of the member's, and the prompt going's silence.
 */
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

/** The launch's state, which the controller alone changes. */
interface GeminiLaunch {
  readonly seen: Seen;
  readonly context: LaunchContext<GeminiConfig>;
  readonly signals: Queue.Queue<Signal>;
  readonly agent: AcpAgent;
  readonly approvals: Approvals;
  readonly sessionId: string;
  /** Whether `agy` no longer held the session the config named, which the launch's first message ends it on (`GEMINI_SESSION_LOST_DETAIL`). */
  readonly lost: boolean;
  /** Whether `agy` takes pictures in a prompt. */
  readonly images: boolean;
  state: LaunchState;
  /** Messages for the next prompt. */
  waiting: Outgoing[];
  /** A compaction the service asked for while a prompt went, run once none does; several asked meanwhile are one, each line said taken. */
  compactNext: Outgoing | undefined;
  /** Whether the service closed stdin: no message can come, so a turn over ends the launch rather than keeping it warm. */
  inputClosed: boolean;
  model: string;
  effort: GeminiEffort;
  /** The model id `agy` was last set to. */
  modelId: string;
  instructionsDue: boolean;
  /** Whether the conversation holds anything to compact. */
  conversed: boolean;
  /** The service's lines this launch has said it took, each said once. */
  readonly accepted: Set<string>;
  /** Whether the agent's turn is under way, as the service holds it: a prompt that goes on for it records no checkout. */
  open: boolean;
  readonly snapshot: (lineId: string) => Effect.Effect<CheckoutSnapshot | undefined>;
  /** The snapshot the turn under way opened on, until its end reads the turn's files from it. */
  opening: string | undefined;
  readonly filesSince: (from: string) => Effect.Effect<TurnFilesSummary | undefined>;
}

/** Ends the launch: the outcome the controller's loop stops on. */
function ended(end: RunnerEnd, failure = ""): LaunchOutcome {
  return { end, failure };
}

/** `agy`'s id for a model at a thinking level. */
function modelIdOf(model: string, effort: GeminiEffort): string {
  return `${model}-${effort}`;
}

/** Whether an effort a model line names is one `agy` takes. */
function isGeminiEffort(effort: string): effort is GeminiEffort {
  return Object.values<string>(GEMINI_EFFORT).includes(effort);
}

/**
 * Milliseconds on the monotonic clock, which a prompt's silence is measured
 * on. Note that the wall clock is not, because a clock set forward would
 * count as silence and end a prompt that just spoke.
 */
const monotonicMillis = Effect.map(Clock.monotonicTimeNanos, (nanos) => Number(nanos / 1_000_000n));

/** A message line's blocks as `agy` takes them: its words joined, and its pictures. */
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

/** Messages merged into one prompt, in order. */
function merged(messages: readonly Outgoing[]): Outgoing {
  return {
    lines: messages.flatMap((message) => message.lines),
    text: messages.flatMap((message) => (message.text === "" ? [] : [message.text])).join("\n\n"),
    images: messages.flatMap((message) => message.images),
  };
}

/** A message's words led by our instructions. */
function withInstructions(instructions: string, text: string): string {
  return `<coder_instructions>\n${instructions}\n</coder_instructions>\n\n${text}`;
}

/**
 * The environment `agy` runs with: the runner's, less every credential but
 * the key it runs on, none on the plan, with the image's tools, its own
 * switches, the plan's file storage among them, and the file that keeps
 * the key from its commands.
 */
function agyEnvironment(
  env: Readonly<Record<string, string | undefined>>,
  login: Login,
  bashEnv: string,
) {
  const withheld = Object.fromEntries(WITHHELD_FROM_AGY.map((name) => [name, undefined]));

  return {
    ...env,
    ...withheld,
    ...toolEnvOf(env),
    ...AGY_ENV,
    ...(login.kind === GEMINI_LOGIN.PLAN ? PLAN_AGY_ENV : undefined),
    [RUNNER_ENV.GEMINI_API_KEY]: login.kind === GEMINI_LOGIN.API_KEY ? login.apiKey : undefined,
    [BASH_ENV]: bashEnv,
  };
}

/** The file bash reads before each of `agy`'s commands: the key, and itself, taken out of the command's environment. */
function writeBashEnv(): string {
  const folder = mkdtempSync(join(tmpdir(), "vespin-agy-"));
  const path = join(folder, "bash-env.sh");
  writeFileSync(path, `unset ${RUNNER_ENV.GEMINI_API_KEY} ${BASH_ENV}\n`, { mode: 0o644 });

  return path;
}

/** `agy`'s settings under `home`, the login's written over what it keeps there itself. */
function writeSettings(home: string, login: GeminiLogin): void {
  const folder = join(home, SETTINGS.FOLDER);
  const path = join(folder, SETTINGS.FILE);
  mkdirSync(folder, { recursive: true, mode: 0o700 });

  const read = existsSync(path)
    ? Option.getOrUndefined(decodeSettings(readFileSync(path, "utf8")))
    : undefined;

  // Note that a plan's launch drops the key's provider a launch on the key in this home wrote, or `agy` would ask for the key.
  const kept =
    login === GEMINI_LOGIN.PLAN && read !== undefined
      ? Object.fromEntries(Object.entries(read).filter(([name]) => name !== PROVIDER_SETTING))
      : read;

  writeFileSync(path, `${JSON.stringify({ ...kept, ...LOGIN_SETTINGS[login] }, null, 2)}\n`, {
    mode: 0o600,
  });
}

/** ACCEPTED for each of the lines the launch has not said it took yet, the first carrying the checkout recorded before its prompt. */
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

/** Notes an update the prompt going heard: heard now, and the tool call it starts or ends. */
function hear(heard: Heard, update: Schema.Json, now: number) {
  heard.at = now;
  const read = decodeHeardUpdate(update);

  if (Option.isNone(read)) return;
  const { sessionUpdate, toolCallId, status } = read.value;

  // Note that the model writes again only once it holds every call's answer, so a call still said under way is one `agy` gave up on.
  if (
    sessionUpdate === UPDATE.AGENT_MESSAGE_CHUNK ||
    sessionUpdate === UPDATE.AGENT_THOUGHT_CHUNK
  ) {
    heard.calls.clear();
  }

  const isCall = sessionUpdate === UPDATE.TOOL_CALL || sessionUpdate === UPDATE.TOOL_CALL_UPDATE;

  if (!isCall || toolCallId === undefined || status === undefined || status === null) return;

  if (CALL_UNDER_WAY.has(status)) heard.calls.add(toolCallId);
  else heard.calls.delete(toolCallId);
}

/** One of `agy`'s notifications: posted as it wrote it, and heard, once the conversation is open; while a load replays it, read for a message of the member's alone. */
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

/** A permission request's answer: the option of the kind given that `agy` offered, or a cancel where it offered none. */
function selected(
  options: readonly { readonly optionId: string; readonly kind: string }[],
  kind: (typeof OPTION_KIND)[keyof typeof OPTION_KIND],
): Schema.Json {
  const option = options.find((each) => each.kind === kind);

  return option === undefined
    ? CANCELED_OUTCOME
    : { outcome: { outcome: "selected", optionId: option.optionId } };
}

/**
 * Answers a call `agy` asked about: refused at once, in every mode, where it
 * is a command naming `agy`'s login (`gemini-permissions.ts`); at once where
 * the mode's rules allow it; and otherwise held for the member's answer (`approvals.ts`), an Always
 * allow kept for the rest of the launch, a withdrawn or ended ask answered
 * as canceled, and a denied one refused.
 */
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

  if (answer === PERMISSION_ANSWER.ALLOW) {
    return Effect.succeed(selected(options, OPTION_KIND.ALLOW_ONCE));
  }

  if (answer === PERMISSION_ANSWER.REFUSE) {
    return Effect.succeed(selected(options, OPTION_KIND.REJECT_ONCE));
  }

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
    Effect.map(({ decision, by }) => {
      if (decision === APPROVAL_DECISION.ALLOW_FOR_AGENT) {
        const kind = kindOf(toolCall);
        const kept = seen.allowedForAgent.get(kind) ?? new Set<string>();
        kept.add(subjectOf(toolCall));
        seen.allowedForAgent.set(kind, kept);
      }

      if (decision !== APPROVAL_DECISION.DENY) return selected(options, OPTION_KIND.ALLOW_ONCE);

      return by === APPROVAL_BY.ABORTED || by === APPROVAL_BY.ENDED
        ? CANCELED_OUTCOME
        : selected(options, OPTION_KIND.REJECT_ONCE);
    }),
  );
}

/**
 * Signals the prompt silent once it has heard nothing for
 * `GEMINI_UNANSWERED.SILENCE_MS` with none of its tool calls under way. Note
 * that a call under way holds the watch off however long it runs or waits
 * on the member, and its end is heard as an update, from which the silence
 * counts afresh.
 */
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

/** Sets `agy` to the agent's model and thinking level where it is not on them already. */
const applyModel = Effect.fn("agent-runner/gemini/applyModel")(function* (launch: GeminiLaunch) {
  const modelId = modelIdOf(launch.model, launch.effort);

  if (modelId === launch.modelId) return;

  yield* launch.agent
    .request(ACP.SET_MODEL, { sessionId: launch.sessionId, modelId }, REQUEST_TIMEOUT.DEFAULT)
    .pipe(
      Effect.mapError(
        (failure) =>
          new GeminiFailed({ detail: `agy refused the model ${modelId}: ${failure.detail}` }),
      ),
    );

  launch.modelId = modelId;
});

/**
 * Sends one prompt and follows it: its answer posted and signaled, or its
 * failure, and its silence watched while it goes. The prompt's request waits
 * as long as the turn runs, so it runs in a fiber of its own.
 */
const follow = Effect.fn("agent-runner/gemini/follow")(function* (
  launch: GeminiLaunch,
  prompt: Prompt,
  content: readonly Schema.Json[],
) {
  const { agent, sessionId, context, signals } = launch;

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

        return context.sink
          .emit({
            type: GEMINI_EVENT.PROMPT_ENDED,
            sessionId,
            stopReason,
            ...(usage === undefined ? undefined : { usage }),
            ...(prompt.compact ? { compact: true } : undefined),
          })
          .pipe(
            Effect.as<Signal>({ kind: SIGNAL.PROMPT_ENDED, prompt, stopReason, error: undefined }),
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

  // The watch is the following fiber's child, so it ends once the prompt's end is signaled.
  yield* Effect.forkScoped(
    Effect.andThen(Effect.forkChild(watchSilence(launch, prompt)), answered),
  );
});

/** Sends the messages given, merged, as the agent's next prompt, or `agy`'s `/compact` in their place. */
const sendPrompt = Effect.fn("agent-runner/gemini/sendPrompt")(function* (
  launch: GeminiLaunch,
  messages: readonly Outgoing[],
  compact: boolean,
) {
  const outgoing = merged(messages);
  // The model is set before any line is said taken, so a model `agy` refuses fails the launch with its lines still the service's to hand on.
  yield* applyModel(launch);
  // The checkout is recorded before the prompt can touch it, where the prompt opens the agent's turn.
  const first = outgoing.lines[0];

  const snapshot =
    compact || launch.open || first === undefined ? undefined : yield* launch.snapshot(first);

  if (!compact && !launch.open && launch.opening === undefined) launch.opening = snapshot?.commit;

  if (!compact) launch.open = true;
  yield* accepted(launch, outgoing.lines, snapshot);

  const text = compact
    ? COMPACT_COMMAND
    : launch.instructionsDue
      ? withInstructions(launch.context.config.instructions, outgoing.text)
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

  // A compaction drops the instructions from what the model reads, so the next prompt leads with them again.
  launch.instructionsDue = compact;
  launch.conversed = true;
  const prompt: Prompt = { heard: { at: yield* monotonicMillis, calls: new Set() }, compact };
  launch.seen.heard = prompt.heard;
  launch.state = { kind: LAUNCH_STATE.PROMPT, prompt, stopping: false };
  yield* follow(launch, prompt, [{ type: "text", text }, ...pictures]);
});

/** Compacts the conversation in the message's place; one with nothing in it has nothing to compact, so its turn is over at once. Answers the launch's outcome where that ends it. */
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

/** Cancels the prompt going, every ask it holds withdrawn, and ends the launch where it has not ended within `RUNNER_CONTROL.ANSWER_MS`. */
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

/** A message line, acted on: sent as a prompt, or left for the next prompt or a compaction; answers the launch's outcome where a compaction ends it. */
const takeMessage = Effect.fn("agent-runner/gemini/takeMessage")(function* (
  launch: GeminiLaunch,
  line: Extract<InputLine, { type: typeof INPUT_LINE.MESSAGE }>,
) {
  yield* launch.context.trace.taken;
  // A message sent while a call waits on the member's answer denies the call, and goes on as the member's words.
  yield* denyForMessage(launch.approvals, line.content);
  const outgoing = outgoingOf(line.uuid ?? randomUUID(), line.content);

  // A launch whose session `agy` no longer held takes the message, opening its turn, and ends on it as the session lost.
  if (launch.lost) {
    // Note that the turn it opens still records the checkout before it, as a prompt's does, for a rewind to restore.
    const opening = line.uuid === undefined ? undefined : yield* launch.snapshot(line.uuid);
    yield* accepted(launch, outgoing.lines, opening);

    return ended(RUNNER_END.FAILED, GEMINI_SESSION_LOST_DETAIL);
  }

  const { state } = launch;

  // A compaction waits for the prompt going to be answered, as it compacts the conversation whole.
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

/** A Stop line, acted on: the prompt going canceled, or the launch ended where none goes. */
const takeStop = Effect.fn("agent-runner/gemini/takeStop")(function* (
  launch: GeminiLaunch,
  line: Extract<InputLine, { type: typeof INPUT_LINE.STOP }>,
) {
  // A stop for another launch's turn is not this launch's to take.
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

/** A retire line: the launch ends where it is warm with nothing waiting. */
const takeRetire = Effect.fn("agent-runner/gemini/takeRetire")(function* (launch: GeminiLaunch) {
  const { state } = launch;

  // Lines are taken one at a time, so a message ahead of this one already took the launch out of warm.
  if (state.kind === LAUNCH_STATE.IDLE && state.warm && launch.waiting.length === 0) {
    return ended(RUNNER_END.IDLED);
  }

  yield* Effect.logWarning("agent-runner: skipped a retire for a launch at work");

  return undefined;
});

/** A model line: the model and thinking level the next prompt runs on. */
const takeModel = Effect.fn("agent-runner/gemini/takeModel")(function* (
  launch: GeminiLaunch,
  line: Extract<InputLine, { type: typeof INPUT_LINE.MODEL }>,
) {
  if (line.model !== undefined) launch.model = line.model;

  if (line.effort === undefined) return;

  if (isGeminiEffort(line.effort)) launch.effort = line.effort;
  else yield* Effect.logWarning("agent-runner: skipped an effort Gemini does not take");
});

/** One of the service's lines, acted on; answers the launch's outcome where the line ends it. */
const takeLine = Effect.fn("agent-runner/gemini/takeLine")(function* (
  launch: GeminiLaunch,
  text: string,
) {
  const line = decodeLine(text);

  if (Option.isNone(line)) {
    // Note that we never echo the line, because a message carries the user's words.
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
    // Note that a warm launch's window is its wait for the next signal, which this one already ran again from now.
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

/** What comes after a prompt answered: the messages left for another, a compaction asked for meanwhile, or the agent's turn over. */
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

/** The agent's turn is over: the launch ends, or, where the config asks it to stay warm, posts IDLE and waits for the service's next message. */
const turnOver = Effect.fn("agent-runner/gemini/turnOver")(function* (launch: GeminiLaunch) {
  // Note that a launch whose stdin closed is not kept warm, because no message can come to it.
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

/** The files the turn under way changed since the snapshot it opened on, its opening let go; none where no snapshot stands. */
function turnFilesOf(launch: GeminiLaunch): Effect.Effect<TurnFilesSummary | undefined> {
  const from = launch.opening;
  launch.opening = undefined;

  return from === undefined ? Effect.succeed(undefined) : launch.filesSince(from);
}

/** The prompt going was answered: the launch ends, or goes on as `settle` says. */
const takePromptEnded = Effect.fn("agent-runner/gemini/takePromptEnded")(function* (
  launch: GeminiLaunch,
  signal: Extract<Signal, { kind: typeof SIGNAL.PROMPT_ENDED }>,
) {
  const { state } = launch;

  if (state.kind !== LAUNCH_STATE.PROMPT || state.prompt !== signal.prompt) return undefined;
  launch.state = IDLE;
  launch.seen.heard = undefined;

  // A stopped prompt's own messages end with it; those still waiting for a prompt, whenever they were sent, go as the next.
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

/** Acts on one signal; answers the launch's outcome where it ends it. */
function takeSignal(
  launch: GeminiLaunch,
  signal: Signal,
): Effect.Effect<LaunchOutcome | undefined, GeminiFailed, Scope.Scope> {
  switch (signal.kind) {
    case SIGNAL.LINE:
      return takeLine(launch, signal.text);
    case SIGNAL.INPUT_CLOSED: {
      // A prompt still going is let finish; the launch ends with it.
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

/** Keeps the pinned `agy` in the sandbox, fetching and checking it where it is not kept yet (`agy-install.ts`); answers its path. */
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
      // Note that the timeout interrupts inside the scope, so the install's process is killed as it closes.
      Effect.timeoutOrElse({
        duration: INSTALL_TIMEOUT,
        orElse: () =>
          Effect.fail(failed(`it did not finish within ${Duration.format(INSTALL_TIMEOUT)}`)),
      }),
    ),
  ).pipe(Effect.catchTag("PlatformError", (error) => Effect.fail(failed(error.message))));
});

/**
 * The conversation opened: the config's loaded where `agy` holds it, or one
 * made anew; answers `agy`'s id for it and whether it was made.
 */
const openSession = Effect.fn("agent-runner/gemini/openSession")(function* (
  agent: AcpAgent,
  config: GeminiConfig,
  mcpServers: readonly Schema.Json[],
) {
  const opened = (result: Schema.Json, made: boolean) =>
    Option.match(decodeSessionOpened(result), {
      onNone: () => Effect.fail(new GeminiFailed({ detail: "agy's session is unreadable" })),
      onSome: ({ sessionId }) => Effect.succeed({ sessionId, made, lost: false }),
    });

  const made = agent
    .request(
      ACP.SESSION_NEW,
      { cwd: config.cwd, mcpServers: [...mcpServers] },
      REQUEST_TIMEOUT.OPEN,
    )
    .pipe(
      Effect.mapError(
        (failure) => new GeminiFailed({ detail: `agy made no session: ${failure.detail}` }),
      ),
      Effect.flatMap((result) => opened(result, true)),
    );

  const session = config.session;

  if (session === undefined) return yield* made;

  const loaded = yield* agent
    .request(
      ACP.SESSION_LOAD,
      { sessionId: session, cwd: config.cwd, mcpServers: [...mcpServers] },
      REQUEST_TIMEOUT.OPEN,
    )
    .pipe(Effect.result);

  if (Result.isSuccess(loaded)) return { sessionId: session, made: false, lost: false };

  // Note that a sandbox made anew on an empty drive holds none of `agy`'s sessions, so the launch
  // opens on a new one but says the session lost at its first message, which the service goes on
  // with in a fresh session handed the agent's steps (`GEMINI_SESSION_LOST_DETAIL`).
  if (loaded.failure.code === SESSION_NOT_FOUND) {
    yield* Effect.logWarning("agent-runner: agy no longer holds the session");

    return { ...(yield* made), lost: true };
  }

  return yield* new GeminiFailed({
    detail: `agy could not load the session: ${loaded.failure.detail}`,
  });
});

/** The service's lines joined to the signals in a loop of their own, so a line is never held up behind what the controller is waiting on. */
function forwardLines(context: LaunchContext<GeminiConfig>, signals: Queue.Queue<Signal>) {
  return Stream.fromQueue(context.lines).pipe(
    Stream.runForEach((text) => Queue.offer(signals, { kind: SIGNAL.LINE, text })),
    Effect.andThen(Queue.offer(signals, { kind: SIGNAL.INPUT_CLOSED })),
    Effect.forkScoped,
  );
}

/**
 * The launch opened: `agy` kept, its settings written, spawned, its
 * conversation made or loaded on the agent's model, and the service's lines
 * and its cut-off then joining the signals. Fails with the words the launch
 * ends with where it could not open.
 */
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

  // Our MCP servers reach the service under the runner's bearer, a placeholder in the cloud's sandbox, as Claude Code's do there.
  const mcpServers = servers.map((server) => ({
    type: "http",
    name: server.name,
    url: server.url,
    headers: [{ name: "Authorization", value: `Bearer ${Redacted.value(bearer)}` }],
  }));

  const opened = yield* context.trace.step(
    RUNNER_SPAN.CLI,
    Effect.gen(function* () {
      const executable = yield* installAgy(env);

      yield* Effect.try({
        try: () => writeSettings(home, login.kind),
        catch: (cause) =>
          new GeminiFailed({ detail: `agy's settings could not be written: ${detailOf(cause)}` }),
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
        { executable, args: AGY_ARGS, cwd: config.cwd, env: agyEnvironment(env, login, bashEnv) },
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

      const images =
        Option.getOrUndefined(decodeInitialize(initialized))?.agentCapabilities?.promptCapabilities
          ?.image === true;

      const session = yield* openSession(agent, config, mcpServers);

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
    // Note that a warm launch is warm from its start, so one launched with no message waits for its first as one past an IDLE does.
    state: { kind: LAUNCH_STATE.IDLE, warm: config.warm === true },
    waiting: [],
    compactNext: undefined,
    inputClosed: false,
    model: config.model,
    effort: config.effort,
    // Note that `agy` opens and loads a session on a model of its own, so the agent's is set whatever it last ran on.
    modelId: "",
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

  yield* applyModel(launch);
  seen.posting = true;

  // Note that a session opened in place of one lost is never recorded, since the launch ends at its first message.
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

/** The controller's next signal; none where a warm launch's window passed with none. */
function nextSignal(launch: GeminiLaunch): Effect.Effect<Option.Option<Signal>> {
  const { state, signals, context } = launch;

  if (state.kind !== LAUNCH_STATE.IDLE || !state.warm) return Effect.asSome(Queue.take(signals));
  const window = Duration.millis(context.config.warmForMs ?? RUNNER_WARM.IDLE_CAP_MS);

  return Queue.take(signals).pipe(Effect.timeoutOption(window));
}

/** Acts on the launch's signals, one at a time, until one ends it; answers how it ended. */
const control = Effect.fn("agent-runner/gemini/control")(
  function* (launch: GeminiLaunch) {
    for (;;) {
      // A warm launch waits at most its window for the next signal, and ends where none came.
      const next = yield* nextSignal(launch);

      if (Option.isNone(next)) return ended(RUNNER_END.IDLED);
      const done = yield* takeSignal(launch, next.value);

      if (done !== undefined) return done;
    }
  },
  Effect.catch((error) => Effect.succeed(ended(RUNNER_END.FAILED, error.detail))),
);

/** Waits for the prompt given to be answered, or `agy` gone, every other signal let go, since the launch is ending. */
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

/** The launch let go once its controller ended it: the prompt cut short canceled and its answer awaited, and the turn's files read. */
const closeLaunch = Effect.fn("agent-runner/gemini/closeLaunch")(function* (
  launch: GeminiLaunch,
  outcome: LaunchOutcome,
) {
  // A prompt the end cut short is canceled, and its answer awaited a moment, before the turn's files are read and the launch's last event posted; closing the launch's scope then ends `agy`.
  const { state } = launch;

  if (state.kind === LAUNCH_STATE.PROMPT) {
    yield* launch.agent.notify(ACP.CANCEL, { sessionId: launch.sessionId });
    yield* promptAnswered(launch, state.prompt).pipe(
      Effect.timeoutOption(Duration.millis(RUNNER_CONTROL.ANSWER_MS)),
    );
  }

  // A turn the end cut short, or ended without an IDLE, still says what it changed.
  const files = yield* turnFilesOf(launch);

  return files === undefined ? outcome : { ...outcome, files };
});

/**
 * One Gemini launch, from its config to the moment `agy` is let go.
 * Answers why it ended, and the failure where it failed.
 */
export const runGemini = Effect.fn("agent-runner/runGemini")(function* (
  context: LaunchContext<GeminiConfig>,
) {
  const { env, config } = context;

  if (runsOnHost(env)) return ended(RUNNER_END.FAILED, GEMINI_CLOUD_ONLY_DETAIL);
  const apiKey = env[RUNNER_ENV.GEMINI_API_KEY];

  // Note that a plan's launch runs on the sign-in the service wrote into `agy`'s folder, and is handed no key.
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

  // Every ask still waiting is answered before the launch's last event, as every harness's is.
  yield* denyWaiting(approvals, APPROVAL_BY.ENDED);

  // A plan's sign-in `agy` could not use ends in the words that ask for a new one, which the service reads as the plan refused.
  return login.kind === GEMINI_LOGIN.PLAN &&
    outcome.end === RUNNER_END.FAILED &&
    PLAN_SIGNED_OUT.test(outcome.failure)
    ? { ...outcome, failure: GEMINI_PLAN_SIGNED_OUT_DETAIL }
    : outcome;
});
