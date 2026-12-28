import { tmpdir } from "node:os";
import { RUNNER_PROTOCOL } from "@repo/wire";
import {
  type Cause,
  Clock,
  Deferred,
  Duration,
  Effect,
  Fiber,
  Queue,
  type Redacted,
  Result,
  Stream,
} from "effect";
import { checkoutRefresher } from "./checkout-refresh.js";
import { attachRunner, type EventSink, openEventSink, undeliveredFailure } from "./events.js";
import { claudeCodeAdapter } from "./harness/claude-code-adapter.js";
import { codexAdapter } from "./harness/codex-adapter.js";
import {
  gatewaySecretsOf,
  harnessEnvOf,
  launchCredentials,
  withUserGateway,
} from "./harness/credentials.js";
import { cursorAdapter } from "./harness/cursor-adapter.js";
import { geminiAdapter } from "./harness/gemini-adapter.js";
import { type HarnessAdapter, type HarnessOpening, openingOf } from "./harness/harness-adapter.js";
import { takeConfig } from "./harness/input-queue.js";
import {
  type LaunchContext,
  type LaunchOutcome,
  RunnerFailed,
  RunnerUnconfigured,
  runsOnHost,
} from "./launch.js";
import { failed } from "./launch-loop.js";
import { readLines } from "./lines.js";
import {
  checkoutOf,
  type LaunchFailure,
  RUNNER_CONFIG,
  RUNNER_END,
  RUNNER_ENV,
  RUNNER_EVENT,
  RUNNER_FAILURE,
  RUNNER_HARNESS,
  type RunnerConfig,
  type RunnerEndEvent,
} from "./protocol.js";
import { reclaimSandboxTemps } from "./sandbox-temp-reclaim.js";
import { HARNESS_VERSION, type LaunchTrace, launchTrace } from "./trace.js";

export interface RunnerInput {
  readonly lines: Stream.Stream<string>;
  readonly env: Readonly<Record<string, string | undefined>>;
}

export const runAgent = Effect.fn("agent-runner/runAgent")(function* (input: RunnerInput) {
  const { bearer, secrets } = yield* launchCredentials(input.env);
  const incoming = yield* Queue.unbounded<string, Cause.Done>();
  const refused = yield* Deferred.make<LaunchFailure>();
  const pulled = input.env[RUNNER_ENV.LINES_URL];

  if (pulled === undefined || pulled === "") {
    yield* Stream.runIntoQueue(input.lines, incoming).pipe(Effect.forkScoped);
  } else {
    yield* readLines({ url: pulled, bearer }, incoming).pipe(
      Effect.catch((unread) =>
        Deferred.succeed(refused, {
          failure: RUNNER_FAILURE.CRASHED,
          detail: `the service refused the launch's lines: ${unread.detail}`,
        }),
      ),
      Effect.forkScoped,
    );
  }

  const refusedBeforeConfig = Effect.flatMap(Deferred.await(refused), ({ detail }) =>
    Effect.fail(new RunnerFailed({ detail })),
  );

  const { config, handedOn } = yield* takeConfig(incoming).pipe(
    Effect.raceFirst(refusedBeforeConfig),
    Effect.timeoutOrElse({
      duration: Duration.millis(RUNNER_CONFIG.WAIT_MS),
      orElse: () =>
        Effect.fail(
          new RunnerUnconfigured({
            detail: `no config line came within ${Duration.format(Duration.millis(RUNNER_CONFIG.WAIT_MS))}`,
          }),
        ),
    }),
  );

  const lines = yield* Queue.unbounded<string, Cause.Done>();
  yield* Queue.offerAll(lines, handedOn);
  yield* Stream.runIntoQueue(Stream.fromQueue(incoming), lines).pipe(Effect.forkScoped);
  const trace = yield* launchTrace(config.trace, config.harness ?? RUNNER_HARNESS.CLAUDE_CODE);

  return yield* runLaunch({ config, lines, refused, bearer, secrets, trace, input }).pipe(
    trace.traced,
  );
});

