import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { recordAgentPayer } from "@repo/database/models/agent-store";
import { agentTable } from "@repo/database/schemas/agent";
import { conversations, messages } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import {
  getTestDB,
  joinWorkspace,
  openAgentOnOwnTask,
  openWorkspace,
} from "@repo/database/testing";
import { AGENT_PAYER } from "@repo/features/agent-wire";
import { LIVE_VOICE } from "@repo/features/voices";
import {
  type AssistantMessageMetadata,
  MESSAGE_AUTHOR,
  MESSAGE_CHANNEL,
  MESSAGE_ROLE,
  type UserMessageMetadata,
  type WireBoundaryInput,
} from "@repo/wire";
import { HTTP_STATUS, jsonResponse, recordingHttpClient } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import { Cause, type Context, Effect, Layer, Logger, Option, Schema } from "effect";
import { expect } from "vitest";
import { HostedEnvironment } from "../environment.js";
import { HOSTED_API_ERROR, HOSTED_HTTP_STATUS } from "../http/http.js";
import type { WebServices } from "../runtime.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
import {
  openVoiceCaller,
  VESPIN_VOICE_KEY,
  VOICE_CALLER_ENVIRONMENT,
  VOICE_CALLER_KEY,
} from "../testing/voice-callers.js";
import {
  type VoiceCallLeaseMessage,
  VoiceCallLeaseNotPublished,
  VoiceCallLeases,
} from "./voice-call-lease.js";
import { voiceProcedures } from "./voice-procedures.js";

const ORIGIN = "https://app.test";
const LIVE_SESSION_ID = "live_test";

const OFFER = "v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\ns=offer\r\n";
const ANSWER = "v=0\r\no=- 3 4 IN IP4 127.0.0.1\r\ns=answer\r\n";

const CREATED = 201;

type LiveAnswer = { readonly created: true } | { readonly status: number };

function liveResponse(answer: LiveAnswer): Response {
  if ("status" in answer) {
    return jsonResponse({ error: { message: VOICE_CALLER_KEY } }, answer.status);
  }

  return jsonResponse(
    { session: { id: LIVE_SESSION_ID }, transport: { type: "webrtc", sdp: ANSWER } },
    CREATED,
  );
}

type Said = readonly (
  | readonly [typeof MESSAGE_ROLE.USER, string, UserMessageMetadata]
  | readonly [typeof MESSAGE_ROLE.ASSISTANT, string, AssistantMessageMetadata]
)[];

const CALL_HELD: Said = [
  [
    MESSAGE_ROLE.USER,
    "Use the staging database.",
    { author: MESSAGE_AUTHOR.DEVELOPER, channel: MESSAGE_CHANNEL.VOICE },
  ],
  [
    MESSAGE_ROLE.ASSISTANT,
    "Passing that on now.",
    { author: MESSAGE_AUTHOR.VOICE_MODEL, channel: MESSAGE_CHANNEL.VOICE },
  ],
  [MESSAGE_ROLE.ASSISTANT, "Switched the tests to staging.", { author: MESSAGE_AUTHOR.MODEL }],
];

const UNANSWERED: Said = [
  [MESSAGE_ROLE.ASSISTANT, "Switched the tests to staging.", { author: MESSAGE_AUTHOR.MODEL }],
  [
    MESSAGE_ROLE.USER,
    "Where does the migration stand?",
    { author: MESSAGE_AUTHOR.DEVELOPER, channel: MESSAGE_CHANNEL.VOICE },
  ],
  [
    MESSAGE_ROLE.ASSISTANT,
    "I'm checking where that stands.",
    { author: MESSAGE_AUTHOR.VOICE_MODEL, channel: MESSAGE_CHANNEL.VOICE },
  ],
];

const inputMessage = (role: string, type: string, text: string) => ({
  type: "message",
  role,
  content: [{ type, text }],
});

const openAgent = (ownerId: string, workspaceId: string, said = CALL_HELD) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const agentId = yield* openAgentOnOwnTask(ownerId, workspaceId);

    const [row] = yield* db
      .select({ conversationId: agentTable.conversationId })
      .from(agentTable)
      .where(eq(agentTable.id, agentId));

    if (row === undefined) return yield* Effect.die("the agent has no row");

    yield* db.insert(messages).values(
      said.map(([role, text, metadata], seq) => ({
        userId: ownerId,
        conversationId: row.conversationId,
        seq,
        clientId: randomUUID(),
        role,
        parts: [{ type: "text" as const, text }],
        metadata,
        placedAt: new Date(seq),
        finishedAt: new Date(seq),
      })),
    );

    yield* db
      .update(conversations)
      .set({ runtime: CONVERSATION_RUNTIME.CLAUDE_CODE })
      .where(eq(conversations.id, row.conversationId));

    return agentId;
  });

