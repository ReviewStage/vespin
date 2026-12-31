import {
  HTTP_STATUS,
  isWireArray,
  type RunnerHandshake,
  RunnerProtocolRefusalSchema,
  WireValueSchema,
} from "@repo/wire";
import { CANONICAL_CALLS_KEY } from "@repo/wire/ui-messages";
import {
  Cause,
  Data,
  Deferred,
  Duration,
  Effect,
  Fiber,
  Option,
  Predicate,
  Queue,
  Redacted,
  Schedule,
  Schema,
  type Scope,
} from "effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import {
  type LaunchFailure,
  RUNNER_EVENT,
  RUNNER_EVENTS_MAX_BYTES,
  RUNNER_FAILURE,
  RUNNER_HEARTBEAT,
  RUNNER_KEPT_PICTURE_KEY,
  type RunnerEvent,
  type RunnerMessage,
  type RunnerPictureAnswer,
} from "./protocol.js";
import { longestFirst, redactedText } from "./secret-scrub.js";
import { HTTP_OK, SERVICE_BACKOFF, transientStatus } from "./service-retry.js";

const BATCH_MAX = 256;

const POST_TIMEOUT = Duration.millis(RUNNER_HEARTBEAT.TIMEOUT_MS);

const STOP_DRAIN = POST_TIMEOUT;

const END_DRAIN = Duration.hours(1);

const BATCH_REFUSED_STATUS = new Set([400, 413]);

export class EventsUndelivered extends Data.TaggedError("EventsUndelivered")<{
  readonly transient: boolean;
  readonly batchRefused?: boolean;
  readonly protocolRefused?: boolean;
  readonly detail: string;
}> {}

export function undeliveredFailure({ protocolRefused, detail }: EventsUndelivered): LaunchFailure {
  return {
    failure: protocolRefused === true ? RUNNER_FAILURE.REFUSED : RUNNER_FAILURE.CRASHED,
    detail,
  };
}

interface SinkOptions {
  readonly url: string;
  readonly bearer: Redacted.Redacted;
  readonly firstSequence: number;
  readonly secrets: readonly Redacted.Redacted[];
  readonly picturesUrl?: string | undefined;
  readonly handshake: RunnerHandshake;
}

export interface EventSink {
  readonly emit: (message: RunnerMessage) => Effect.Effect<void>;
  readonly drain: Effect.Effect<void, EventsUndelivered>;
  readonly drainStopped: Effect.Effect<void, EventsUndelivered>;
  readonly undelivered: Effect.Effect<EventsUndelivered>;
  readonly withhold: (secret: Redacted.Redacted) => Effect.Effect<void>;
}

const LOGGED_TYPES: ReadonlySet<string> = new Set([RUNNER_EVENT.END, "result", "status", "system"]);

const TASK_NOTIFICATION = "task_notification";

function reachesLogs(message: RunnerMessage): boolean {
  if (!("type" in message) || !LOGGED_TYPES.has(message.type)) return false;

  return !("subtype" in message) || message.subtype !== TASK_NOTIFICATION;
}

const BYTES_LEFT_OUT = "";

const EVENT_WORDS_MAX = RUNNER_EVENTS_MAX_BYTES / 2;

const WORDS_KEPT_WHOLE = 1024;

type Json = string | number | boolean | null | readonly Json[] | { readonly [key: string]: Json };

type JsonObject = { readonly [key: string]: Json };

interface InlineBytes {
  readonly leftOut: JsonObject;
  readonly picture?: string;
}

type KeepPicture = (data: string) => Effect.Effect<Option.Option<Json>>;

const BASE64_SOURCE = "base64";

const isImageMediaType = (value: Json | undefined): boolean =>
  Predicate.isString(value) && value.startsWith("image/");

const isJsonObject = (value: Json | undefined): value is JsonObject =>
  Predicate.isObject(value) && !isWireArray(value);

