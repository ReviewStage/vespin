import { AGENT_MACHINE, type AgentMachineKind } from "@repo/features/agent-wire";
import {
  SANDBOX_STATE,
  TERMINAL_RELAY_CLOSE,
  TERMINAL_RELAY_FRAME,
  terminalRelayResizeSchema,
} from "@repo/features/terminal-wire";
import type { SandboxError } from "@repo/sandbox";
import { readEither } from "@repo/wire/effect";
import {
  type Cause,
  DateTime,
  Deferred,
  Duration,
  Effect,
  Fiber,
  Option,
  Queue,
  Ref,
  Result,
  Schedule,
  Schema,
  type Scope,
  Stream,
} from "effect";
import { CODER } from "../agents/coder-host/bounds.js";
import type { RepositoryCredential } from "../agents/github-credential.js";
import type { AgentSandboxService, TerminalSession } from "../agents/terminal/agent-sandbox.js";
import { attachTerminal, TMUX } from "../agents/terminal/tmux.js";
import { jsonOf } from "../http/http-effect.js";
import { frameBytes } from "../http/socket.js";

const TERMINAL_RELAY_BOUNDS = {
  CREDENTIAL_RETRY_AFTER: Duration.minutes(5),
  HELD_MAX_BYTES: 1024 * 1024,
  ENV: ["TERM=xterm-256color", "COLORTERM=truecolor", "LANG=C.UTF-8"],
} as const;

export type RelayFrame = { readonly text: string } | { readonly bytes: Uint8Array };

export interface RelaySocket {
  readonly frames: Stream.Stream<RelayFrame>;
  readonly send: (frame: RelayFrame) => Effect.Effect<void>;
  readonly close: (code: number, reason?: string) => Effect.Effect<void>;
}

export interface RelayAsk {
  readonly userId: string;
  readonly agentId: string;
  readonly terminalId: string;
  readonly cols: number;
  readonly rows: number;
}

export interface RelayAgent {
  readonly userId: string;
  readonly conversationId: string;
  readonly sessionId: string | undefined;
  readonly repositoryCredential: Effect.Effect<RepositoryCredential, unknown>;
  readonly memberToken: boolean;
  readonly environment: Effect.Effect<Readonly<Record<string, string>>, unknown>;
  readonly machine: AgentMachineKind;
}

export interface RelayDependencies {
  readonly reach: (
    userId: string,
    agentId: string,
  ) => Effect.Effect<Option.Option<RelayAgent>, unknown>;
  readonly sandbox: AgentSandboxService;
  readonly connect: (
    session: TerminalSession,
  ) => Effect.Effect<RelaySocket, SandboxError, Scope.Scope>;
  readonly touch: (sessionId: string) => Effect.Effect<void, SandboxError>;
  readonly claimRenewal: (
    conversationId: string,
    sandboxSessionId: string,
    now: Date,
    renewedBefore: Date,
  ) => Effect.Effect<boolean>;
  readonly renewedAt: (
    conversationId: string,
    sandboxSessionId: string,
  ) => Effect.Effect<Option.Option<Date>>;
  readonly releaseRenewal: (
    conversationId: string,
    sandboxSessionId: string,
    claimedAt: Date,
  ) => Effect.Effect<void>;
}

const NORMAL_CLOSE = 1000;

const PIPE_END = {
  DEVICE_LEFT: "device-left",
  UPSTREAM_LEFT: "upstream-left",
  EXITED: "exited",
} as const;

type PipeEnd = (typeof PIPE_END)[keyof typeof PIPE_END];

const PtyExitSchema = Schema.Struct({ type: Schema.Literal("exit"), code: Schema.Int });

const readResize = readEither(terminalRelayResizeSchema);
const readPtyExit = readEither(PtyExitSchema);

const SANDBOX_USE_EVERY = Duration.minutes(1);

function usedWhileOpen(
  use: Effect.Effect<void, SandboxError>,
): Effect.Effect<void, never, Scope.Scope> {
  const logged = Effect.catch(use, (failure) =>
    Effect.logWarning(`a sandbox was not touched: ${failure.message}`),
  );

  return Effect.asVoid(
    Effect.forkScoped(Effect.repeat(logged, { schedule: Schedule.spaced(SANDBOX_USE_EVERY) })),
  );
}

function setCredential(
  deps: RelayDependencies,
  agent: RelayAgent,
  session: TerminalSession,
): Effect.Effect<void, unknown> {
  return Effect.flatMap(agent.repositoryCredential, (credential) =>
    deps.sandbox.setCredential(session, credential),
  );
}

