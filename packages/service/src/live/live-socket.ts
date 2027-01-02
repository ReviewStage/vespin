import type { IncomingHttpHeaders } from "node:http";
import { CLIENT_HEADER } from "@repo/features/client-identity";
import {
  LIVE_SOCKET,
  type LiveSocketAnswer,
  type LiveSocketAsk,
  type LiveSocketClientFrame,
  liveSocketClientFrameSchema,
} from "@repo/features/live-wire";
import { sendTraceHeaders } from "@repo/features/sentry-tracing";
import { failureKind, reportUnexpected } from "@repo/runtime/effect";
import { readEither } from "@repo/wire/effect";
import { type Cause, Clock, Context, Effect, FiberSet, Option, Result, type Scope } from "effect";
import { Headers as EffectHeaders } from "effect/http";
import { CREDENTIAL_HEADER } from "../auth/session-credential.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { jsonOf } from "../http/http-effect.js";
import {
  RELAY_UPGRADE_STATUS,
  type RelayCredential,
  type RelayServer,
  relayCredential,
  relayRequestUrl,
  relayServer,
  standRelay,
} from "../http/relay-upgrade.js";
import { SOCKET_CLOSE_CODE, type VoiceFrame, type VoiceSocket } from "../http/socket.js";
import { callerTrace } from "../observability/caller-trace.js";
import type { HostedFetch } from "../orpc/handler.js";
import type { WebServices } from "../runtime.js";
import { Sync } from "../sync/watch.js";
import {
  askAnswered,
  connectionMetrics,
  countUpgradeRefused,
  POLICY_BREACH,
  type PolicyBreach,
  policyBroken,
  sendDropped,
  warnedOfBacklog,
} from "./live-socket-metrics.js";
import { AdmittedTopics, liveWatches } from "./live-watches.js";

const MAXIMUM_FRAME_BYTES = 64 * 1024;

const MAXIMUM_OPEN_ASKS = 128;

const ASK_SPAN = "live.socket.ask";

const readFrame = readEither(liveSocketClientFrameSchema);

function clientFrameOf(frame: VoiceFrame): LiveSocketClientFrame | undefined {
  if (!("text" in frame)) return undefined;
  const read = readFrame(jsonOf(frame.text));

  return Result.isSuccess(read) ? read.success : undefined;
}

function upgradeHeaders(credential: RelayCredential, named: URLSearchParams): Headers {
  const headers =
    "bearer" in credential
      ? new Headers({ [CREDENTIAL_HEADER.AUTHORIZATION]: credential.bearer })
      : new Headers(credential.page);

  for (const header of Object.values(CLIENT_HEADER)) {
    const value = named.get(header);

    if (value !== null) headers.set(header, value);
  }

  return headers;
}

function askHeaders(upgrade: Headers, { trace }: LiveSocketAsk): Headers {
  const headers = new Headers(upgrade);

  if (trace !== undefined) {
    for (const [name, value] of Object.entries(sendTraceHeaders(trace))) headers.set(name, value);
  }

  return headers;
}

interface AskedUpgrade {
  readonly credential: RelayCredential;
  readonly named: URLSearchParams;
}

export interface LiveSocketAnswerer {
  readonly fetch: HostedFetch;
  readonly services: Context.Context<WebServices>;
  readonly origin: string;
  readonly flush: Effect.Effect<void>;
}

const answerAsk = Effect.fnUntraced(function* (
  ask: LiveSocketAsk,
  headers: Headers,
  answerer: LiveSocketAnswerer,
): Effect.fn.Return<LiveSocketAnswer> {
  const since = yield* Clock.monotonicTimeNanos;
  const url = new URL(ask.path, answerer.origin);

  const fetched = yield* Effect.result(
    Effect.tryPromise(async (signal) => {
      const request = new Request(url, { method: "GET", headers, signal });
      const response = await answerer.fetch(request, answerer.services);

      return { status: response.status, body: await response.text() };
    }),
  );

  if (Result.isFailure(fetched)) {
    const status = HOSTED_HTTP_STATUS.INTERNAL_ERROR;
    const failure = failureKind(fetched.failure.cause);
    yield* askAnswered({ url, status, failure, since });
    yield* reportUnexpected("a live socket ask failed", { failure }, fetched.failure.cause);

    return { id: ask.id, status, body: "" };
  }

  const { status, body } = fetched.success;
  yield* askAnswered({ url, status, since });

  return { id: ask.id, status, body };
});

const tracedAnswer = (ask: LiveSocketAsk, upgrade: Headers, answerer: LiveSocketAnswerer) =>
  Effect.suspend(() => {
    const headers = askHeaders(upgrade, ask);
    const parent = Option.getOrUndefined(callerTrace(EffectHeaders.fromInput(headers)));

    return Effect.withSpan(answerAsk(ask, headers, answerer), ASK_SPAN, {
      kind: "server",
      ...(parent === undefined ? undefined : { parent }),
    });
  }).pipe(Effect.ensuring(answerer.flush));

