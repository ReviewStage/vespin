import { readEither } from "@repo/wire/effect";
import {
  Context,
  Data,
  Effect,
  Option,
  type Redacted,
  Result,
  Schema,
  type Scope,
  Stream,
} from "effect";
import type OpenAI from "openai";
import type { ConnectClientEvent } from "openai/resources/live/sideband/sideband";
import { SidebandWS } from "openai/resources/live/sideband/ws";
import { EXCESS_KEYS, unparsedWire, type WireValue } from "../core.js";
import { liveClient } from "./live-session.js";
import { VOICE_CALL_LEASE } from "./voice-call-bounds.js";

export const LIVE_SIDEBAND_EVENT = {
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

const LiveEventHeadSchema = Schema.Struct({ type: Schema.String, event_id: Schema.String });

const SessionClosedSchema = Schema.Struct({
  type: Schema.Literal(LIVE_SIDEBAND_EVENT.CLOSED),
  usage: Schema.Struct({ seconds: Schema.Number.check(Schema.isGreaterThanOrEqualTo(0)) }),
});

export interface LiveEvent {
  readonly type: string;
  readonly eventId: string;
  readonly body: WireValue;
}

type SidebandMessage =
  ReturnType<SidebandWS["stream"]> extends AsyncIterable<infer Message> ? Message : never;

interface LiveSideband {
  readonly events: Stream.Stream<LiveEvent>;
  readonly send: (event: ConnectClientEvent) => Effect.Effect<void>;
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

function eventOf(message: SidebandMessage): Option.Option<LiveEvent> {
  if (message.type !== "message") return Option.none();
  const parsed: unknown = message.message;
  // SAFETY: the SDK parsed this event from one JSON text frame, so it is a wire value.
  const body = parsed as WireValue;
  const head = readEither(LiveEventHeadSchema, { excess: EXCESS_KEYS.DROP })(unparsedWire(body));

  if (Result.isFailure(head) || VIDEO_EVENT.test(head.success.type)) return Option.none();

  return Option.some({ type: head.success.type, eventId: head.success.event_id, body });
}

function refusedCommand(message: SidebandMessage): Effect.Effect<void> {
  if (message.type !== "error" || message.error.error === undefined) return Effect.void;
  const { type, code, param } = message.error.error.error;

  return Effect.logWarning(
    `GPT Live refused a voice call's event: ${type} ${code ?? "no code"} ${param ?? "no param"}`,
  );
}

function liveEventsOf(messages: Stream.Stream<SidebandMessage>): Stream.Stream<LiveEvent> {
  return messages.pipe(
    Stream.tap(refusedCommand),
    Stream.filterMap((message) => {
      const event = eventOf(message);

      return Option.isSome(event) ? Result.succeed(event.value) : Result.fail(undefined);
    }),
  );
}

interface OpenedSideband {
  readonly sideband: SidebandWS;
  readonly messages: AsyncIterable<SidebandMessage>;
}

function openedSideband(
  client: OpenAI,
  sessionId: string,
): Effect.Effect<OpenedSideband, SidebandRefused> {
  return Effect.callback<OpenedSideband, SidebandRefused>((resume) => {
    const sideband = new SidebandWS(
      client,
      { session_id: sessionId },
      { handshakeTimeout: HANDSHAKE_TIMEOUT_MS },
    );

    const messages = sideband.stream();
    const { platformSocket } = sideband.socket;

    platformSocket.once("open", () => resume(Effect.succeed({ sideband, messages })));
    platformSocket.once("unexpected-response", (_request, response) => {
      resume(Effect.fail(new SidebandRefused({ status: response.statusCode })));
      platformSocket.terminate();
    });
    sideband.on("error", () => resume(Effect.fail(new SidebandRefused({ status: undefined }))));

    return Effect.sync(() => platformSocket.terminate());
  });
}

export const attachSideband = (
  client: OpenAI,
  sessionId: string,
): Effect.Effect<LiveSideband, SidebandRefused, Scope.Scope> =>
  Effect.map(
    Effect.acquireRelease(openedSideband(client, sessionId), ({ sideband }) =>
      Effect.sync(() => sideband.close()),
    ),
    ({ sideband, messages }) => ({
      events: liveEventsOf(Stream.orDie(Stream.fromAsyncIterable(messages, (cause) => cause))),
      send: (event) => Effect.sync(() => sideband.send(event)),
    }),
  );

export const LiveSidebands = Context.Reference<LiveSidebandsService>(
  "@repo/service/LiveSidebands",
  {
    defaultValue: () => ({
      attach: (sessionId, key) => attachSideband(liveClient(key), sessionId),
    }),
  },
);