function renewCredential(
  deps: RelayDependencies,
  agent: RelayAgent,
  session: TerminalSession,
  at: Date,
): Effect.Effect<boolean> {
  return Effect.gen(function* () {
    const { sandboxSessionId } = session;
    const renewedBefore = new Date(at.getTime() - Duration.toMillis(CODER.GITHUB_TOKEN_REFRESH));

    const claimed = yield* deps.claimRenewal(
      agent.conversationId,
      sandboxSessionId,
      at,
      renewedBefore,
    );

    if (!claimed) return false;

    return yield* setCredential(deps, agent, session).pipe(
      Effect.as(true),
      Effect.onError(() => deps.releaseRenewal(agent.conversationId, sandboxSessionId, at)),
      Effect.catch(() =>
        Effect.as(Effect.logWarning("a terminal's GitHub credential was not renewed"), false),
      ),
    );
  });
}

function credentialRound(
  deps: RelayDependencies,
  agent: RelayAgent,
  session: TerminalSession,
): Effect.Effect<Duration.Duration> {
  return Effect.gen(function* () {
    const renewedAt = yield* deps.renewedAt(agent.conversationId, session.sandboxSessionId);
    const at = yield* DateTime.nowAsDate;
    const refresh = Duration.toMillis(CODER.GITHUB_TOKEN_REFRESH);

    if (Option.isSome(renewedAt)) {
      const dueIn = renewedAt.value.getTime() + refresh - at.getTime();

      if (dueIn >= 0) return Duration.millis(dueIn + 1);
    }

    const renewed = yield* renewCredential(deps, agent, session, at);

    return renewed ? CODER.GITHUB_TOKEN_REFRESH : TERMINAL_RELAY_BOUNDS.CREDENTIAL_RETRY_AFTER;
  });
}

function keepCredential(
  deps: RelayDependencies,
  agent: RelayAgent,
  session: TerminalSession,
  firstSet: Deferred.Deferred<void>,
): Effect.Effect<void> {
  const firstDone = Deferred.succeed(firstSet, undefined);

  if (agent.memberToken) {
    const set = setCredential(deps, agent, session).pipe(
      Effect.tapError(() => Effect.logWarning("a terminal's GitHub credential was not set")),
      Effect.ensuring(firstDone),
    );

    return Effect.ignore(
      Effect.retry(set, {
        schedule: Schedule.spaced(TERMINAL_RELAY_BOUNDS.CREDENTIAL_RETRY_AFTER),
      }),
    );
  }

  return Effect.forever(
    Effect.flatMap(Effect.tap(credentialRound(deps, agent, session), firstDone), Effect.sleep),
  );
}

function readDevice(
  device: RelaySocket,
  fromDevice: Queue.Queue<RelayFrame, Cause.Done>,
  held: Ref.Ref<number | undefined>,
  overheld: Deferred.Deferred<void>,
): Effect.Effect<void> {
  const read = Stream.runForEach(device.frames, (frame) =>
    Effect.gen(function* () {
      const bytes = yield* Ref.updateAndGet(held, (sum) =>
        sum === undefined ? undefined : sum + frameBytes(frame),
      );

      if (bytes !== undefined && bytes > TERMINAL_RELAY_BOUNDS.HELD_MAX_BYTES) {
        yield* Deferred.succeed(overheld, undefined);
      }

      yield* Queue.offer(fromDevice, frame);
    }),
  );

  return Effect.ensuring(read, Queue.end(fromDevice));
}

function deviceToPty(
  fromDevice: Stream.Stream<RelayFrame>,
  pty: RelaySocket,
  readOnly: boolean,
): Effect.Effect<PipeEnd> {
  return Effect.gen(function* () {
    yield* Stream.runForEach(fromDevice, (frame) => {
      if ("bytes" in frame) return readOnly ? Effect.void : pty.send(frame);
      const resize = readResize(jsonOf(frame.text));

      if (Result.isFailure(resize)) return Effect.void;
      const { cols, rows } = resize.success;

      return pty.send({ text: JSON.stringify({ type: TERMINAL_RELAY_FRAME.RESIZE, cols, rows }) });
    });

    return PIPE_END.DEVICE_LEFT;
  });
}

