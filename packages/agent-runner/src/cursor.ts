import { randomUUID } from "node:crypto";
import type {
  AgentOptions,
  LocalAgentStore,
  ModelSelection,
  RunResultStatus,
  SDKCustomTool,
  SDKImage,
  SDKMessage,
  SendOptions,
  SteerAckOutcome,
} from "@cursor/sdk";
import {
  Clock,
  Data,
  Duration,
  Effect,
  Option,
  Queue,
  Result,
  Schedule,
  Schema,
  type Scope,
  Stream,
} from "effect";
import { CheckoutSnapshots } from "./checkout-snapshot.js";
import { type CursorAgentHandle, type CursorRun, CursorSdk } from "./cursor-sdk.js";
import { linkInstalledSkills } from "./cursor-skills.js";
import { type CursorStore, cursorStore, restoredEntries } from "./cursor-store.js";
import { type CursorTools, openCursorTools } from "./cursor-tools.js";
import {
  type LaunchContext,
  type LaunchOutcome,
  runsOnHost,
  toolEnvOf,
  withheldExcept,
} from "./launch.js";
import { mcpServersOf } from "./mcp-servers.js";
import {
  type CheckoutSnapshot,
  type ContentBlock,
  CURSOR_AGENT_PREFIX,
  CURSOR_MODEL_CALL,
  CURSOR_SIGNED_OUT_DETAIL,
  CURSOR_SILENT_DETAIL,
  type CursorConfig,
  type CursorModelCall,
  type CursorModelSelection,
  INPUT_LINE,
  type InputLine,
  InputLineSchema,
  PERMISSION_MODE,
  RUNNER_CONTROL,
  RUNNER_END,
  RUNNER_ENV,
  RUNNER_EVENT,
  RUNNER_UNANSWERED,
  RUNNER_WARM,
  type RunnerEnd,
  type TurnFilesSummary,
} from "./protocol.js";
import { RUNNER_SPAN } from "./trace.js";
import { transcriptStore } from "./transcripts.js";

const decodeLine = Schema.decodeUnknownOption(Schema.fromJsonString(InputLineSchema));

const SETTING_SOURCES = ["project"] as const;

const MESSAGE = {
  THINKING: "thinking",
  ASSISTANT: "assistant",
  TOOL_CALL: "tool_call",
  SUMMARY: "summary",
} as const;

const MODEL_CALL_COMPLETED = "model-call-completed";

const SUMMARY_COMPLETED = "completed";

const TOOL_CALL_RUNNING = "running";

const RUN_STATUS = {
  ERROR: "error",
  CANCELED: "cancelled",
} as const satisfies Record<string, RunResultStatus>;

const STEER_OUTCOME = {
  COMPLETE_DELIVERED: "complete_delivered",
  REVERT_TO_FOLLOWUP: "revert_to_followup",
} as const satisfies Record<string, SteerAckOutcome>;

const STORE_UNREAD = "the agent's Cursor store could not be read from the service";

const STORE_UNKEPT = "the agent's Cursor store could not be kept at the service";

const STORE_RETRIES = 2;
const STORE_RETRY_DELAY = Duration.seconds(1);

const NO_KEY = "no Cursor API key was handed to the launch";

const RUN_STARTED = {
  MESSAGE: "message's run",
  SUMMARY: "summary",
} as const;

class CursorFailed extends Data.TaggedError("CursorFailed")<{ readonly detail: string }> {}

function detailOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

const SIGNAL = {
  LINE: "line",
  INPUT_CLOSED: "input_closed",
  RUN_ENDED: "run_ended",
  STEERED: "steered",
  CANCEL_UNANSWERED: "cancel_unanswered",
  RUN_SILENT: "run_silent",
  CUT_OFF: "cut_off",
} as const;

type Signal =
  | { readonly kind: typeof SIGNAL.LINE; readonly text: string }
  | { readonly kind: typeof SIGNAL.INPUT_CLOSED }
  | {
      readonly kind: typeof SIGNAL.RUN_ENDED;
      readonly run: CursorRun;
      readonly status: RunResultStatus;
      readonly error: string | undefined;
    }
  | {
      readonly kind: typeof SIGNAL.STEERED;
      readonly outgoing: Outgoing;
      readonly outcome: SteerAckOutcome | undefined;
    }
  | { readonly kind: typeof SIGNAL.CANCEL_UNANSWERED; readonly run: CursorRun }
  | { readonly kind: typeof SIGNAL.RUN_SILENT; readonly run: CursorRun }
  | { readonly kind: typeof SIGNAL.CUT_OFF; readonly why: string };

