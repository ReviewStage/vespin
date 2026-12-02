import { connect } from "node:net";
import { Context, Data, Duration, Effect, Layer, Predicate, Schedule } from "effect";
import type { CodexErrorInfo } from "./codex-protocol/v2/index.js";
import { CODEX_ERROR_INFO, codexErrorKind, RUNNER_RECONNECT } from "./protocol.js";

const CLAUDE_CODE_CONNECTION_WORDS: readonly string[] = [
  "Connection error",
  "Connection lost",
  "Connection to the API was lost",
  "Connection closed before the response finished",
  "No response from API",
  "Request timed out",
  "ECONNREFUSED",
  "ECONNRESET",
  "ENOTFOUND",
  "ETIMEDOUT",
  "EAI_AGAIN",
  "ENETUNREACH",
  "EHOSTUNREACH",
  "ENETDOWN",
  "EPIPE",
];

export function claudeCodeConnectionLost(
  result: Readonly<{ result?: string | undefined; api_error_status?: number | null | undefined }>,
): boolean {
  if (result.api_error_status !== undefined && result.api_error_status !== null) return false;
  const said = result.result ?? "";

  return CLAUDE_CODE_CONNECTION_WORDS.some((word) => said.includes(word));
}

const CODEX_CONNECTION_KINDS: ReadonlySet<string> = new Set([
  CODEX_ERROR_INFO.HTTP_CONNECTION_FAILED,
  CODEX_ERROR_INFO.RESPONSE_STREAM_CONNECTION_FAILED,
  CODEX_ERROR_INFO.RESPONSE_STREAM_DISCONNECTED,
  CODEX_ERROR_INFO.RESPONSE_TOO_MANY_FAILED_ATTEMPTS,
]);

export function codexConnectionLost(info: CodexErrorInfo | null | undefined): boolean {
  const kind = codexErrorKind(info);

  if (kind === undefined || !CODEX_CONNECTION_KINDS.has(kind)) return false;

  if (!Predicate.isObjectOrArray(info)) return true;
  const detail: unknown = Object.values(info)[0];

  const status =
    Predicate.isObjectOrArray(detail) && "httpStatusCode" in detail ? detail.httpStatusCode : null;

  return status === null || status === undefined;
}

export interface ProbeTarget {
  readonly host: string;
  readonly port: number;
}

const HTTPS_PORT = 443;
const HTTP_PORT = 80;

const PROXY_VARIABLES = ["HTTPS_PROXY", "https_proxy", "ALL_PROXY", "all_proxy"] as const;

function portOf(url: URL): number {
  if (url.port !== "") return Number(url.port);

  return url.protocol === "http:" ? HTTP_PORT : HTTPS_PORT;
}

function targetOfUrl(url: URL): ProbeTarget {
  const host =
    url.hostname.startsWith("[") && url.hostname.endsWith("]")
      ? url.hostname.slice(1, -1)
      : url.hostname;

  return { host, port: portOf(url) };
}

export function providerTargetOf(urlOrHost: string): ProbeTarget {
  try {
    const url = new URL(urlOrHost);

    if (url.hostname !== "") return targetOfUrl(url);
  } catch {}

  return { host: urlOrHost, port: HTTPS_PORT };
}

export function probeTargetOf(
  env: Readonly<Record<string, string | undefined>>,
  provider: ProbeTarget,
): ProbeTarget {
  for (const name of PROXY_VARIABLES) {
    const proxy = env[name];

    if (proxy === undefined || proxy === "") continue;

    try {
      const url = new URL(proxy);

      if (url.hostname === "") continue;

      return targetOfUrl(url);
    } catch {}
  }

  return provider;
}

export class Unreachable extends Data.TaggedError("Unreachable")<{
  readonly target: ProbeTarget;
}> {}

export class ProviderProbe extends Context.Service<
  ProviderProbe,
  {
    readonly reach: (target: ProbeTarget) => Effect.Effect<void, Unreachable>;
  }
>()("@repo/agent-runner/ProviderProbe") {}

export const providerProbeLive: Layer.Layer<ProviderProbe> = Layer.succeed(ProviderProbe, {
  reach: (target) =>
    Effect.callback<void, Unreachable>((resume) => {
      const socket = connect({ host: target.host, port: target.port });
      socket.once("connect", () => {
        socket.destroy();
        resume(Effect.void);
      });
      socket.once("error", () => resume(Effect.fail(new Unreachable({ target }))));

      return Effect.sync(() => socket.destroy());
    }).pipe(
      Effect.timeoutOrElse({
        duration: Duration.millis(RUNNER_RECONNECT.PROBE_TIMEOUT_MS),
        orElse: () => Effect.fail(new Unreachable({ target })),
      }),
    ),
});

const PROBE_BACKOFF = Schedule.exponential(Duration.millis(RUNNER_RECONNECT.FIRST_WAIT_MS)).pipe(
  Schedule.modifyDelay(({ duration }) =>
    Effect.succeed(Duration.min(duration, Duration.millis(RUNNER_RECONNECT.LONGEST_WAIT_MS))),
  ),
  Schedule.upTo({ duration: Duration.millis(RUNNER_RECONNECT.GIVE_UP_MS) }),
);

export const awaitProvider = Effect.fn("agent-runner/awaitProvider")(function* (
  target: ProbeTarget,
) {
  const probe = yield* ProviderProbe;

  return yield* probe.reach(target).pipe(
    Effect.retry({ schedule: PROBE_BACKOFF }),
    Effect.as(true),
    Effect.catchTag("Unreachable", () => Effect.succeed(false)),
  );
});