const LiveRequestSchema = Schema.Struct({
  session: Schema.Struct({
    model: Schema.String,
    delegation: Schema.Unknown,
    client: Schema.Unknown,
    input: Schema.Unknown,
  }),
});

const decodeLiveRequest = Schema.decodeUnknownSync(LiveRequestSchema);

const openRouter = (
  live: LiveAnswer = { created: true },
  queue = { takes: true },
  environment = VOICE_CALLER_ENVIRONMENT,
) => {
  const sessionModels: string[] = [];
  const sessions: (typeof LiveRequestSchema.Type)["session"][] = [];

  const model = recordingHttpClient(async (request) => {
    const sent = decodeLiveRequest(JSON.parse(await new Response(request.init.body).text()));
    sessionModels.push(sent.session.model);
    sessions.push(sent.session);

    return liveResponse(live);
  });

  const logged: string[] = [];
  const published: VoiceCallLeaseMessage[] = [];

  const procedures = voiceProcedures({
    resolveUserId: (incoming) =>
      Effect.succeed(
        Option.fromNullishOr(incoming.headers.get("authorization")?.replace("Bearer ", "")),
      ),
  });

  const ask = (userId: string, path: string, body: WireBoundaryInput) =>
    Effect.gen(function* () {
      const recorder = Logger.make(({ message, cause }) => {
        logged.push(`${JSON.stringify(message)} ${Cause.pretty(cause)}`);
      });

      const services = yield* Effect.context<never>().pipe(
        Effect.provide(
          Layer.mergeAll(
            Layer.succeed(HostedEnvironment, environment),
            Layer.succeed(VoiceCallLeases, {
              publish: (lease) =>
                queue.takes
                  ? Effect.sync(() => {
                      published.push(lease);
                    })
                  : Effect.fail(new VoiceCallLeaseNotPublished({ reason: "refused" })),
            }),
            model.layer,
            Logger.layer([recorder]),
          ),
        ),
      );
      // SAFETY: the voice procedures yield the database, the clock, the environment, the queue, and OpenAI's HTTP client alone, which the context above holds.

      const webServices = services as Context.Context<WebServices>;

      const response = yield* Effect.promise(() =>
        hostedFetchAsClient({ voice: procedures })(
          new Request(new URL(path, ORIGIN), {
            method: "POST",
            headers: { "content-type": "application/json", authorization: `Bearer ${userId}` },
            body: JSON.stringify(body),
          }),
          webServices,
        ),
      );

      const text = yield* Effect.promise(() => response.text());
      // SAFETY: the route answers JSON; the test compares it as the wire value it is.

      return { status: response.status, body: JSON.parse(text) as WireBoundaryInput };
    });

  const open = (userId: string, agentId: string) =>
    ask(userId, "/api/voice/session", { agentId, voice: LIVE_VOICE.CEDAR, sdp: OFFER });

  return { open, calls: model.requests, sessionModels, sessions, published, logged };
};

const refusal = (status: number, error: string) => ({ status, body: { error } });

