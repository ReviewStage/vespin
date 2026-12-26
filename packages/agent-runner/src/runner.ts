import { tmpdir } from "node:os";
import { RUNNER_PROTOCOL } from "@repo/wire";
import {
  type Cause,
  Clock,
  Deferred,
  Duration,
  Effect,
  Fiber,
  Option,
  Queue,
  Redacted,
  Result,
  Schema,
  Stream,
} from "effect";
import { checkoutRefresher } from "./checkout-refresh.js";
import { attachRunner, type EventSink, openEventSink } from "./events.js";
import { claudeCodeAdapter } from "./harness/claude-code-adapter.js";
import { codexAdapter } from "./harness/codex-adapter.js";
import { cursorAdapter } from "./harness/cursor-adapter.js";
import { geminiAdapter } from "./harness/gemini-adapter.js";
import { type HarnessAdapter, type HarnessOpening, openingOf } from "./harness/harness-adapter.js";
import {
  harnessEnvOf,
  type LaunchContext,
  type LaunchOutcome,
  RunnerFailed,
  RunnerUnconfigured,
  runsOnHost,
  withUserGateway,
} from "./launch.js";
import { ended } from "./launch-loop.js";
import { readLines } from "./lines.js";
import {
  checkoutOf,
  GATEWAY_CREDENTIALS,
  GATEWAY_ENV,
  InputLineSchema,
  PROVIDER_CREDENTIALS,
  RUNNER_CONFIG,
  RUNNER_END,
  RUNNER_ENV,
  RUNNER_EVENT,
  RUNNER_HARNESS,
  type RunnerConfig,
  RunnerConfigSchema,
  type RunnerEndEvent,
  SECRET_NAMES_SEPARATOR,
} from "./protocol.js";
import { reclaimSandboxTemps } from "./sandbox-temp-reclaim.js";
import { scrubsAsNamedSecret } from "./secret-scrub.js";
import { HARNESS_VERSION, type LaunchTrace, launchTrace } from "./trace.js";

const HEADER_LINE = /\r?\n/;

const HEADER_COLON = ":";

const HEADER_SECRET_MIN_LENGTH = 16;

export interface RunnerInput {
  readonly lines: Stream.Stream<string>;
  readonly env: Readonly<Record<string, string | undefined>>;
}

const decodeConfigOption = Schema.decodeUnknownOption(Schema.fromJsonString(RunnerConfigSchema));
const decodeLine = Schema.decodeUnknownOption(Schema.fromJsonString(InputLineSchema));

function valuesOf(
  env: Readonly<Record<string, string | undefined>>,
  names: readonly string[],
): Redacted.Redacted[] {
  return names.flatMap((name) => {
    const value = env[name];

    return value === undefined || value === "" ? [] : [Redacted.make(value)];
  });
}

function namedSecretsOf(env: Readonly<Record<string, string | undefined>>): Redacted.Redacted[] {
  const names = env[RUNNER_ENV.SECRET_NAMES]?.split(SECRET_NAMES_SEPARATOR) ?? [];

  return valuesOf(env, names).filter((secret) => scrubsAsNamedSecret(Redacted.value(secret)));
}

const GIT_BEARER = "Authorization: Bearer ";

function gitProxySecretsOf(env: Readonly<Record<string, string | undefined>>): Redacted.Redacted[] {
  const count = Number(env.GIT_CONFIG_COUNT ?? 0);

  return Array.from(
    { length: Number.isInteger(count) ? count : 0 },
    (_, at) => env[`GIT_CONFIG_VALUE_${at}`],
  ).flatMap((value) =>
    value?.startsWith(GIT_BEARER) === true && value.length > GIT_BEARER.length
      ? [Redacted.make(value.slice(GIT_BEARER.length))]
      : [],
  );
}

function gatewaySecretsOf(env: Readonly<Record<string, string | undefined>>): Redacted.Redacted[] {
  const headers = (env[GATEWAY_ENV.ANTHROPIC_CUSTOM_HEADERS] ?? "").split(HEADER_LINE);

  const headerValues = headers.flatMap((line) => {
    const colon = line.indexOf(HEADER_COLON);

    return colon === -1 ? [] : [line.slice(colon + 1).trim()];
  });

  return [
    ...valuesOf(env, GATEWAY_CREDENTIALS),
    ...headerValues
      .filter((value) => value.length >= HEADER_SECRET_MIN_LENGTH)
      .map((value) => Redacted.make(value)),
  ];
}

