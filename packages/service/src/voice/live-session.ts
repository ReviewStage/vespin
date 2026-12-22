import type { LiveVoice } from "@repo/features/voices";
import { readEither } from "@repo/wire/effect";
import { Data, Duration, Effect, Option, Redacted, Result, Schema } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import type * as HttpClientError from "effect/http/HttpClientError";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import type * as HttpClientResponse from "effect/http/HttpClientResponse";
import { EXCESS_KEYS, type UnparsedWireValue, unparsedWire } from "../core.js";
import { HOSTED_OPENAI_DEFAULTS } from "../providers/openai.js";

const LIVE_MODEL = {
  GPT_LIVE_1_2: "gpt-live-1.2",
} as const;

type LiveModel = (typeof LIVE_MODEL)[keyof typeof LIVE_MODEL];

const TAKES_VIDEO = {
  [LIVE_MODEL.GPT_LIVE_1_2]: true,
} as const satisfies Record<LiveModel, boolean>;

export const LIVE_SESSION = {
  MODEL: LIVE_MODEL.GPT_LIVE_1_2,
  PATH: "/live/sessions",
  TRANSPORT: "webrtc",
  DELEGATION: "client",
  WAKE_POLICY: "speech",
  IDLE_TIMEOUT_S: 10,
} as const;

export const LIVE_INPUT = {
  MAX_MESSAGES: 128,
  MAX_TOKENS: 8_192,
  MESSAGE_FRAME_TOKENS: 4,
} as const;

export const LIVE_INPUT_ROLE = {
  USER: "user",
  ASSISTANT: "assistant",
  DEVELOPER: "developer",
} as const;

export type LiveInputRole = (typeof LIVE_INPUT_ROLE)[keyof typeof LIVE_INPUT_ROLE];

const LIVE_INPUT_CONTENT = {
  [LIVE_INPUT_ROLE.USER]: "input_text",
  [LIVE_INPUT_ROLE.ASSISTANT]: "output_text",
  [LIVE_INPUT_ROLE.DEVELOPER]: "input_text",
} as const;

export interface LiveInputMessage {
  readonly role: LiveInputRole;
  readonly text: string;
}

const CREATE_TIMEOUT = Duration.seconds(20);

const SUCCESS_STATUS = { LEAST: 200, MOST: 299 } as const;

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

export class LiveSessionFailed extends Data.TaggedError("LiveSessionFailed")<{
  readonly status: number | undefined;
}> {}

export interface LiveSessionInput {
  readonly key: Redacted.Redacted;
  readonly offer: string;
  readonly voice: LiveVoice;
  readonly instructions: string;
  readonly history: readonly LiveInputMessage[];
}

function sessionBody(input: LiveSessionInput) {
  return {
    session: {
      model: LIVE_SESSION.MODEL,
      instructions: input.instructions,
      input: input.history.map((message) => ({
        type: "message",
        role: message.role,
        content: [{ type: LIVE_INPUT_CONTENT[message.role], text: message.text }],
      })),
      delegation: { type: LIVE_SESSION.DELEGATION },
      store: false,
      audio: { output: { voice: input.voice } },
      wake_policy: { type: LIVE_SESSION.WAKE_POLICY },
      idle_timeout_s: LIVE_SESSION.IDLE_TIMEOUT_S,
      client: {
        data_channel: {
          allowed_client_events: PANEL_DATA_CHANNEL.CLIENT_EVENTS,
          allowed_server_events: PANEL_DATA_CHANNEL.SERVER_EVENTS.map((type) => ({ type })),
        },
      },
    },
    transport: { type: LIVE_SESSION.TRANSPORT, sdp: input.offer },
  };
}

function sessionRequest(input: LiveSessionInput): HttpClientRequest.HttpClientRequest {
  return HttpClientRequest.post(`${HOSTED_OPENAI_DEFAULTS.BASE_URL}${LIVE_SESSION.PATH}`).pipe(
    HttpClientRequest.bearerToken(Redacted.value(input.key)),
    HttpClientRequest.bodyJsonUnsafe(sessionBody(input)),
  );
}

interface SessionReply {
  readonly status: number;
  readonly body: UnparsedWireValue;
}

function replyOf(
  response: HttpClientResponse.HttpClientResponse,
): Effect.Effect<SessionReply, HttpClientError.HttpClientError> {
  if (response.status < SUCCESS_STATUS.LEAST || response.status > SUCCESS_STATUS.MOST) {
    return Effect.succeed({ status: response.status, body: unparsedWire(undefined) });
  }

  return Effect.map(response.json, (body) => ({
    status: response.status,
    body: unparsedWire(body),
  }));
}

export interface LiveSessionCreated {
  readonly sessionId: string;
  readonly sdp: string;
  readonly video: boolean;
}

export const createLiveSession = /* @__PURE__ */ Effect.fnUntraced(function* (
  input: LiveSessionInput,
): Effect.fn.Return<LiveSessionCreated, LiveSessionFailed, HttpClient.HttpClient> {
  const client = yield* HttpClient.HttpClient;

  const answered = yield* client.execute(sessionRequest(input)).pipe(
    Effect.flatMap((response) => replyOf(response)),
    Effect.scoped,
    Effect.timeout(CREATE_TIMEOUT),
    Effect.option,
  );

  if (Option.isNone(answered)) return yield* new LiveSessionFailed({ status: undefined });
  const { status, body } = answered.value;
  const read = readEither(LiveSessionAnswerSchema, { excess: EXCESS_KEYS.DROP })(body);

  if (Result.isFailure(read)) return yield* new LiveSessionFailed({ status });

  return {
    sessionId: read.success.session.id,
    sdp: read.success.transport.sdp,
    video: TAKES_VIDEO[LIVE_SESSION.MODEL],
  };
});
