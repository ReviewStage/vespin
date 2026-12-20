import { readEither } from "@repo/wire/effect";
import {
  Context,
  Data,
  Effect,
  Option,
  Redacted,
  Result,
  Schema,
  type Scope,
  Stream,
} from "effect";
import { WebSocket } from "ws";
import { EXCESS_KEYS, unparsedWire, valueFromJsonText, type WireValue } from "../core.js";
import { SOCKET_CLOSE_CODE, type VoiceFrame, voiceSocket } from "../http/socket.js";
import { HOSTED_OPENAI_DEFAULTS } from "../providers/openai.js";
import { LIVE_SESSION } from "./live-session.js";
import { VOICE_CALL_LEASE } from "./voice-call-bounds.js";

export const LIVE_SIDEBAND_EVENT = {
  STARTED: "session.started",
  CLOSED: "session.closed",
  CLOSE: "session.close",
  PAUSED: "session.paused",
  RESUMED: "session.resumed",
  INPUT_TRANSCRIPT_DELTA: "session.input_transcript.delta",
  OUTPUT_TRANSCRIPT_DELTA: "session.output_transcript.delta",
  DELEGATION_CREATED: "session.delegation.created",
  COMMENTARY_APPEND: "session.commentary.append",
} as const;

const HANDSHAKE_TIMEOUT_MS = 10_000;

const PASSING_REFUSALS: ReadonlySet<number> = new Set([408, 429]);

const UNAVAILABLE_STATUS = 503;

const VIDEO_EVENT = /\.video\./u;

const TYPE_KEY = "type";

const KEYED_STRING = /\s*:\s*"((?:[^"\\]|\\.)*)"/uy;

const LiveEventHeadSchema = Schema.Struct({ type: Schema.String, event_id: Schema.String });

const SessionClosedSchema = Schema.Struct({
  type: Schema.Literal(LIVE_SIDEBAND_EVENT.CLOSED),
  usage: Schema.Struct({ seconds: Schema.Number.check(Schema.isGreaterThanOrEqualTo(0)) }),
});

const optionalString = Schema.optionalKey(Schema.String);

const SessionStartedSchema = Schema.Struct({
  session: Schema.Struct({
    model: optionalString,
    delegation: Schema.optionalKey(Schema.Struct({ type: optionalString })),
    audio: Schema.optionalKey(
      Schema.Struct({
        input: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
        output: Schema.optionalKey(Schema.Struct({ voice: optionalString })),
      }),
    ),
    wake_policy: Schema.optionalKey(
      Schema.Struct({ type: optionalString, vad_threshold: Schema.optionalKey(Schema.Number) }),
    ),
    idle_timeout_s: Schema.optionalKey(Schema.Number),
    speech_eagerness: optionalString,
  }),
});

export interface LiveEvent {
  readonly type: string;
  readonly eventId: string;
  readonly body: WireValue;
}

interface LiveSideband {
  readonly events: Stream.Stream<LiveEvent>;
  readonly send: (event: { readonly type: string }) => Effect.Effect<void>;
}

export class SidebandRefused extends Data.TaggedError("SidebandRefused")<{
  readonly status: number | undefined;
}> {}

interface LiveSidebandsService {
  readonly attach: (
    sessionId: string,
    key: Redacted.Redacted,
  ) => Effect.Effect<LiveSideband, SidebandRefused, Scope.Scope>;
}

export function sessionGone(refused: SidebandRefused, delivery: number): boolean {
  const { status } = refused;

  if (status === UNAVAILABLE_STATUS) return delivery >= VOICE_CALL_LEASE.UNAVAILABLE_DELIVERIES;

  return status !== undefined && status >= 400 && status < 500 && !PASSING_REFUSALS.has(status);
}

export function closedSeconds(event: LiveEvent): Option.Option<number> {
  const read = readEither(SessionClosedSchema, { excess: EXCESS_KEYS.DROP })(
    unparsedWire(event.body),
  );

  return Result.isSuccess(read) ? Option.some(read.success.usage.seconds) : Option.none();
}

