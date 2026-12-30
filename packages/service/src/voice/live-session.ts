import type { LiveVoice } from "@repo/features/voices";
import { Data, Duration, Effect, Option, Redacted, Schema } from "effect";
import { FetchHttpClient } from "effect/http";
import OpenAI from "openai";
import type { InitialItem, LiveCreateParams } from "openai/resources/live/live";
import { HOSTED_OPENAI_DEFAULTS } from "../providers/openai.js";

const LIVE_SESSION = {
  MODEL: "gpt-live-1.2",
  TRANSPORT: "webrtc",
  DELEGATION: "client",
  ACKNOWLEDGMENT_DELAY_MS: 800,
  WAKE_POLICY: "speech",
  IDLE_TIMEOUT_S: 10,
} as const;

export const LIVE_INPUT_ROLE = {
  USER: "user",
  ASSISTANT: "assistant",
  DEVELOPER: "developer",
} as const;

export const LIVE_INPUT = {
  MAX_MESSAGES: 128,
  MAX_TOKENS: 8_192,
  FRAME_TOKENS: {
    [LIVE_INPUT_ROLE.USER]: 4,
    [LIVE_INPUT_ROLE.ASSISTANT]: 4,
    [LIVE_INPUT_ROLE.DEVELOPER]: 7,
  },
} as const;

export type LiveInputRole = (typeof LIVE_INPUT_ROLE)[keyof typeof LIVE_INPUT_ROLE];

export interface LiveInputMessage {
  readonly role: LiveInputRole;
  readonly text: string;
}

const CREATE_TIMEOUT = Duration.seconds(20);

const PANEL_DATA_CHANNEL = {
  CLIENT_EVENTS: [
    "session.input_audio.mute",
    "session.input_audio.unmute",
    "session.close",
    "session.instructions.append",
  ],
  SERVER_EVENTS: [
    "session.started",
    "session.closed",
    "session.resumed",
    "session.input_audio.muted",
    "session.input_audio.unmuted",
  ],
} as const;

const LiveSessionAnswerSchema = Schema.Struct({
  session: Schema.Struct({ id: Schema.String.check(Schema.isNonEmpty()) }),
  transport: Schema.Struct({
    type: Schema.Literal(LIVE_SESSION.TRANSPORT),
    sdp: Schema.String.check(Schema.isNonEmpty()),
  }),
});

const readLiveSessionAnswer = Schema.decodeUnknownOption(LiveSessionAnswerSchema);

export class LiveSessionFailed extends Data.TaggedError("LiveSessionFailed")<{
  readonly status?: number | undefined;
  readonly code?: string | null | undefined;
  readonly param?: string | null | undefined;
}> {}

function failedSession(cause: unknown): LiveSessionFailed {
  if (!(cause instanceof OpenAI.APIError)) return new LiveSessionFailed({});
  const { status, code, param } = cause;

  return new LiveSessionFailed({ status, code, param });
}

export interface LiveSessionInput {
  readonly key: Redacted.Redacted;
  readonly offer: string;
  readonly voice: LiveVoice;
  readonly instructions: string;
  readonly history: readonly LiveInputMessage[];
}

export function liveClient(key: Redacted.Redacted, fetch?: typeof globalThis.fetch): OpenAI {
  return new OpenAI({
    apiKey: Redacted.value(key),
    baseURL: HOSTED_OPENAI_DEFAULTS.BASE_URL,
    maxRetries: 0,
    logLevel: "off",
    fetch,
  });
}

function inputItem({ role, text }: LiveInputMessage): InitialItem {
  return role === LIVE_INPUT_ROLE.ASSISTANT
    ? { type: "message", role, content: [{ type: "output_text", text }] }
    : { type: "message", role, content: [{ type: "input_text", text }] };
}

function sessionParams(input: LiveSessionInput): LiveCreateParams {
  return {
    session: {
      model: LIVE_SESSION.MODEL,
      instructions: input.instructions,
      input: input.history.map(inputItem),
      delegation: {
        type: LIVE_SESSION.DELEGATION,
        acknowledgement_delay_ms: LIVE_SESSION.ACKNOWLEDGMENT_DELAY_MS,
      },
      store: false,
      audio: { output: { voice: input.voice } },
      wake_policy: { type: LIVE_SESSION.WAKE_POLICY },
      idle_timeout_s: LIVE_SESSION.IDLE_TIMEOUT_S,
      client: {
        data_channel: {
          allowed_client_events: [...PANEL_DATA_CHANNEL.CLIENT_EVENTS],
          allowed_server_events: PANEL_DATA_CHANNEL.SERVER_EVENTS.map((type) => ({ type })),
        },
      },
    },
    transport: { type: LIVE_SESSION.TRANSPORT, sdp: input.offer },
  };
}

export interface LiveSessionCreated {
  readonly sessionId: string;
  readonly sdp: string;
}

export const createLiveSession = /* @__PURE__ */ Effect.fnUntraced(function* (
  input: LiveSessionInput,
): Effect.fn.Return<LiveSessionCreated, LiveSessionFailed> {
  const client = liveClient(input.key, yield* FetchHttpClient.Fetch);

  const created = yield* Effect.tryPromise({
    try: (signal) => client.live.create(sessionParams(input), { signal }),
    catch: failedSession,
  }).pipe(
    Effect.timeoutOrElse({
      duration: CREATE_TIMEOUT,
      orElse: () => Effect.fail(new LiveSessionFailed({})),
    }),
  );

  const read = readLiveSessionAnswer(created);

  if (Option.isNone(read)) return yield* new LiveSessionFailed({});

  return { sessionId: read.value.session.id, sdp: read.value.transport.sdp };
});