export function answerLiveSocket(
  socket: VoiceSocket,
  credential: RelayCredential,
  answerer: LiveSocketAnswerer,
  named: URLSearchParams = new URLSearchParams(),
): Effect.Effect<void, never, Scope.Scope> {
  return Effect.gen(function* () {
    const asks = yield* FiberSet.make<void>();
    const headers = upgradeHeaders(credential, named);

    const watches = yield* liveWatches(Context.get(answerer.services, Sync), (wake) =>
      socket.send({ text: JSON.stringify(wake) }),
    );

    const closedFor = (breach: PolicyBreach) =>
      Effect.andThen(policyBroken(breach), socket.close(SOCKET_CLOSE_CODE.POLICY_VIOLATION));

    while (true) {
      const frame = yield* socket.next;

      if (Option.isNone(frame)) return;
      const ask = clientFrameOf(frame.value);

      if (ask === undefined) return yield* closedFor(POLICY_BREACH.INVALID_ASK);

      if ("unwatch" in ask) {
        yield* watches.unwatch(ask.unwatch);
        continue;
      }

      if ((yield* FiberSet.size(asks)) >= MAXIMUM_OPEN_ASKS) {
        return yield* closedFor(POLICY_BREACH.TOO_MANY_ASKS);
      }

      const watch = ask.watch === undefined ? undefined : yield* watches.open(ask.watch);

      if (ask.watch !== undefined && watch === undefined) {
        return yield* closedFor(POLICY_BREACH.TOO_MANY_WATCHES);
      }

      const asked =
        watch === undefined
          ? answerer
          : {
              ...answerer,
              services: Context.add(answerer.services, AdmittedTopics, watch.admitted),
            };

      yield* FiberSet.run(
        asks,
        Effect.gen(function* () {
          const answer = yield* tracedAnswer(ask, headers, asked);
          yield* socket.send({ text: JSON.stringify(answer) });

          if (watch !== undefined) yield* watch.answered(answer.status);
        }),
      );
    }
  });
}

function admitLiveSocketUpgrade(
  url: string | undefined,
  headers: IncomingHttpHeaders,
  ownOrigins: ReadonlySet<string>,
): { readonly status: number } | AskedUpgrade {
  const address = relayRequestUrl(url);

  if (address === null || address.pathname !== LIVE_SOCKET.PATH) {
    return { status: RELAY_UPGRADE_STATUS.NOT_FOUND };
  }

  const credential = relayCredential(headers, ownOrigins);

  return "status" in credential ? credential : { credential, named: address.searchParams };
}

function countedRefusal<A extends object>(
  answer: { readonly status: number } | A,
): { readonly status: number } | A {
  if ("status" in answer) countUpgradeRefused(answer.status);

  return answer;
}

export function liveSocketServer(): RelayServer {
  return relayServer(LIVE_SOCKET.PATH);
}

export interface LiveSocketOptions {
  readonly server: RelayServer;
  readonly ownOrigins: ReadonlySet<string>;
  readonly resolveUserId: (
    credential: RelayCredential,
  ) => Effect.Effect<Option.Option<string>, Cause.UnknownError>;
  readonly fetch: HostedFetch;
  readonly origin: string;
  readonly flush: Effect.Effect<void>;
}

export function standLiveSocket(
  options: LiveSocketOptions,
): Effect.Effect<void, never, Scope.Scope | WebServices> {
  return Effect.gen(function* () {
    const answerer = {
      fetch: options.fetch,
      services: yield* Effect.context<WebServices>(),
      origin: options.origin,
      flush: options.flush,
    };

    const connected = connectionMetrics();
    const connections = yield* FiberSet.make<void>();
    yield* Effect.addFinalizer(() => FiberSet.awaitEmpty(connections));

    yield* standRelay({
      server: options.server,
      sockets: { maxPayload: MAXIMUM_FRAME_BYTES, perMessageDeflate: true },
      admit: (request) =>
        countedRefusal(admitLiveSocketUpgrade(request.url, request.headers, options.ownOrigins)),
      accept: (asked): Effect.Effect<{ readonly status: number } | AskedUpgrade> =>
        Effect.match(options.resolveUserId(asked.credential), {
          onFailure: () => ({ status: RELAY_UPGRADE_STATUS.SERVICE_UNAVAILABLE }),
          onSuccess: (account) =>
            Option.isNone(account) ? { status: RELAY_UPGRADE_STATUS.UNAUTHORIZED } : asked,
        }).pipe(Effect.map(countedRefusal)),
      relay: (admitted, socket, webSocket) =>
        Effect.andThen(
          FiberSet.run(connections, Effect.ensuring(connected(webSocket), options.flush)),
          answerLiveSocket(
            warnedOfBacklog(socket, webSocket),
            admitted.credential,
            answerer,
            admitted.named,
          ),
        ),
      dropped: sendDropped,
    });
  });
}