export function startedConfig(event: LiveEvent): string {
  const read = readEither(SessionStartedSchema, { excess: EXCESS_KEYS.DROP })(
    unparsedWire(event.body),
  );

  if (Result.isFailure(read)) return "unread";
  const { session } = read.success;
  const input = session.audio?.input;

  return [
    `model ${session.model ?? "none"}`,
    `delegation ${session.delegation?.type ?? "none"}`,
    `voice ${session.audio?.output?.voice ?? "none"}`,
    `wake_policy ${session.wake_policy?.type ?? "none"}`,
    `vad_threshold ${session.wake_policy?.vad_threshold ?? "none"}`,
    `idle_timeout_s ${session.idle_timeout_s ?? "none"}`,
    `speech_eagerness ${session.speech_eagerness ?? "none"}`,
    `audio.input ${input === undefined ? "absent" : `[${Object.keys(input).join(", ")}]`}`,
  ].join(", ");
}

function stringEnd(text: string, start: number): number {
  let at = start + 1;

  while (at < text.length && text[at] !== '"') at += text[at] === "\\" ? 2 : 1;

  return at;
}

function typeKeyAt(text: string, start: number, end: number): boolean {
  return end - start - 1 === TYPE_KEY.length && text.startsWith(TYPE_KEY, start + 1);
}

function topLevelType(text: string): string | undefined {
  let depth = 0;

  for (let at = 0; at < text.length; at += 1) {
    const char = text[at];

    if (char === "{" || char === "[") depth += 1;
    else if (char === "}" || char === "]") depth -= 1;
    else if (char === '"') {
      const end = stringEnd(text, at);

      if (depth === 1 && typeKeyAt(text, at, end)) {
        KEYED_STRING.lastIndex = end + 1;
        const value = KEYED_STRING.exec(text);

        if (value !== null) return value[1];
      }

      at = end;
    }
  }

  return undefined;
}

function eventOf(text: string): Option.Option<LiveEvent> {
  const rawType = topLevelType(text);

  if (rawType !== undefined && VIDEO_EVENT.test(rawType)) return Option.none();
  const body = valueFromJsonText(text);
  const head = readEither(LiveEventHeadSchema, { excess: EXCESS_KEYS.DROP })(unparsedWire(body));

  if (Result.isFailure(head) || VIDEO_EVENT.test(head.success.type)) return Option.none();

  return Option.some({ type: head.success.type, eventId: head.success.event_id, body });
}

export function liveEventsOf(frames: Stream.Stream<VoiceFrame>): Stream.Stream<LiveEvent> {
  return Stream.filterMap(frames, (frame) => {
    const event = "text" in frame ? eventOf(frame.text) : Option.none();

    return Option.isSome(event) ? Result.succeed(event.value) : Result.fail(undefined);
  });
}

function attachUrl(sessionId: string): string {
  const base = HOSTED_OPENAI_DEFAULTS.BASE_URL.replace(/^http/u, "ws");

  return `${base}${LIVE_SESSION.PATH}/${encodeURIComponent(sessionId)}/attach`;
}

function openedSocket(
  sessionId: string,
  key: Redacted.Redacted,
): Effect.Effect<WebSocket, SidebandRefused> {
  return Effect.callback<WebSocket, SidebandRefused>((resume) => {
    const socket = new WebSocket(attachUrl(sessionId), {
      headers: { Authorization: `Bearer ${Redacted.value(key)}` },
      handshakeTimeout: HANDSHAKE_TIMEOUT_MS,
    });

    socket.once("open", () => {
      socket.pause();
      resume(Effect.succeed(socket));
    });
    socket.once("unexpected-response", (_request, response) => {
      socket.terminate();
      resume(Effect.fail(new SidebandRefused({ status: response.statusCode })));
    });
    socket.once("error", () => resume(Effect.fail(new SidebandRefused({ status: undefined }))));

    return Effect.sync(() => socket.terminate());
  });
}

const attachOverWs = (
  sessionId: string,
  key: Redacted.Redacted,
): Effect.Effect<LiveSideband, SidebandRefused, Scope.Scope> =>
  Effect.gen(function* () {
    const socket = yield* Effect.acquireRelease(openedSocket(sessionId, key), (open) =>
      Effect.sync(() => open.close(SOCKET_CLOSE_CODE.NORMAL)),
    );

    const frames = yield* voiceSocket(socket);
    socket.resume();

    return {
      events: liveEventsOf(frames.frames),
      send: (event) => frames.send({ text: JSON.stringify(event) }),
    };
  });

export const LiveSidebands = Context.Reference<LiveSidebandsService>(
  "@repo/service/LiveSidebands",
  { defaultValue: () => ({ attach: attachOverWs }) },
);