const runAdapter = Effect.fn("agent-runner/runAdapter")(function* <Config, Services>(
  adapter: HarnessAdapter<Config, Services>,
  opening: HarnessOpening,
  context: LaunchContext<Config>,
) {
  const { config, env, bearer, trace, lines, sink, cutOff } = context;

  const launched = yield* adapter
    .launch({ config, lines, env, bearer, trace, opening, withhold: sink.withhold })
    .pipe(Effect.result);

  if (Result.isFailure(launched)) return failed(launched.failure);
  const session = launched.success;
  const posting = yield* Effect.forkScoped(Stream.runForEach(session.events, sink.emit));

  yield* Effect.forkScoped(Effect.flatMap(cutOff, session.stop));
  const outcome = yield* session.outcome;
  yield* Fiber.join(posting);

  return outcome;
});

function runHarness(config: RunnerConfig, context: Omit<LaunchContext<RunnerConfig>, "config">) {
  switch (config.harness) {
    case RUNNER_HARNESS.CODEX:
      return runAdapter(codexAdapter, openingOf(config.threadId, config), { ...context, config });
    case RUNNER_HARNESS.CURSOR:
      return runAdapter(cursorAdapter, openingOf(config.session, config), { ...context, config });
    case RUNNER_HARNESS.GEMINI:
      return runAdapter(geminiAdapter, openingOf(config.session, {}), { ...context, config });
    default:
      return runAdapter(claudeCodeAdapter, openingOf(config.resume, config), {
        ...context,
        config,
      });
  }
}

interface ReadLaunch {
  readonly config: RunnerConfig;
  readonly lines: Queue.Queue<string, Cause.Done>;
  readonly refused: Deferred.Deferred<LaunchFailure>;
  readonly bearer: Redacted.Redacted;
  readonly secrets: readonly Redacted.Redacted[];
  readonly trace: LaunchTrace;
  readonly input: RunnerInput;
}

const runLaunch = Effect.fn("agent-runner/runLaunch")(function* (read: ReadLaunch) {
  const { config, lines, refused, bearer, trace, input } = read;

  const harness = config.harness ?? RUNNER_HARNESS.CLAUDE_CODE;

  const env = withUserGateway(input.env, harness);

  const secrets = [...read.secrets, ...gatewaySecretsOf(env)];

  const posting = {
    url: config.eventsUrl,
    picturesUrl: config.picturesUrl,
    bearer,
    firstSequence: config.firstSequence,
    secrets,
    handshake: { protocol: RUNNER_PROTOCOL, harnessVersion: HARNESS_VERSION[harness] },
  };

  const posted = yield* openEventSink(posting);
  yield* attachRunner(posting, refused).pipe(Effect.forkScoped);

  const refreshCheckouts =
    config.manager === true && !runsOnHost(env)
      ? yield* checkoutRefresher(env, config.cwd)
      : Effect.void;

  const sink: EventSink = {
    ...posted,
    emit: (message) =>
      Effect.andThen(trace.observe(message), posted.emit(message)).pipe(
        Effect.tap(() =>
          "type" in message && message.type === RUNNER_EVENT.IDLE ? refreshCheckouts : Effect.void,
        ),
      ),
  };

  yield* refreshCheckouts;

  const cutOff = Effect.race(
    Effect.map(sink.undelivered, undeliveredFailure),
    Deferred.await(refused),
  );

  const context = {
    lines,
    env: harnessEnvOf(env, harness),
    bearer,
    sink,
    cutOff,
    trace,
  };

  if (!runsOnHost(env)) {
    const now = yield* Clock.currentTimeMillis;
    const temp = env.TMPDIR !== undefined && env.TMPDIR !== "" ? env.TMPDIR : tmpdir();
    yield* Effect.sync(() =>
      reclaimSandboxTemps({ checkout: checkoutOf(config), home: env.HOME, temp }, now),
    );
  }

  const outcome: LaunchOutcome = yield* runHarness(config, context);
  const { end, files } = outcome;

  const last: RunnerEndEvent = {
    type: RUNNER_EVENT.END,
    reason: end,
    ...(outcome.end === RUNNER_END.FAILED
      ? { failure: outcome.failure, detail: outcome.detail }
      : undefined),
    ...(files === undefined ? undefined : { files }),
  };

  yield* sink.emit(last);
  yield* end === RUNNER_END.STOPPED ? sink.drainStopped : sink.drain;

  return end;
});