it.layer(getTestDB())("the voice routes", (it) => {
  it.effect(
    "a call opens on Vespin's own OpenAI key, never the key a member saved, a member with no key can call too, and one outside the agent's workspace is refused as not found",
    () =>
      Effect.gen(function* () {
        const ownerId = yield* openVoiceCaller();
        const workspaceId = yield* openWorkspace(ownerId);
        const agentId = yield* openAgent(ownerId, workspaceId);
        const keyless = yield* openVoiceCaller({ key: false });
        yield* joinWorkspace(workspaceId, keyless);
        const stranger = yield* openVoiceCaller();
        const router = openRouter();

        const opened = {
          status: HOSTED_HTTP_STATUS.OK,
          body: { callId: expect.any(String), sdp: ANSWER, video: true },
        };

        expect(yield* router.open(ownerId, agentId)).toEqual(opened);
        expect(yield* router.open(keyless, agentId)).toEqual(opened);
        expect(yield* router.open(stranger, agentId)).toEqual(
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
        expect(router.calls.map((call) => call.authorization)).toEqual([
          `Bearer ${VESPIN_VOICE_KEY}`,
          `Bearer ${VESPIN_VOICE_KEY}`,
        ]);
        expect(router.published.map((lease) => lease.callerId)).toEqual([ownerId, keyless]);
      }),
  );

  it.effect(
    "with no Vespin voice key set, a call is refused as unavailable and OpenAI is never called, even for a member who saved a key",
    () =>
      Effect.gen(function* () {
        const ownerId = yield* openVoiceCaller();
        const workspaceId = yield* openWorkspace(ownerId);
        const agentId = yield* openAgent(ownerId, workspaceId);

        const router = openRouter(
          { created: true },
          { takes: true },
          {
            ...VOICE_CALLER_ENVIRONMENT,
            voiceOpenAiApiKey: undefined,
          },
        );

        expect(yield* router.open(ownerId, agentId)).toEqual(
          refusal(HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE, HOSTED_API_ERROR.UNAVAILABLE),
        );
        expect(router.calls).toHaveLength(0);
        expect(router.published).toHaveLength(0);
      }),
  );

  it.effect(
    "a call to an agent whose starter connected nothing to run it is refused with the agent's missing credential, and OpenAI is never called",
    () =>
      Effect.gen(function* () {
        const ownerId = yield* openVoiceCaller();
        const workspaceId = yield* openWorkspace(ownerId);
        const agentId = yield* openAgent(ownerId, workspaceId);
        yield* recordAgentPayer(ownerId, agentId, AGENT_PAYER.API_KEY, null);
        const router = openRouter();

        expect(yield* router.open(ownerId, agentId)).toEqual({
          status: HOSTED_HTTP_STATUS.CONFLICT,
          body: { error: HOSTED_API_ERROR.AGENT_CREDENTIAL_MISSING, provider: "anthropic" },
        });
        expect(router.calls).toHaveLength(0);
        expect(router.published).toHaveLength(0);
      }),
  );

  it.effect(
    "a session asks OpenAI for gpt-live-1.2, one OpenAI refused is answered unavailable, and neither the key nor the offer is logged",
    () =>
      Effect.gen(function* () {
        const ownerId = yield* openVoiceCaller();
        const workspaceId = yield* openWorkspace(ownerId);
        const agentId = yield* openAgent(ownerId, workspaceId);
        const router = openRouter({ status: HTTP_STATUS.UNAUTHORIZED });

        const answered = yield* router.open(ownerId, agentId);

        expect(router.calls.map((call) => call.pathname)).toEqual(["/v1/live/sessions"]);
        expect(router.sessionModels).toEqual(["gpt-live-1.2"]);
        expect(answered).toEqual(
          refusal(HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE, HOSTED_API_ERROR.UNAVAILABLE),
        );
        expect(router.logged).not.toHaveLength(0);

        for (const secret of [VESPIN_VOICE_KEY, VOICE_CALLER_KEY, OFFER]) {
          expect(router.logged.filter((line) => line.includes(secret))).toEqual([]);
        }
      }),
  );

  it.effect(
    "a session keeps delegation with Vespin, lets the panel append instructions and hear the session resume, and answers that it takes video",
    () =>
      Effect.gen(function* () {
        const ownerId = yield* openVoiceCaller();
        const workspaceId = yield* openWorkspace(ownerId);
        const agentId = yield* openAgent(ownerId, workspaceId);
        const router = openRouter();

        const answered = yield* router.open(ownerId, agentId);

        expect(answered).toEqual({
          status: HTTP_STATUS.OK,
          body: { callId: expect.any(String), sdp: ANSWER, video: true },
        });
        expect(router.sessions).toEqual([
          expect.objectContaining({
            model: "gpt-live-1.2",
            delegation: { type: "client" },
            client: {
              data_channel: {
                allowed_client_events: [
                  "session.input_audio.mute",
                  "session.input_audio.unmute",
                  "session.close",
                  "session.instructions.append",
                ],
                allowed_server_events: [
                  { type: "session.started" },
                  { type: "session.closed" },
                  { type: "session.resumed" },
                  { type: "session.input_audio.muted" },
                  { type: "session.input_audio.unmuted" },
                ],
              },
            },
          }),
        ]);
      }),
  );

  it.effect(
    "a call whose history ends on a member's unanswered line closes it with a developer note that nothing there waits for an answer, and one ending on the agent's reply adds nothing",
    () =>
      Effect.gen(function* () {
        const ownerId = yield* openVoiceCaller();
        const workspaceId = yield* openWorkspace(ownerId);
        const unanswered = yield* openAgent(ownerId, workspaceId, UNANSWERED);
        const answered = yield* openAgent(ownerId, workspaceId);
        const router = openRouter();

        yield* router.open(ownerId, unanswered);
        yield* router.open(ownerId, answered);

        expect(router.sessions.map((session) => session.input)).toEqual([
          [
            inputMessage("assistant", "output_text", "Switched the tests to staging."),
            inputMessage("user", "input_text", "Where does the migration stand?"),
            inputMessage(
              "developer",
              "input_text",
              "The messages above are from before this call. Nothing in them is waiting for an answer from you. The call opens with the developer speaking: wait for them, then answer what they say.",
            ),
          ],
          [
            inputMessage("user", "input_text", "Use the staging database."),
            inputMessage("assistant", "output_text", "Switched the tests to staging."),
          ],
        ]);
      }),
  );
});