function inlineBytesOf(block: JsonObject): InlineBytes | undefined {
  const { source } = block;

  if (isJsonObject(source) && source.type === BASE64_SOURCE && Predicate.isString(source.data)) {
    const leftOut = { ...block, source: { ...source, data: BYTES_LEFT_OUT } };

    return isImageMediaType(source.media_type) ? { leftOut, picture: source.data } : { leftOut };
  }

  if (
    block.type === "image" &&
    Predicate.isString(block.data) &&
    isImageMediaType(block.mimeType)
  ) {
    return { leftOut: { ...block, data: BYTES_LEFT_OUT }, picture: block.data };
  }

  if (block.type === "imageGeneration" && Predicate.isString(block.result)) {
    return { leftOut: { ...block, result: BYTES_LEFT_OUT } };
  }

  if (Predicate.isString(block.base64) && Predicate.isNumber(block.originalSize)) {
    return { leftOut: { ...block, base64: BYTES_LEFT_OUT } };
  }

  return undefined;
}

function cutWords(text: string, room: number): string {
  const bytes = Buffer.from(text, "utf8");

  const kept = bytes
    .subarray(0, room)
    .toString("utf8")
    .replace(/\uFFFD$/, "");

  return `${kept}…[${bytes.byteLength - room} bytes left out]`;
}

class EventWalk {
  room = EVENT_WORDS_MAX;
  cut = false;

  constructor(
    readonly shown: (text: string) => string,
    readonly keep: KeepPicture,
  ) {}

  words(text: string): string {
    const shown = this.shown(text);
    const bytes = Buffer.byteLength(shown, "utf8");

    if (bytes <= WORDS_KEPT_WHOLE || bytes <= this.room) {
      this.room = Math.max(0, this.room - bytes);

      return shown;
    }

    const cut = cutWords(shown, this.room);
    this.room = 0;
    this.cut = true;

    return cut;
  }
}

const boundedJson = Effect.fnUntraced(function* (
  value: Json,
  walk: EventWalk,
): Effect.fn.Return<Json> {
  if (Predicate.isString(value)) return walk.words(value);

  if (isWireArray(value)) {
    const each: Json[] = [];

    for (const item of value) each.push(yield* boundedJson(item, walk));

    return each;
  }

  if (!Predicate.isObject(value)) return value;
  const object: JsonObject = value;
  const inline = inlineBytesOf(object);
  const kept = inline?.picture === undefined ? Option.none() : yield* walk.keep(inline.picture);

  if (Option.isSome(kept)) {
    return { type: object.type ?? "image", [RUNNER_KEPT_PICTURE_KEY]: kept.value };
  }

  const walked: [string, Json][] = [];

  for (const [key, each] of Object.entries(inline?.leftOut ?? object)) {
    walked.push([walk.shown(key), yield* boundedJson(each, walk)]);
  }

  return Object.fromEntries(walked);
});

const HEARTBEAT_BODY = JSON.stringify({ events: [] });

function bodyOf(handshake: RunnerHandshake, events: readonly string[]): string {
  return `{"handshake":${JSON.stringify(handshake)},"events":[${events.join(",")}]}`;
}

interface FirstBody {
  readonly body: string;
  readonly count: number;
}

const firstBodyWithin = Effect.fnUntraced(function* (
  handshake: RunnerHandshake,
  events: readonly RunnerEvent[],
  secrets: readonly Redacted.Redacted[],
  keep: KeepPicture,
  maxBytes: number,
): Effect.fn.Return<FirstBody> {
  const held: string[] = [];
  const envelopeBytes = Buffer.byteLength(bodyOf(handshake, []));
  let bytes = envelopeBytes;

  for (const event of events) {
    const text = yield* eventText(event, secrets, keep, maxBytes - envelopeBytes);
    const size = Buffer.byteLength(text) + 1;

    if (held.length > 0 && bytes + size > maxBytes) break;
    held.push(text);
    bytes += size;
  }

  return { body: bodyOf(handshake, held), count: held.length };
});

function withoutCanonicalCalls(posted: JsonObject) {
  const { [CANONICAL_CALLS_KEY]: canonicalCalls, ...message } = posted;

  return { message, canonicalCalls };
}

