import { TUNNEL_CLOSE, tunnelFrameSchema } from "@repo/features/sandbox-tunnel-wire";
import { SANDBOX_STATE } from "@repo/features/terminal-wire";
import { type InteractiveShell, ptyLinesOf, type SandboxError } from "@repo/sandbox";
import { readEither } from "@repo/wire/effect";
import {
  Deferred,
  Duration,
  Effect,
  Fiber,
  Option,
  Ref,
  Result,
  Schema,
  type Scope,
  Stream,
} from "effect";
import type { SandboxOpen } from "../agents/terminal/agent-sandbox.js";
import { EXCESS_KEYS } from "../core.js";
import { jsonOf } from "../http/http-effect.js";
import type { RelaySocket } from "../terminal/relay.js";
import { TUNNEL_BRIDGE_WORD, type TunnelBridge, tunnelBridge } from "./bridge.js";
import { MIRROR_BRIDGE_STEP, type MirrorBridgeStep } from "./mirror-bridge.js";

const TUNNEL_RELAY_BOUNDS = {
  READY_TIMEOUT: Duration.seconds(15),
  PTY: { COLS: 80, ROWS: 24, CWD: "/", ENV: ["TERM=dumb", "LANG=C.UTF-8"] },
} as const;

export interface TunnelAsk {
  readonly userId: string;
  readonly agentId: string;
  readonly bridge: TunnelBridge;
}

interface TunnelAgent {
  readonly sessionId: string | undefined;
}

export interface TunnelDependencies {
  readonly reach: (
    userId: string,
    agentId: string,
  ) => Effect.Effect<Option.Option<TunnelAgent>, unknown>;
  readonly open: (sessionId: string) => Effect.Effect<SandboxOpen, SandboxError>;
  readonly connect: (
    shell: InteractiveShell,
  ) => Effect.Effect<RelaySocket, SandboxError, Scope.Scope>;
}

const NORMAL_CLOSE = 1000;

const PIPE_END = {
  DEVICE_LEFT: "device-left",
  BRIDGE_LEFT: "bridge-left",
} as const;

type PipeEnd = (typeof PIPE_END)[keyof typeof PIPE_END];

const CLOSE_OF_END = {
  [PIPE_END.BRIDGE_LEFT]: TUNNEL_CLOSE.UNAVAILABLE,
} as const satisfies Record<Exclude<PipeEnd, typeof PIPE_END.DEVICE_LEFT>, number>;

const CLOSE_WHY = {
  REACH_FAILED: "reach-failed",
  GONE: "gone",
  NO_SESSION: "no-session",
  OPEN_FAILED: "open-failed",
  NOT_RUNNING: "not-running",
  CONNECT_FAILED: "connect-failed",
  READY_TIMEOUT: "ready-timeout",
  BRIDGE_FAILED: "bridge-failed",
  BRIDGE_LEFT: "bridge-left",
} as const;

type CloseWhy = (typeof CLOSE_WHY)[keyof typeof CLOSE_WHY];

const EXPECTED_CLOSES: ReadonlySet<CloseWhy> = new Set([
  CLOSE_WHY.GONE,
  CLOSE_WHY.NO_SESSION,
  CLOSE_WHY.NOT_RUNNING,
]);

const TUNNEL_SPAN = {
  RELAY: "tunnel.relay",
  REACH: "tunnel.reach",
  OPEN: "tunnel.open",
  CONNECT: "tunnel.connectPty",
  READY: "tunnel.bridgeReady",
} as const;

const BridgeWordSchema = Schema.Struct({
  bridge: Schema.Literal(TUNNEL_BRIDGE_WORD.READY),
});

const BridgeFailedSchema = Schema.Struct({
  bridge: Schema.Literal(TUNNEL_BRIDGE_WORD.FAILED),
  step: Schema.Literals(Object.values(MIRROR_BRIDGE_STEP)),
});

const readDeviceFrame = readEither(tunnelFrameSchema);
const readBridgeFrame = readEither(tunnelFrameSchema, { excess: EXCESS_KEYS.DROP });
const readBridgeWord = readEither(BridgeWordSchema, { excess: EXCESS_KEYS.DROP });
const readBridgeFailed = readEither(BridgeFailedSchema, { excess: EXCESS_KEYS.DROP });

function closeFor(
  device: RelaySocket,
  ask: TunnelAsk,
  code: number,
  why: CloseWhy,
  failedStep?: MirrorBridgeStep,
): Effect.Effect<void> {
  const step = failedStep === undefined ? {} : { "tunnel.bridge.failed_step": failedStep };
  const log = EXPECTED_CLOSES.has(why) ? Effect.logInfo : Effect.logWarning;

  return Effect.gen(function* () {
    yield* Effect.annotateCurrentSpan({
      "tunnel.close.code": code,
      "tunnel.close.why": why,
      ...step,
    });
    yield* log(`a tunnel closed: ${why}`).pipe(
      Effect.annotateLogs({
        "agent.id": ask.agentId,
        "tunnel.kind": ask.bridge.kind,
        "tunnel.close.code": code,
        ...step,
      }),
    );
    yield* device.close(code);
  });
}

