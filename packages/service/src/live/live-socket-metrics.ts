import { HOSTED_SERVICE_PATH } from "@repo/features";
import { isHeldRead, LIVE_READ_HOLD, LIVE_SOCKET } from "@repo/features/live-wire";
import * as Sentry from "@sentry/effect";
import { Clock, Duration, Effect } from "effect";
import { WebSocket } from "ws";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { RELAY_UPGRADE_STATUS } from "../http/relay-upgrade.js";
import { SOCKET_CLOSE_CODE, type VoiceSocket } from "../http/socket.js";

const LIVE_SOCKET_METRIC = {
  CONNECTIONS: "app.live_socket.connections",
  UPGRADES: "app.live_socket.upgrades",
  DISCONNECTS: "app.live_socket.disconnects",
  ASKS: "app.live_socket.asks",
  POLICY_VIOLATIONS: "app.live_socket.policy_violations",
  SEND_DROPS: "app.live_socket.send_drops",
} as const;

const UPGRADE_ACCEPTED = "accepted";

const UPGRADE_REFUSAL: ReadonlyMap<number, string> = new Map([
  [RELAY_UPGRADE_STATUS.UNAUTHORIZED, "unauthorized"],
  [RELAY_UPGRADE_STATUS.FORBIDDEN, "forbidden"],
  [RELAY_UPGRADE_STATUS.NOT_FOUND, "not_found"],
  [RELAY_UPGRADE_STATUS.SERVICE_UNAVAILABLE, "unavailable"],
]);

export const POLICY_BREACH = {
  INVALID_ASK: "invalid_ask",
  TOO_MANY_ASKS: "too_many_asks",
  TOO_MANY_WATCHES: "too_many_watches",
} as const;

export type PolicyBreach = (typeof POLICY_BREACH)[keyof typeof POLICY_BREACH];

const SLOW_ASK = Duration.seconds(1);

const HIGH_BUFFERED_BYTES = 1024 * 1024;

const ABNORMAL_CLOSE_CODE = 1006;

const UNKNOWN = "other";

const LIVE_READ_PATHS: ReadonlySet<string> = new Set(
  Object.values(HOSTED_SERVICE_PATH).filter((path) => path.startsWith(LIVE_SOCKET.READ_PREFIX)),
);

const elapsedSince = (since: bigint): Effect.Effect<Duration.Duration> =>
  Effect.map(Clock.monotonicTimeNanos, (now) => Duration.nanos(now - since));

export function countUpgradeRefused(status: number): void {
  Sentry.metrics.count(LIVE_SOCKET_METRIC.UPGRADES, 1, {
    attributes: { outcome: UPGRADE_REFUSAL.get(status) ?? UNKNOWN },
  });
}

export const sendDropped: Effect.Effect<void> = Effect.sync(() =>
  Sentry.metrics.count(LIVE_SOCKET_METRIC.SEND_DROPS, 1),
);

export const policyBroken = (reason: PolicyBreach): Effect.Effect<void> =>
  Effect.suspend(() => {
    Sentry.metrics.count(LIVE_SOCKET_METRIC.POLICY_VIOLATIONS, 1, { attributes: { reason } });

    return Effect.annotateLogs(Effect.logWarning("a live socket broke its policy"), {
      code: SOCKET_CLOSE_CODE.POLICY_VIOLATION,
      reason,
    });
  });

interface AskOutcome {
  readonly url: URL;
  readonly status: number;
  readonly failure?: string;
  readonly since: bigint;
}

export const askAnswered = Effect.fnUntraced(function* (asked: AskOutcome) {
  const { url, status, failure } = asked;
  const took = yield* elapsedSince(asked.since);
  Sentry.metrics.count(LIVE_SOCKET_METRIC.ASKS, 1, { attributes: { status: String(status) } });

  const report = {
    path: LIVE_READ_PATHS.has(url.pathname) ? url.pathname : UNKNOWN,
    status,
    durationMs: Duration.toMillis(took),
  };

  if (failure !== undefined) {
    return yield* Effect.annotateLogs(Effect.logError("a live socket ask failed"), {
      ...report,
      kind: failure,
    });
  }

  if (status < HOSTED_HTTP_STATUS.OK || status >= 300) {
    return yield* Effect.annotateLogs(Effect.logWarning("a live socket ask was refused"), report);
  }

  const expected = isHeldRead(url) ? Duration.sum(LIVE_READ_HOLD, SLOW_ASK) : SLOW_ASK;

  if (Duration.isGreaterThan(took, expected)) {
    yield* Effect.annotateLogs(Effect.logWarning("a live socket ask was slow"), report);
  }
});

const closeCode = (webSocket: WebSocket): Effect.Effect<number> =>
  Effect.callback((resume) => {
    if (webSocket.readyState === WebSocket.CLOSED) {
      resume(Effect.succeed(ABNORMAL_CLOSE_CODE));

      return;
    }

    webSocket.once("close", (code) => resume(Effect.succeed(code)));
  });

export function connectionMetrics(): (webSocket: WebSocket) => Effect.Effect<void> {
  let open = 0;

  const moved = (by: 1 | -1) => {
    open += by;
    Sentry.metrics.gauge(LIVE_SOCKET_METRIC.CONNECTIONS, open);
  };

  return Effect.fnUntraced(function* (webSocket) {
    const since = yield* Clock.monotonicTimeNanos;
    Sentry.metrics.count(LIVE_SOCKET_METRIC.UPGRADES, 1, {
      attributes: { outcome: UPGRADE_ACCEPTED },
    });
    moved(1);

    const code = yield* closeCode(webSocket);
    const lasted = yield* elapsedSince(since);
    moved(-1);
    Sentry.metrics.count(LIVE_SOCKET_METRIC.DISCONNECTS, 1, { attributes: { code: String(code) } });
    yield* Effect.annotateLogs(Effect.logInfo("a live socket closed"), {
      code,
      durationMs: Duration.toMillis(lasted),
    });
  });
}

export function warnedOfBacklog(
  socket: VoiceSocket,
  webSocket: Pick<WebSocket, "bufferedAmount">,
): VoiceSocket {
  let warned = false;

  const backlog = Effect.suspend(() => {
    const { bufferedAmount } = webSocket;

    if (warned || bufferedAmount < HIGH_BUFFERED_BYTES) return Effect.void;
    warned = true;

    return Effect.annotateLogs(Effect.logWarning("a live socket is slow to drain"), {
      bufferedBytes: bufferedAmount,
    });
  });

  return { ...socket, send: (frame) => Effect.andThen(backlog, socket.send(frame)) };
}