const eventText = Effect.fnUntraced(function* (
  event: RunnerEvent,
  secrets: readonly Redacted.Redacted[],
  keep: KeepPicture,
  maxBytes: number,
): Effect.fn.Return<string> {
  const values = longestFirst(secrets.map((secret) => Redacted.value(secret)));

  const shown = reachesLogs(event.message)
    ? (text: string) => redactedText(text, values)
    : (text: string) => text;

  const { message, canonicalCalls } = withoutCanonicalCalls(
    JSON.parse(JSON.stringify(event.message)),
  );

  const walk = new EventWalk(shown, keep);
  const bounded = yield* boundedJson(message, walk);

  const canonical =
    canonicalCalls === undefined ? undefined : yield* boundedJson(canonicalCalls, walk);

  const native = JSON.stringify({ sequence: event.sequence, message: bounded });

  if (canonical === undefined || walk.cut || !isJsonObject(bounded)) return native;

  const both = JSON.stringify({
    sequence: event.sequence,
    message: { ...bounded, [CANONICAL_CALLS_KEY]: canonical },
  });

  return Buffer.byteLength(both) <= maxBytes ? both : native;
});

const decodePictureAnswer = Schema.decodeUnknownOption(Schema.Struct({ picture: WireValueSchema }));

class PictureUnkept extends Data.TaggedError("PictureUnkept")<{ readonly detail: string }> {}

const postPicture = Effect.fnUntraced(
  function* (
    client: HttpClient.HttpClient,
    options: SinkOptions & { readonly picturesUrl: string },
    data: string,
  ): Effect.fn.Return<Option.Option<Json>, PictureUnkept> {
    const request = HttpClientRequest.post(options.picturesUrl).pipe(
      HttpClientRequest.bearerToken(options.bearer),
      HttpClientRequest.bodyUint8Array(Buffer.from(data, "base64"), "application/octet-stream"),
    );

    const response = yield* client
      .execute(request)
      .pipe(Effect.mapError(() => new PictureUnkept({ detail: "the service did not answer" })));

    if (response.status !== HTTP_OK) {
      return yield* new PictureUnkept({ detail: `the service answered ${response.status}` });
    }

    const body = yield* response.json.pipe(
      Effect.mapError(() => new PictureUnkept({ detail: "the service's answer is not JSON" })),
    );

    return Option.map(
      decodePictureAnswer(body),
      (kept): Json => (kept satisfies RunnerPictureAnswer).picture,
    );
  },
  Effect.timeoutOrElse({
    duration: POST_TIMEOUT,
    orElse: () => Effect.fail(new PictureUnkept({ detail: "the service did not answer in time" })),
  }),
);

function batchKeeper(client: HttpClient.HttpClient, options: SinkOptions): KeepPicture {
  const { picturesUrl } = options;
  const kept = new Map<string, Option.Option<Json>>();
  let unanswered = false;

  if (picturesUrl === undefined) return () => Effect.succeed(Option.none());

  return (data) => {
    const known = kept.get(data);

    if (known !== undefined) return Effect.succeed(known);

    if (unanswered) return Effect.succeed(Option.none());

    return postPicture(client, { ...options, picturesUrl }, data).pipe(
      Effect.catch((unkept) =>
        Effect.logWarning(`agent-runner: a picture was left out: ${unkept.detail}`).pipe(
          Effect.andThen(Effect.sync(() => (unanswered = true))),
          Effect.as(Option.none()),
        ),
      ),
      Effect.tap((answer) => Effect.sync(() => kept.set(data, answer))),
    );
  };
}

const decodeProtocolRefusal = Schema.decodeUnknownOption(RunnerProtocolRefusalSchema);

function postOnce(
  client: HttpClient.HttpClient,
  options: SinkOptions,
  body: string,
): Effect.Effect<void, EventsUndelivered> {
  const request = HttpClientRequest.post(options.url).pipe(
    HttpClientRequest.bearerToken(options.bearer),
    HttpClientRequest.bodyText(body, "application/json"),
  );

  return client.execute(request).pipe(
    Effect.timeout(POST_TIMEOUT),
    Effect.mapError(
      () => new EventsUndelivered({ transient: true, detail: "Service unreachable" }),
    ),
    Effect.flatMap((response) => {
      if (response.status >= 200 && response.status < 300) return Effect.void;

      const unanswered = new EventsUndelivered({
        transient: transientStatus(response.status),
        batchRefused: BATCH_REFUSED_STATUS.has(response.status),
        detail: `The service answered ${response.status}`,
      });

      if (response.status !== HTTP_STATUS.UPGRADE_REQUIRED) return Effect.fail(unanswered);

      return response.json.pipe(
        Effect.mapError(() => unanswered),
        Effect.flatMap((body) =>
          Effect.fail(
            Option.match(decodeProtocolRefusal(body), {
              onNone: () => unanswered,
              onSome: ({ protocolRefused }) =>
                new EventsUndelivered({
                  transient: false,
                  protocolRefused: true,
                  detail: protocolRefused,
                }),
            }),
          ),
        ),
      );
    }),
  );
}