function deviceToBridge(device: RelaySocket, pty: RelaySocket): Effect.Effect<PipeEnd> {
  return Effect.as(
    Stream.runForEach(device.frames, (frame) => {
      if (!("text" in frame) || Result.isFailure(readDeviceFrame(jsonOf(frame.text)))) {
        return Effect.void;
      }

      const line = `${frame.text.replace(/[\r\n]/g, "")}\n`;

      return pty.send({ bytes: new TextEncoder().encode(line) });
    }),
    PIPE_END.DEVICE_LEFT,
  );
}

function bridgeToDevice(
  device: RelaySocket,
  pty: RelaySocket,
  ready: Deferred.Deferred<void>,
  failedStep: Ref.Ref<MirrorBridgeStep | undefined>,
): Effect.Effect<PipeEnd> {
  return Effect.as(
    Stream.runForEach(ptyLinesOf(pty.frames), (line) => {
      const value = jsonOf(line.replace(/\r$/, ""));

      if (Result.isSuccess(readBridgeWord(value))) return Deferred.succeed(ready, undefined);
      const failed = readBridgeFailed(value);

      if (Result.isSuccess(failed)) return Ref.set(failedStep, failed.success.step);

      if (Result.isFailure(readBridgeFrame(value))) return Effect.void;

      return device.send({ text: line.replace(/\r$/, "") });
    }),
    PIPE_END.BRIDGE_LEFT,
  );
}

export function relayTunnel(
  device: RelaySocket,
  ask: TunnelAsk,
  deps: TunnelDependencies,
): Effect.Effect<void, never, Scope.Scope> {
  const close = (code: number, why: CloseWhy, failedStep?: MirrorBridgeStep) =>
    closeFor(device, ask, code, why, failedStep);

  return Effect.gen(function* () {
    const reached = yield* Effect.result(
      deps.reach(ask.userId, ask.agentId).pipe(Effect.withSpan(TUNNEL_SPAN.REACH)),
    );

    if (Result.isFailure(reached)) {
      return yield* close(TUNNEL_CLOSE.UNAVAILABLE, CLOSE_WHY.REACH_FAILED);
    }

    if (Option.isNone(reached.success)) return yield* close(TUNNEL_CLOSE.GONE, CLOSE_WHY.GONE);
    const agent = reached.success.value;
    const { sessionId } = agent;

    if (sessionId === undefined) {
      return yield* close(TUNNEL_CLOSE.NOT_RUNNING, CLOSE_WHY.NO_SESSION);
    }

    const opened = yield* Effect.result(
      deps.open(sessionId).pipe(Effect.withSpan(TUNNEL_SPAN.OPEN)),
    );

    if (Result.isFailure(opened)) {
      return yield* close(TUNNEL_CLOSE.UNAVAILABLE, CLOSE_WHY.OPEN_FAILED);
    }

    const sandbox = opened.success;

    if (sandbox.state !== SANDBOX_STATE.RUNNING) {
      return yield* close(TUNNEL_CLOSE.NOT_RUNNING, CLOSE_WHY.NOT_RUNNING);
    }

    const pty = yield* Effect.result(
      deps.connect(sandbox.shell).pipe(Effect.withSpan(TUNNEL_SPAN.CONNECT)),
    );

    if (Result.isFailure(pty)) {
      return yield* close(TUNNEL_CLOSE.UNAVAILABLE, CLOSE_WHY.CONNECT_FAILED);
    }

    const bridge = tunnelBridge(ask.bridge);
    yield* pty.success.send({
      text: JSON.stringify({
        type: "start",
        command: bridge.command,
        args: bridge.args,
        env: TUNNEL_RELAY_BOUNDS.PTY.ENV,
        cwd: TUNNEL_RELAY_BOUNDS.PTY.CWD,
        cols: TUNNEL_RELAY_BOUNDS.PTY.COLS,
        rows: TUNNEL_RELAY_BOUNDS.PTY.ROWS,
      }),
    });
    const ready = yield* Deferred.make<void>();
    const failedStep = yield* Ref.make<MirrorBridgeStep | undefined>(undefined);

    const fromBridge = yield* Effect.forkScoped(
      bridgeToDevice(device, pty.success, ready, failedStep),
    );

    const notReady = yield* Effect.raceAll([
      Effect.as(Deferred.await(ready), undefined),
      Effect.as(Fiber.await(fromBridge), CLOSE_WHY.BRIDGE_LEFT),
      Effect.as(Effect.sleep(TUNNEL_RELAY_BOUNDS.READY_TIMEOUT), CLOSE_WHY.READY_TIMEOUT),
    ]).pipe(Effect.withSpan(TUNNEL_SPAN.READY));

    if (notReady !== undefined) {
      yield* pty.success.close(NORMAL_CLOSE);

      return yield* close(TUNNEL_CLOSE.UNAVAILABLE, notReady);
    }

    const end = yield* Effect.raceAll([
      deviceToBridge(device, pty.success),
      Fiber.join(fromBridge),
    ]);

    yield* pty.success.close(NORMAL_CLOSE);

    if (end === PIPE_END.DEVICE_LEFT) return;

    const step = yield* Ref.get(failedStep);
    yield* close(
      CLOSE_OF_END[end],
      step === undefined ? CLOSE_WHY.BRIDGE_LEFT : CLOSE_WHY.BRIDGE_FAILED,
      step,
    );
  }).pipe(
    Effect.withSpan(TUNNEL_SPAN.RELAY, {
      attributes: {
        "agent.id": ask.agentId,
        "user.id": ask.userId,
        "tunnel.kind": ask.bridge.kind,
      },
    }),
  );
}