const LAUNCH_STATE = {
  IDLE: "idle",
  RUN: "run",
} as const;

type LaunchState =
  | { readonly kind: typeof LAUNCH_STATE.IDLE; readonly warm: boolean }
  | {
      readonly kind: typeof LAUNCH_STATE.RUN;
      readonly run: CursorRun;
      readonly summary: boolean;
      readonly stopping: boolean;
    };

const IDLE: LaunchState = { kind: LAUNCH_STATE.IDLE, warm: false };

interface Outgoing {
  readonly lines: readonly string[];
  readonly text: string;
  readonly images: readonly SDKImage[];
}

interface CursorLaunch {
  readonly context: LaunchContext<CursorConfig>;
  readonly signals: Queue.Queue<Signal>;
  readonly agent: CursorAgentHandle;
  readonly tools: CursorTools;
  readonly store: CursorStore;
  readonly session: string;
  state: LaunchState;
  waiting: Outgoing[];
  compactNext: Outgoing | undefined;
  queued: CursorRun | undefined;
  steering: number;
  settling: boolean;
  model: CursorModelSelection;
  readonly accepted: Set<string>;
  open: boolean;
  readonly snapshot: (lineId: string) => Effect.Effect<CheckoutSnapshot | undefined>;
  opening: string | undefined;
  readonly filesSince: (from: string) => Effect.Effect<TurnFilesSummary | undefined>;
  readonly calls: CursorModelCall[];
}

function ended(end: RunnerEnd, failure = ""): LaunchOutcome {
  return { end, failure };
}

function shellEnvironment(env: Readonly<Record<string, string | undefined>>) {
  return {
    ...toolEnvOf(env),
    [RUNNER_ENV.BEARER]: undefined,
    ...withheldExcept([RUNNER_ENV.GEMINI_API_KEY]),
  };
}

function modelSelectionOf(selection: CursorModelSelection): ModelSelection {
  return {
    id: selection.id,
    ...(selection.params === undefined
      ? undefined
      : { params: selection.params.map((param) => ({ ...param })) }),
    ...(selection.maxMode === undefined ? undefined : { maxMode: selection.maxMode }),
  };
}

function agentOptions(
  config: CursorConfig,
  apiKey: string | undefined,
  store: LocalAgentStore,
  customTools: Record<string, SDKCustomTool>,
): AgentOptions {
  return {
    ...(apiKey === undefined ? undefined : { apiKey }),
    model: modelSelectionOf(config.model),
    local: {
      cwd: config.cwd,
      settingSources: [...SETTING_SOURCES],
      store,
      customTools,
      ...(config.permissionMode === PERMISSION_MODE.AUTO ? { autoReview: true } : undefined),
    },
  };
}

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