const postBatch = Effect.fn("agent-runner/postBatch")(function* (
  client: HttpClient.HttpClient,
  options: SinkOptions,
  body: string,
) {
  return yield* postOnce(client, options, body).pipe(
    Effect.retry({
      schedule: SERVICE_BACKOFF,
      while: (error) => error.transient,
    }),
  );
});

export const attachRunner = Effect.fn("agent-runner/attachRunner")(function* (
  options: SinkOptions,
  refused: Deferred.Deferred<LaunchFailure>,
) {
  const client = yield* HttpClient.HttpClient;

  yield* postBatch(client, options, bodyOf(options.handshake, [])).pipe(
    Effect.catch((undelivered) =>
      undelivered.protocolRefused === true
        ? Deferred.succeed(refused, undeliveredFailure(undelivered))
        : Effect.logWarning(`agent-runner: the handshake was not taken: ${undelivered.detail}`),
    ),
  );
});

export const openEventSink = Effect.fn("agent-runner/openEventSink")(function* (
  options: SinkOptions,
): Effect.fn.Return<EventSink, never, HttpClient.HttpClient | Scope.Scope> {
  const client = yield* HttpClient.HttpClient;
  const queue = yield* Queue.unbounded<RunnerEvent, Cause.Done>();
  let next = options.firstSequence;
  let secrets = options.secrets;

  const sendAll = Effect.gen(function* () {
    for (;;) {
      let left: readonly RunnerEvent[] = yield* Queue.takeBetween(queue, 1, BATCH_MAX);
      const keep = batchKeeper(client, options);

      while (left.length > 0) {
        const { body, count } = yield* firstBodyWithin(
          options.handshake,
          left,
          secrets,
          keep,
          RUNNER_EVENTS_MAX_BYTES,
        );

        yield* postBatch(client, options, body).pipe(
          Effect.catchIf(
            (undelivered) => undelivered.batchRefused === true,
            (refused) =>
              Effect.logWarning(
                `agent-runner: skipped ${count} event(s) the service refused: ${refused.detail}`,
              ),
          ),
        );

        left = left.slice(count);
      }
    }
  }).pipe(Effect.catchIf(Cause.isDone, () => Effect.void));

  const sender = yield* Effect.forkScoped(sendAll);

  const heartbeat = yield* Effect.forkScoped(
    Effect.schedule(
      Effect.ignore(Effect.suspend(() => postOnce(client, options, HEARTBEAT_BODY))),
      Schedule.spaced(Duration.millis(RUNNER_HEARTBEAT.EVERY_MS)),
    ),
  );

  const emit = (message: RunnerMessage) =>
    Effect.suspend(() => {
      const sequence = next;
      next += 1;

      return Queue.offer(queue, { sequence, message });
    }).pipe(Effect.asVoid);

  const sendRest = Fiber.interrupt(heartbeat).pipe(
    Effect.andThen(Queue.end(queue)),
    Effect.andThen(Fiber.join(sender)),
  );

  const drain = sendRest.pipe(
    Effect.timeoutOption(END_DRAIN),
    Effect.flatMap(
      Option.match({
        onNone: () =>
          Effect.logWarning(
            `agent-runner: gave up on unsent events after ${Duration.format(END_DRAIN)}`,
          ),
        onSome: () => Effect.void,
      }),
    ),
  );

  const drainStopped = sendRest.pipe(Effect.timeoutOption(STOP_DRAIN), Effect.asVoid);

  const undelivered = Fiber.join(sender).pipe(
    Effect.flip,
    Effect.catch(() => Effect.never),
  );

  const withhold = (secret: Redacted.Redacted) =>
    Effect.sync(() => {
      secrets = [...secrets, secret];
    });

  return { emit, drain, drainStopped, undelivered, withhold } satisfies EventSink;
});
