import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { agentTable } from "@repo/database/schemas/agent";
import { conversations, messages } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import {
  getTestDB,
  joinWorkspace,
  openAgentOnOwnTask,
  openWorkspace,
} from "@repo/database/testing";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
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
import { Cause, type Context, Effect, Layer, Logger, Option } from "effect";
import { HostedEnvironment } from "../environment.js";
import { HOSTED_API_ERROR, HOSTED_HTTP_STATUS } from "../http/http.js";
import type { WebServices } from "../runtime.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
import {
  openVoiceCaller,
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

const openAgent = (ownerId: string, workspaceId: string, onMac = false, said = CALL_HELD) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const agentId = yield* openAgentOnOwnTask(ownerId, workspaceId);

    const [row] = yield* db
      .select({ conversationId: agentTable.conversationId })
      .from(agentTable)
      .where(eq(agentTable.id, agentId));

    assert.ok(row);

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

    if (onMac) {
      yield* db
        .update(agentTable)
        .set({ machine: AGENT_MACHINE.DEVICE })
        .where(eq(agentTable.id, agentId));
    }

    return agentId;
  });

const openRouter = (live: LiveAnswer = { created: true }, queue = { takes: true }) => {
  const model = recordingHttpClient(() => liveResponse(live));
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
            Layer.succeed(HostedEnvironment, VOICE_CALLER_ENVIRONMENT),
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

  return { open, calls: model.requests, published, logged };
};

const refusal = (status: number, error: string) => ({ status, body: { error } });

it.layer(getTestDB())("the voice routes", (it) => {
  it.effect(
    "a caller with no OpenAI key of their own is refused as missing one, one outside the agent's workspace as not found, and a teammate on an agent that runs on its starter's Mac as not permitted, and OpenAI is never called",
    () =>
      Effect.gen(function* () {
        const ownerId = yield* openVoiceCaller();
        const workspaceId = yield* openWorkspace(ownerId);
        const agentId = yield* openAgent(ownerId, workspaceId);
        const keyless = yield* openVoiceCaller({ key: false });
        yield* joinWorkspace(workspaceId, keyless);
        const stranger = yield* openVoiceCaller();
        const teammate = yield* openVoiceCaller();
        yield* joinWorkspace(workspaceId, teammate);
        const onMac = yield* openAgent(ownerId, workspaceId, true);
        const router = openRouter();

        assert.deepEqual(
          yield* router.open(keyless, agentId),
          refusal(HOSTED_HTTP_STATUS.CONFLICT, HOSTED_API_ERROR.OPENAI_KEY_MISSING),
        );
        assert.deepEqual(
          yield* router.open(stranger, agentId),
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
        assert.deepEqual(
          yield* router.open(teammate, onMac),
          refusal(HOSTED_HTTP_STATUS.FORBIDDEN, HOSTED_API_ERROR.NOT_PERMITTED),
        );
        assert.equal(router.calls.length, 0);
      }),
  );

  it.effect(
    "a session OpenAI refused is answered unavailable, and neither the key nor the offer is logged",
    () =>
      Effect.gen(function* () {
        const ownerId = yield* openVoiceCaller();
        const workspaceId = yield* openWorkspace(ownerId);
        const agentId = yield* openAgent(ownerId, workspaceId);
        const router = openRouter({ status: HTTP_STATUS.UNAUTHORIZED });

        const answered = yield* router.open(ownerId, agentId);

        assert.deepEqual(
          answered,
          refusal(HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE, HOSTED_API_ERROR.UNAVAILABLE),
        );
        assert.ok(router.logged.length > 0, "the failure is logged");

        for (const secret of [VOICE_CALLER_KEY, OFFER]) {
          assert.ok(router.logged.every((line) => !line.includes(secret)));
        }
      }),
  );
});
