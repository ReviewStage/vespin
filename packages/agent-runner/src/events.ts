import { WireValueSchema } from "@repo/wire";
import {
  Cause,
  Data,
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
  RUNNER_EVENTS_MAX_BYTES,
  RUNNER_HEARTBEAT,
  RUNNER_KEPT_PICTURE_KEY,
  type RunnerEvent,
  type RunnerMessage,
  type RunnerPictureAnswer,
} from "./protocol.js";

const BATCH_MAX = 256;

const POST_RETRY = {
  FIRST: Duration.millis(250),
  LONGEST: Duration.seconds(30),
} as const;

const POST_BACKOFF = Schedule.exponential(POST_RETRY.FIRST).pipe(
  Schedule.jittered,
  Schedule.modifyDelay(({ duration }) =>
    Effect.succeed(Duration.min(duration, POST_RETRY.LONGEST)),
  ),
);

const POST_TIMEOUT = Duration.millis(RUNNER_HEARTBEAT.TIMEOUT_MS);

const STOP_DRAIN = POST_TIMEOUT;

const TRANSIENT_STATUS = new Set([408, 429]);
const SERVER_ERROR = 500;

const BATCH_REFUSED_STATUS = new Set([400, 413]);

const HTTP_OK = 200;

export class EventsUndelivered extends Data.TaggedError("EventsUndelivered")<{
  readonly transient: boolean;
  readonly batchRefused?: boolean;
  readonly detail: string;
}> {}

interface SinkOptions {
  readonly url: string;
  readonly bearer: Redacted.Redacted;
  readonly firstSequence: number;
  readonly secrets: readonly Redacted.Redacted[];
  readonly picturesUrl?: string | undefined;
}

export interface EventSink {
  readonly emit: (message: RunnerMessage) => Effect.Effect<void>;
  readonly drain: Effect.Effect<void, EventsUndelivered>;
  readonly drainStopped: Effect.Effect<void, EventsUndelivered>;
  readonly undelivered: Effect.Effect<EventsUndelivered>;
  readonly withhold: (secret: Redacted.Redacted) => Effect.Effect<void>;
}

const REDACTED = "[redacted]";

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
  Predicate.isObject(value) && !Array.isArray(value);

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

function redactedText(text: string, secrets: readonly string[]): string {
  return secrets.reduce((scrubbing, secret) => scrubbing.replaceAll(secret, REDACTED), text);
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

  constructor(
    readonly secrets: readonly string[],
    readonly keep: KeepPicture,
  ) {}

  words(text: string): string {
    const scrubbed = redactedText(text, this.secrets);
    const bytes = Buffer.byteLength(scrubbed, "utf8");

    if (bytes <= WORDS_KEPT_WHOLE || bytes <= this.room) {
      this.room = Math.max(0, this.room - bytes);

      return scrubbed;
    }

    const cut = cutWords(scrubbed, this.room);
    this.room = 0;

    return cut;
  }
}

const redacted = Effect.fnUntraced(function* (
  value: Json,
  walk: EventWalk,
): Effect.fn.Return<Json> {
  if (Predicate.isString(value)) return walk.words(value);

  if (Array.isArray(value)) {
    const each: Json[] = [];

    for (const item of value) each.push(yield* redacted(item, walk));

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
    walked.push([redactedText(key, walk.secrets), yield* redacted(each, walk)]);
  }

  return Object.fromEntries(walked);
});

function bodyOf(events: readonly string[]): string {
  return `{"events":[${events.join(",")}]}`;
}

interface FirstBody {
  readonly body: string;
  readonly count: number;
}

const firstBodyWithin = Effect.fnUntraced(function* (
  events: readonly RunnerEvent[],
  secrets: readonly Redacted.Redacted[],
  keep: KeepPicture,
  maxBytes: number,
): Effect.fn.Return<FirstBody> {
  const held: string[] = [];
  let bytes = Buffer.byteLength(bodyOf([]));

  for (const event of events) {
    const text = yield* eventText(event, secrets, keep);
    const size = Buffer.byteLength(text) + 1;

    if (held.length > 0 && bytes + size > maxBytes) break;
    held.push(text);
    bytes += size;
  }

  return { body: bodyOf(held), count: held.length };
});

const eventText = Effect.fnUntraced(function* (
  event: RunnerEvent,
  secrets: readonly Redacted.Redacted[],
  keep: KeepPicture,
): Effect.fn.Return<string> {
  const values = secrets.flatMap((secret) => {
    const value = Redacted.value(secret);

    return value === "" ? [] : [value];
  });

  const json: Json = JSON.parse(JSON.stringify(event));

  return JSON.stringify(yield* redacted(json, new EventWalk(values, keep)));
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
      const transient = response.status >= SERVER_ERROR || TRANSIENT_STATUS.has(response.status);

      return Effect.fail(
        new EventsUndelivered({
          transient,
          batchRefused: BATCH_REFUSED_STATUS.has(response.status),
          detail: `The service answered ${response.status}`,
        }),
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
      schedule: POST_BACKOFF,
      while: (error) => error.transient,
    }),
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
      Effect.ignore(Effect.suspend(() => postOnce(client, options, bodyOf([])))),
      Schedule.spaced(Duration.millis(RUNNER_HEARTBEAT.EVERY_MS)),
    ),
  );

  const emit = (message: RunnerMessage) =>
    Effect.suspend(() => {
      const sequence = next;
      next += 1;

      return Queue.offer(queue, { sequence, message });
    }).pipe(Effect.asVoid);

  const drain = Fiber.interrupt(heartbeat).pipe(
    Effect.andThen(Queue.end(queue)),
    Effect.andThen(Fiber.join(sender)),
  );

  const drainStopped = drain.pipe(Effect.timeoutOption(STOP_DRAIN), Effect.asVoid);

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