function ptyToDevice(device: RelaySocket, pty: RelaySocket): Effect.Effect<PipeEnd> {
  return Effect.gen(function* () {
    const exited = yield* Ref.make(false);
    yield* Stream.runForEachWhile(pty.frames, (frame) => {
      if ("bytes" in frame) return Effect.as(device.send(frame), true);
      const exit = readPtyExit(jsonOf(frame.text));

      if (Result.isFailure(exit)) {
        const output = device.send({ bytes: new TextEncoder().encode(frame.text) });

        return Effect.as(output, true);
      }

      const { code } = exit.success;

      return Effect.as(
        Effect.andThen(
          Ref.set(exited, true),
          device.send({ text: JSON.stringify({ type: TERMINAL_RELAY_FRAME.EXITED, code }) }),
        ),
        false,
      );
    });

    return (yield* Ref.get(exited)) ? PIPE_END.EXITED : PIPE_END.UPSTREAM_LEFT;
  });
}

const CLOSE_OF_END = {
  [PIPE_END.UPSTREAM_LEFT]: TERMINAL_RELAY_CLOSE.UNAVAILABLE,
  [PIPE_END.EXITED]: TERMINAL_RELAY_CLOSE.EXITED,
} as const satisfies Record<Exclude<PipeEnd, typeof PIPE_END.DEVICE_LEFT>, number>;

export function relayTerminal(
  device: RelaySocket,
  ask: RelayAsk,
  deps: RelayDependencies,
): Effect.Effect<void, never, Scope.Scope> {
  return Effect.gen(function* () {
    const reached = yield* Effect.result(deps.reach(ask.userId, ask.agentId));

    if (Result.isFailure(reached)) return yield* device.close(TERMINAL_RELAY_CLOSE.UNAVAILABLE);

    if (Option.isNone(reached.success)) return yield* device.close(TERMINAL_RELAY_CLOSE.GONE);
    const agent = reached.success.value;

    if (agent.machine !== AGENT_MACHINE.DEVICE) {
      return yield* device.close(TERMINAL_RELAY_CLOSE.UNAVAILABLE);
    }

    if (agent.sessionId === undefined) return yield* device.close(TERMINAL_RELAY_CLOSE.STARTING);

    const environment = yield* agent.environment.pipe(
      Effect.catch(() => Effect.as(Effect.logWarning("a terminal's variables were not read"), {})),
    );

    const attached = yield* Effect.result(
      deps.sandbox.attach(agent.sessionId, ask.terminalId, environment),
    );

    if (Result.isFailure(attached)) return yield* device.close(TERMINAL_RELAY_CLOSE.UNAVAILABLE);
    const sandbox = attached.success;

    if (sandbox.state !== SANDBOX_STATE.RUNNING) {
      return yield* device.close(
        sandbox.state === SANDBOX_STATE.STOPPED
          ? TERMINAL_RELAY_CLOSE.STOPPED
          : TERMINAL_RELAY_CLOSE.STARTING,
      );
    }

    yield* usedWhileOpen(deps.touch(agent.sessionId));
    const fromDevice = yield* Queue.make<RelayFrame, Cause.Done>();
    const held = yield* Ref.make<number | undefined>(0);
    const overheld = yield* Deferred.make<void>();
    const deviceLeft = yield* Effect.forkScoped(readDevice(device, fromDevice, held, overheld));

    const session: TerminalSession = {
      sessionId: agent.sessionId,
      name: sandbox.sandboxName,
      sandboxSessionId: sandbox.sandboxSessionId,
    };

    const firstRenewed = yield* Deferred.make<void>();
    yield* Effect.forkScoped(keepCredential(deps, agent, session, firstRenewed));
    const pty = yield* Effect.result(deps.connect(session));

    if (Result.isFailure(pty)) return yield* device.close(TERMINAL_RELAY_CLOSE.UNAVAILABLE);
    const start = attachTerminal(ask.terminalId);
    yield* pty.success.send({
      text: JSON.stringify({
        type: "start",
        command: start.command,
        args: start.args,
        env: TERMINAL_RELAY_BOUNDS.ENV,
        cwd: TMUX.START_DIRECTORY,
        cols: ask.cols,
        rows: ask.rows,
      }),
    });

    const leftFirst = yield* Effect.raceAll([
      Effect.as(Deferred.await(firstRenewed), false),
      Effect.as(Deferred.await(overheld), false),
      Effect.as(Fiber.join(deviceLeft), true),
    ]);

    yield* Ref.set(held, undefined);

    if (leftFirst) return yield* pty.success.close(NORMAL_CLOSE);
    yield* device.send({ text: JSON.stringify({ type: TERMINAL_RELAY_FRAME.ATTACHED }) });

    const end = yield* Effect.raceAll([
      deviceToPty(Stream.fromQueue(fromDevice), pty.success, sandbox.readOnly),
      ptyToDevice(device, pty.success),
    ]);

    yield* pty.success.close(NORMAL_CLOSE);

    if (end !== PIPE_END.DEVICE_LEFT) yield* device.close(CLOSE_OF_END[end]);
  });
}