const configTaken = Effect.fnUntraced(function* (incoming: Queue.Dequeue<string, Cause.Done>) {
  const handedOn: string[] = [];

  for (;;) {
    const text = yield* Queue.take(incoming).pipe(
      Effect.mapError(() => new RunnerFailed({ detail: "the lines ended before the config line" })),
    );

    const config = decodeConfigOption(text);

    if (Option.isSome(config)) return { config: config.value, handedOn };

    if (Option.isNone(decodeLine(text))) {
      return yield* new RunnerFailed({ detail: "the config line is not a runner config" });
    }

    handedOn.push(text);
  }
});

export const runAgent = Effect.fn("agent-runner/runAgent")(function* (input: RunnerInput) {
  const bearerValue = input.env[RUNNER_ENV.BEARER];

  if (bearerValue === undefined || bearerValue === "") {
    return yield* new RunnerFailed({ detail: `${RUNNER_ENV.BEARER} is not set` });
  }

  const bearer = Redacted.make(bearerValue);

  const tokens = valuesOf(input.env, [
    ...PROVIDER_CREDENTIALS,
    RUNNER_ENV.GIT_CREDENTIAL_TOKEN,
    RUNNER_ENV.AGY_TOKEN,
    RUNNER_ENV.AGY_AUTH_STATE,
  ]);

  const secrets = [
    bearer,
    ...tokens,
    ...gitProxySecretsOf(input.env),
    ...namedSecretsOf(input.env),
  ];

  const incoming = yield* Queue.unbounded<string, Cause.Done>();
  const refused = yield* Deferred.make<string>();
  const pulled = input.env[RUNNER_ENV.LINES_URL];

  if (pulled === undefined || pulled === "") {
    yield* Stream.runIntoQueue(input.lines, incoming).pipe(Effect.forkScoped);
  } else {
    yield* readLines({ url: pulled, bearer }, incoming).pipe(
      Effect.catch((unread) =>
        Deferred.succeed(refused, `the service refused the launch's lines: ${unread.detail}`),
      ),
      Effect.forkScoped,
    );
  }

  const refusedBeforeConfig = Effect.flatMap(Deferred.await(refused), (detail) =>
    Effect.fail(new RunnerFailed({ detail })),
  );

  const { config, handedOn } = yield* configTaken(incoming).pipe(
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
    .launch({ config, env, bearer, trace, opening, withhold: sink.withhold })
    .pipe(Effect.result);

  if (Result.isFailure(launched)) return ended(RUNNER_END.FAILED, launched.failure.detail);
  const session = launched.success;
  const posting = yield* Effect.forkScoped(Stream.runForEach(session.events, sink.emit));

  yield* Stream.fromQueue(lines).pipe(
    Stream.runForEach(session.send),
    Effect.andThen(session.closeInput),
    Effect.forkScoped,
  );
  yield* Effect.forkScoped(Effect.flatMap(cutOff, session.stop));
  const outcome = yield* session.outcome;
  yield* Fiber.join(posting);

  return outcome;
});

interface ReadLaunch {
  readonly config: RunnerConfig;
  readonly lines: Queue.Queue<string, Cause.Done>;
  readonly refused: Deferred.Deferred<string>;
  readonly bearer: Redacted.Redacted;
  readonly secrets: readonly Redacted.Redacted[];
  readonly trace: LaunchTrace;
  readonly input: RunnerInput;
}

const runLaunch = Effect.fn("agent-runner/runLaunch")(function* (read: ReadLaunch) {
  const { config, lines, refused, bearer, trace, input } = read;

  const harness = config.harness ?? RUNNER_HARNESS.CLAUDE_CODE;

  const env = harness === RUNNER_HARNESS.CLAUDE_CODE ? withUserGateway(input.env) : input.env;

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
    Effect.map(sink.undelivered, (undelivered) => undelivered.detail),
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

  const outcome: LaunchOutcome =
    config.harness === RUNNER_HARNESS.CODEX
      ? yield* runAdapter(codexAdapter, openingOf(config.threadId, config), { ...context, config })
      : config.harness === RUNNER_HARNESS.CURSOR
        ? yield* runAdapter(cursorAdapter, openingOf(config.session, config), {
            ...context,
            config,
          })
        : config.harness === RUNNER_HARNESS.GEMINI
          ? yield* runAdapter(geminiAdapter, openingOf(config.session, {}), { ...context, config })
          : yield* runAdapter(claudeCodeAdapter, openingOf(config.resume, config), {
              ...context,
              config,
            });

  const { end, failure, files } = outcome;

  const last: RunnerEndEvent = {
    type: RUNNER_EVENT.END,
    reason: end,
    ...(failure === "" ? undefined : { detail: failure }),
    ...(files === undefined ? undefined : { files }),
  };

  yield* sink.emit(last);
  yield* end === RUNNER_END.STOPPED ? sink.drainStopped : sink.drain;

  return end;
});