const accepted = Effect.fn("agent-runner/cursor/accepted")(function* (
  launch: CursorLaunch,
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

interface Heard {
  at: number;
  readonly calls: Set<string>;
}

const monotonicMillis = Effect.map(Clock.monotonicTimeNanos, (nanos) => Number(nanos / 1_000_000n));

function hear(heard: Heard, message: SDKMessage, now: number) {
  heard.at = now;

  if (message.type === MESSAGE.THINKING || message.type === MESSAGE.ASSISTANT) heard.calls.clear();

  if (message.type !== MESSAGE.TOOL_CALL) return;

  if (message.status === TOOL_CALL_RUNNING) heard.calls.add(message.call_id);
  else heard.calls.delete(message.call_id);
}

const watchSilence = Effect.fn("agent-runner/cursor/watchSilence")(function* (
  launch: CursorLaunch,
  run: CursorRun,
  heard: Heard,
) {
  for (;;) {
    const quiet = (yield* monotonicMillis) - heard.at;

    if (quiet >= RUNNER_UNANSWERED.SILENCE_MS && heard.calls.size === 0) break;

    const wait =
      heard.calls.size > 0 ? RUNNER_UNANSWERED.SILENCE_MS : RUNNER_UNANSWERED.SILENCE_MS - quiet;

    yield* Effect.sleep(Duration.millis(wait));
  }

  yield* Effect.logWarning("agent-runner: the Cursor run went silent");
  yield* Queue.offer(launch.signals, { kind: SIGNAL.RUN_SILENT, run });
});

function postCalls(launch: CursorLaunch): Effect.Effect<void> {
  return Effect.suspend(() =>
    Effect.forEach(launch.calls.splice(0), (call) => launch.context.sink.emit(call), {
      discard: true,
    }),
  );
}

const follow = Effect.fn("agent-runner/cursor/follow")(function* (
  launch: CursorLaunch,
  run: CursorRun,
) {
  const heard: Heard = { at: yield* monotonicMillis, calls: new Set() };

  const posted = Stream.fromAsyncIterable(run.stream(), (cause) => cause).pipe(
    Stream.runForEach((message: SDKMessage) =>
      Effect.gen(function* () {
        hear(heard, message, yield* monotonicMillis);

        if (message.type === MESSAGE.SUMMARY && message.status === SUMMARY_COMPLETED) {
          launch.store.dueInstructions(launch.session, true);
        }

        yield* postCalls(launch);
        yield* launch.context.sink.emit(message);
      }),
    ),
    Effect.andThen(postCalls(launch)),
    Effect.andThen(Effect.tryPromise(() => run.wait())),
    Effect.match({
      onSuccess: (result): Signal => ({
        kind: SIGNAL.RUN_ENDED,
        run,
        status: result.status,
        error: result.error?.message,
      }),
      onFailure: (cause): Signal => ({
        kind: SIGNAL.RUN_ENDED,
        run,
        status: RUN_STATUS.ERROR,
        error: detailOf(cause),
      }),
    }),
    Effect.flatMap((signal) => Queue.offer(launch.signals, signal)),
  );

  yield* Effect.forkScoped(
    Effect.andThen(Effect.forkChild(watchSilence(launch, run, heard)), posted),
  );
});

function sendOptionsOf(launch: CursorLaunch): SendOptions {
  return {
    model: modelSelectionOf(launch.model),
    local: { customTools: launch.tools.current() },
    onDelta: ({ update }) => {
      if (update.type !== MODEL_CALL_COMPLETED) return;
      launch.calls.push({
        type: CURSOR_MODEL_CALL,
        agent_id: launch.session,
        model_call_id: update.modelCallId,
        usage: update.usage,
      });
    },
  };
}

const runStarted = Effect.fn("agent-runner/cursor/runStarted")(function* (
  what: string,
  start: () => Promise<CursorRun>,
) {
  return yield* Effect.tryPromise({
    try: start,
    catch: (cause) => new CursorFailed({ detail: detailOf(cause) }),
  }).pipe(
    Effect.timeoutOrElse({
      duration: Duration.millis(RUNNER_UNANSWERED.SILENCE_MS),
      orElse: () =>
        Effect.andThen(
          Effect.logWarning(`agent-runner: Cursor never started the ${what}`),
          Effect.fail(new CursorFailed({ detail: CURSOR_SILENT_DETAIL })),
        ),
    }),
  );
});

const sendRun = Effect.fn("agent-runner/cursor/sendRun")(function* (
  launch: CursorLaunch,
  messages: readonly Outgoing[],
) {
  const outgoing = merged(messages);
  const first = outgoing.lines[0];
  const snapshot = launch.open || first === undefined ? undefined : yield* launch.snapshot(first);

  if (!launch.open && launch.opening === undefined) launch.opening = snapshot?.commit;
  launch.open = true;
  yield* accepted(launch, outgoing.lines, snapshot);

  const text = launch.store.instructionsDue(launch.session)
    ? withInstructions(launch.context.config.instructions, outgoing.text)
    : outgoing.text;

  const message = outgoing.images.length === 0 ? { text } : { text, images: [...outgoing.images] };

  if (first !== undefined) launch.store.markCut(launch.session, first);

  const run = yield* runStarted(RUN_STARTED.MESSAGE, () =>
    launch.agent.send(message, sendOptionsOf(launch)),
  );

  launch.store.dueInstructions(launch.session, false);
  launch.state = { kind: LAUNCH_STATE.RUN, run, summary: false, stopping: false };
  yield* follow(launch, run);
});

const startSummary = Effect.fn("agent-runner/cursor/startSummary")(function* (
  launch: CursorLaunch,
  outgoing: Outgoing,
) {
  yield* accepted(launch, outgoing.lines, undefined);

  if (!launch.store.conversed(launch.session)) return yield* turnOver(launch);

  const run = yield* runStarted(RUN_STARTED.SUMMARY, () => launch.agent.summarize());

  launch.state = { kind: LAUNCH_STATE.RUN, run, summary: true, stopping: false };
  yield* follow(launch, run);

  return undefined;
});

const steer = Effect.fn("agent-runner/cursor/steer")(function* (
  launch: CursorLaunch,
  run: CursorRun,
  outgoing: Outgoing,
) {
  const steerRun = run.steer;

  if (steerRun === undefined) {
    launch.waiting.push(outgoing);

    return;
  }

  launch.steering += 1;
  yield* accepted(launch, outgoing.lines, undefined);

  yield* Effect.tryPromise(() => steerRun(outgoing.text)).pipe(
    Effect.option,
    Effect.flatMap((outcome) =>
      Queue.offer(launch.signals, {
        kind: SIGNAL.STEERED,
        outgoing,
        outcome: Option.getOrUndefined(outcome),
      }),
    ),
    Effect.forkScoped,
  );
});

const cancel = Effect.fn("agent-runner/cursor/cancel")(function* (
  launch: CursorLaunch,
  run: CursorRun,
) {
  yield* Effect.tryPromise(() => run.cancel()).pipe(
    Effect.catch(() => Effect.logWarning("agent-runner: the Cursor run's cancel failed")),
    Effect.forkScoped,
  );
  yield* Effect.sleep(Duration.millis(RUNNER_CONTROL.ANSWER_MS)).pipe(
    Effect.andThen(Queue.offer(launch.signals, { kind: SIGNAL.CANCEL_UNANSWERED, run })),
    Effect.forkScoped,
  );
});

const takeMessage = Effect.fn("agent-runner/cursor/takeMessage")(function* (
  launch: CursorLaunch,
  line: Extract<InputLine, { type: typeof INPUT_LINE.MESSAGE }>,
) {
  yield* launch.context.trace.taken;
  const outgoing = outgoingOf(line.uuid ?? randomUUID(), line.content);
  const { state } = launch;

  if (line.compact === true) {
    if (state.kind === LAUNCH_STATE.IDLE) return yield* startSummary(launch, outgoing);
    launch.compactNext = outgoing;

    return undefined;
  }

  if (state.kind === LAUNCH_STATE.IDLE) {
    yield* sendRun(launch, [outgoing]);

    return undefined;
  }

  if (state.stopping || state.summary || outgoing.images.length > 0) {
    launch.waiting.push(outgoing);

    return undefined;
  }

  yield* steer(launch, state.run, outgoing);

  return undefined;
});

const takeStop = Effect.fn("agent-runner/cursor/takeStop")(function* (
  launch: CursorLaunch,
  line: Extract<InputLine, { type: typeof INPUT_LINE.STOP }>,
) {
  if (line.launch !== undefined && line.launch !== launch.context.config.firstSequence) {
    yield* Effect.logWarning("agent-runner: skipped a stop for another launch");

    return undefined;
  }

  const { state } = launch;

  if (state.kind !== LAUNCH_STATE.RUN) return ended(RUNNER_END.STOPPED);
  launch.state = { ...state, stopping: true };
  yield* cancel(launch, state.run);

  return undefined;
});

const takeRetire = Effect.fn("agent-runner/cursor/takeRetire")(function* (launch: CursorLaunch) {
  const { state } = launch;

  if (state.kind === LAUNCH_STATE.IDLE && state.warm && launch.waiting.length === 0) {
    return ended(RUNNER_END.IDLED);
  }

  yield* Effect.logWarning("agent-runner: skipped a retire for a launch at work");

  return undefined;
});

const takeLine = Effect.fn("agent-runner/cursor/takeLine")(function* (
  launch: CursorLaunch,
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
    case INPUT_LINE.APPROVAL:
      yield* Effect.logWarning("agent-runner: skipped an approval, since Cursor asks none");

      return undefined;
    case INPUT_LINE.MODEL: {
      if (value.selection !== undefined) launch.model = value.selection;
      else yield* Effect.logWarning("agent-runner: skipped a model line naming no Cursor model");

      return undefined;
    }
  }
});

const settle = Effect.fn("agent-runner/cursor/settle")(function* (launch: CursorLaunch) {
  if (launch.steering > 0) {
    launch.settling = true;

    return undefined;
  }

  launch.settling = false;
  const queued = launch.queued;

  if (queued !== undefined) {
    launch.queued = undefined;
    launch.state = { kind: LAUNCH_STATE.RUN, run: queued, summary: false, stopping: false };
    yield* follow(launch, queued);

    return undefined;
  }

  if (launch.waiting.length > 0) {
    const waiting = launch.waiting;
    launch.waiting = [];
    yield* sendRun(launch, waiting);

    return undefined;
  }

  launch.open = false;
  const summary = launch.compactNext;

  if (summary !== undefined) {
    launch.compactNext = undefined;

    return yield* startSummary(launch, summary);
  }

  return yield* turnOver(launch);
});

const turnOver = Effect.fn("agent-runner/cursor/turnOver")(function* (launch: CursorLaunch) {
  if (launch.context.config.warm !== true) return ended(RUNNER_END.TURN_ENDED);
  launch.state = { kind: LAUNCH_STATE.IDLE, warm: true };
  const files = yield* turnFilesOf(launch);
  yield* launch.context.sink.emit({
    type: RUNNER_EVENT.IDLE,
    ...(files === undefined ? undefined : { files }),
  });

  return undefined;
});

function turnFilesOf(launch: CursorLaunch): Effect.Effect<TurnFilesSummary | undefined> {
  const from = launch.opening;
  launch.opening = undefined;

  return from === undefined ? Effect.succeed(undefined) : launch.filesSince(from);
}

const takeRunEnded = Effect.fn("agent-runner/cursor/takeRunEnded")(function* (
  launch: CursorLaunch,
  signal: Extract<Signal, { kind: typeof SIGNAL.RUN_ENDED }>,
) {
  const { state } = launch;

  if (state.kind !== LAUNCH_STATE.RUN || state.run !== signal.run) return undefined;
  launch.state = IDLE;
  yield* launch.store.mirror.pipe(
    Effect.catch(() =>
      Effect.logWarning("agent-runner: the Cursor agent's store was not mirrored"),
    ),
    Effect.forkScoped,
  );

  if (state.stopping) {
    const waiting = launch.waiting;
    launch.waiting = [];
    launch.queued = undefined;

    if (waiting.length === 0) return ended(RUNNER_END.STOPPED);
    yield* sendRun(launch, waiting);

    return undefined;
  }

  if (signal.status === RUN_STATUS.ERROR) {
    return ended(RUNNER_END.FAILED, signal.error ?? "the run failed");
  }

  if (signal.status === RUN_STATUS.CANCELED) {
    return ended(RUNNER_END.FAILED, signal.error ?? "the run was canceled");
  }

  return yield* settle(launch);
});

const takeSteered = Effect.fn("agent-runner/cursor/takeSteered")(function* (
  launch: CursorLaunch,
  signal: Extract<Signal, { kind: typeof SIGNAL.STEERED }>,
) {
  launch.steering -= 1;
  const { outcome } = signal;

  if (outcome === undefined || outcome === STEER_OUTCOME.REVERT_TO_FOLLOWUP) {
    launch.waiting.push(signal.outgoing);
  } else if (outcome !== STEER_OUTCOME.COMPLETE_DELIVERED && outcome.run !== undefined) {
    launch.queued = outcome.run;
  }

  return launch.settling && launch.state.kind === LAUNCH_STATE.IDLE
    ? yield* settle(launch)
    : undefined;
});

function takeSignal(
  launch: CursorLaunch,
  signal: Signal,
): Effect.Effect<LaunchOutcome | undefined, CursorFailed, Scope.Scope | CheckoutSnapshots> {
  switch (signal.kind) {
    case SIGNAL.LINE:
      return takeLine(launch, signal.text);
    case SIGNAL.INPUT_CLOSED: {
      const idle =
        launch.state.kind === LAUNCH_STATE.IDLE &&
        launch.waiting.length === 0 &&
        launch.steering === 0;

      return Effect.succeed(idle ? ended(RUNNER_END.INPUT_CLOSED) : undefined);
    }

    case SIGNAL.RUN_ENDED:
      return takeRunEnded(launch, signal);
    case SIGNAL.STEERED:
      return takeSteered(launch, signal);
    case SIGNAL.CANCEL_UNANSWERED: {
      const { state } = launch;
      const going = state.kind === LAUNCH_STATE.RUN && state.run === signal.run && state.stopping;

      return Effect.succeed(going ? ended(RUNNER_END.STOPPED) : undefined);
    }

    case SIGNAL.RUN_SILENT: {
      const { state } = launch;
      const going = state.kind === LAUNCH_STATE.RUN && state.run === signal.run && !state.stopping;

      return Effect.succeed(going ? ended(RUNNER_END.FAILED, CURSOR_SILENT_DETAIL) : undefined);
    }

    case SIGNAL.CUT_OFF:
      return Effect.succeed(ended(RUNNER_END.FAILED, signal.why));
  }
}

const openStore = Effect.fn("agent-runner/cursor/openStore")(function* (
  context: LaunchContext<CursorConfig>,
  session: string,
) {
  const { config } = context;

  if (config.transcriptsUrl === undefined) return cursorStore(config.cwd, [], undefined);
  const transcripts = transcriptStore(config.transcriptsUrl, context.bearer, context.trace.headers);
  const entries = yield* restoredEntries(transcripts, config.session);
  const forkAs = session === config.session ? undefined : session;

  return cursorStore(config.cwd, entries, transcripts, forkAs);
});

const openAgent = Effect.fn("agent-runner/cursor/openAgent")(function* (
  context: LaunchContext<CursorConfig>,
  apiKey: string | undefined,
  store: CursorStore,
  tools: CursorTools,
  session: string,
) {
  const { config } = context;
  const cursor = yield* CursorSdk;
  cursor.setEnvironment(shellEnvironment(context.env));
  yield* tools.ready;
  const options = agentOptions(config, apiKey, store.store, tools.current());
  const made = !store.holds(session);

  const agent = yield* context.trace.step(
    RUNNER_SPAN.CLI,
    Effect.tryPromise({
      try: () =>
        made
          ? cursor.create(config.sdk, { ...options, agentId: session })
          : cursor.resume(config.sdk, session, options),
      catch: (cause) => new CursorFailed({ detail: detailOf(cause) }),
    }),
  );

  return { agent, made };
});

const machineSignedIn = Effect.fn("agent-runner/cursor/machineSignedIn")(function* (sdk: string) {
  const cursor = yield* CursorSdk;

  return yield* Effect.tryPromise(() => cursor.signedIn(sdk)).pipe(
    Effect.orElseSucceed(() => false),
  );
});

const linkSkills = Effect.fn("agent-runner/cursor/linkSkills")(function* (config: CursorConfig) {
  yield* Effect.try({
    try: () => linkInstalledSkills(config.cwd, config.installedSkills),
    catch: detailOf,
  }).pipe(
    Effect.catch((detail) =>
      Effect.logWarning(`agent-runner: the installed skills were not linked: ${detail}`),
    ),
  );
});

function forwardLines(context: LaunchContext<CursorConfig>, signals: Queue.Queue<Signal>) {
  return Stream.fromQueue(context.lines).pipe(
    Stream.runForEach((text) => Queue.offer(signals, { kind: SIGNAL.LINE, text })),
    Effect.andThen(Queue.offer(signals, { kind: SIGNAL.INPUT_CLOSED })),
    Effect.forkScoped,
  );
}

const openLaunch = Effect.fn("agent-runner/cursor/openLaunch")(function* (
  context: LaunchContext<CursorConfig>,
  apiKey: string | undefined,
) {
  const { config } = context;
  const snapshots = yield* CheckoutSnapshots;
  const signals = yield* Queue.unbounded<Signal>();
  yield* context.cutOff.pipe(
    Effect.flatMap((why) => Queue.offer(signals, { kind: SIGNAL.CUT_OFF, why })),
    Effect.forkScoped,
  );

  const session = config.fork === true ? `${CURSOR_AGENT_PREFIX}${randomUUID()}` : config.session;

  const store = yield* openStore(context, session).pipe(
    Effect.mapError(() => new CursorFailed({ detail: STORE_UNREAD })),
  );

  if (config.rewindBefore !== undefined) store.cutBefore(session, config.rewindBefore);
  yield* linkSkills(config);
  const tools = yield* openCursorTools(mcpServersOf(config), context.bearer);

  const opened = yield* openAgent(context, apiKey, store, tools, session).pipe(
    Effect.tapError((failure) =>
      Effect.logWarning(`agent-runner: Cursor's agent could not open: ${failure.detail}`),
    ),
  );

  if (opened.made || config.fork === true) store.dueInstructions(session, true);

  const launch: CursorLaunch = {
    context,
    signals,
    agent: opened.agent,
    tools,
    store,
    session,
    state: { kind: LAUNCH_STATE.IDLE, warm: config.warm === true },
    waiting: [],
    compactNext: undefined,
    queued: undefined,
    steering: 0,
    settling: false,
    model: config.model,
    accepted: new Set(),
    open: false,
    snapshot: (lineId) =>
      config.agentId === undefined
        ? Effect.succeed(undefined)
        : snapshots.take(config.cwd, config.agentId, lineId),
    opening: undefined,
    filesSince: (from) => snapshots.summarize(config.cwd, from),
    calls: [],
  };

  yield* forwardLines(context, signals);

  return launch;
});

function nextSignal(launch: CursorLaunch): Effect.Effect<Option.Option<Signal>> {
  const { state, signals, context } = launch;

  if (state.kind !== LAUNCH_STATE.IDLE || !state.warm) return Effect.asSome(Queue.take(signals));
  const window = Duration.millis(context.config.warmForMs ?? RUNNER_WARM.IDLE_CAP_MS);

  return Queue.take(signals).pipe(Effect.timeoutOption(window));
}

const control = Effect.fn("agent-runner/cursor/control")(
  function* (launch: CursorLaunch) {
    for (;;) {
      const next = yield* nextSignal(launch);

      if (Option.isNone(next)) return ended(RUNNER_END.IDLED);
      const done = yield* takeSignal(launch, next.value);

      if (done !== undefined) return done;
    }
  },
  Effect.catch((error) => Effect.succeed(ended(RUNNER_END.FAILED, error.detail))),
);

const closeLaunch = Effect.fn("agent-runner/cursor/closeLaunch")(function* (
  launch: CursorLaunch,
  outcome: LaunchOutcome,
) {
  if (launch.state.kind === LAUNCH_STATE.RUN) {
    const { run } = launch.state;
    yield* Effect.tryPromise(() => run.cancel()).pipe(
      Effect.timeout(Duration.millis(RUNNER_CONTROL.ANSWER_MS)),
      Effect.ignore,
    );
  }

  launch.agent.close();

  const kept = yield* launch.store.mirror.pipe(
    Effect.retry({ times: STORE_RETRIES, schedule: Schedule.exponential(STORE_RETRY_DELAY) }),
    Effect.as(true),
    Effect.catch(() => Effect.succeed(false)),
  );

  const files = yield* turnFilesOf(launch);

  const settled =
    kept || outcome.end === RUNNER_END.FAILED ? outcome : ended(RUNNER_END.FAILED, STORE_UNKEPT);

  return files === undefined ? settled : { ...settled, files };
});

export const runCursor = Effect.fn("agent-runner/runCursor")(function* (
  context: LaunchContext<CursorConfig>,
) {
  const { config } = context;
  const onHost = runsOnHost(context.env);
  const handed = context.env[RUNNER_ENV.CURSOR_API_KEY];
  // Note that a key a host's launch was handed pays ahead of the machine's own sign-in, which stood aside for it at its limit.
  const apiKey = handed === undefined || handed === "" ? undefined : handed;

  if (!onHost && apiKey === undefined) {
    return ended(RUNNER_END.FAILED, NO_KEY);
  }

  if (onHost && apiKey === undefined && !(yield* machineSignedIn(config.sdk))) {
    return ended(RUNNER_END.FAILED, CURSOR_SIGNED_OUT_DETAIL);
  }

  const opened = yield* openLaunch(context, apiKey).pipe(Effect.result);

  if (Result.isFailure(opened)) return ended(RUNNER_END.FAILED, opened.failure.detail);
  const outcome = yield* control(opened.success);

  return yield* closeLaunch(opened.success, outcome);
});
