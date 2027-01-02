import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { parseKeyRing, sealProviderKey } from "@repo/database/models/provider-key-seal";
import { saveProviderKey } from "@repo/database/models/provider-key-store";
import { insertVoiceCall } from "@repo/database/models/voice-calls";
import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { conversations } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { openAgentOnOwnTask, openWorkspace } from "@repo/database/testing";
import { PROVIDER_KEY_KIND, PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
import { LIVE_VOICE } from "@repo/features/voices";
import type { WireValue } from "@repo/wire";
import { eq } from "drizzle-orm";
import {
  type Cause,
  Clock,
  Duration,
  Effect,
  Layer,
  Queue,
  Redacted,
  Result,
  Stream,
} from "effect";
import type { HostedEnvironmentValues } from "../environment.js";
import {
  LIVE_SIDEBAND_EVENT,
  type LiveEvent,
  LiveSidebands,
  SidebandRefused,
} from "../voice/live-sideband.js";
import { VOICE_CALL_LIMIT } from "../voice/voice-call-bounds.js";
import { homeWorkspaceIdOf } from "./agent-credentials.js";
import { noHostedEnvironment } from "./hosted-environment.js";

const LIVE_REPLAYED = 2;

export const VOICE_CALLER_KEY = "sk-proj-account-test-key-00000000000voice";

export const VESPIN_VOICE_KEY = "vespin-voice-test-key";

const RING = `1:${Buffer.alloc(32, 5).toString("base64")}`;

export const VOICE_CALLER_ENVIRONMENT: HostedEnvironmentValues = {
  ...noHostedEnvironment,
  providerKeyEncryptionKeys: Redacted.make(RING),
  voiceOpenAiApiKey: Redacted.make(VESPIN_VOICE_KEY),
};

export const openVoiceCaller = (options: { readonly key?: boolean; readonly name?: string } = {}) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const userId = `user-${randomUUID()}`;
    yield* db
      .insert(user)
      .values({ id: userId, name: options.name ?? "Test User", email: `${userId}@app.test` });

    if (options.key === false) return userId;
    const ring = parseKeyRing(Redacted.make(RING));
    assert.ok(Result.isSuccess(ring));

    const owner = {
      userId,
      provider: PROVIDER_KEY_PROVIDER.OPENAI,
      kind: PROVIDER_KEY_KIND.API_KEY,
    } as const;

    const workspaceId = yield* openWorkspace(userId);

    yield* saveProviderKey({
      userId,
      workspaceId,
      provider: owner.provider,
      kind: owner.kind,
      sealed: sealProviderKey(ring.success, owner, Redacted.make(VOICE_CALLER_KEY)),
      hint: "sk-…oice",
      fastAccess: null,
      now: new Date(0),
    });

    return userId;
  });

export function fakeLiveSession(
  closingSeconds: number | undefined,
  told?: Queue.Queue<{ readonly type: string }>,
) {
  const said: LiveEvent[] = [];
  const sent: string[] = [];
  const attachedWith: string[] = [];
  const refusals: number[] = [];
  const connections = new Set<Queue.Queue<LiveEvent, Cause.Done>>();

  const say = (
    type: string,
    extra: { readonly [key: string]: WireValue } = {},
    named = `event_${said.length + 1}`,
  ) =>
    Effect.sync(() => {
      const eventId = named;
      const event: LiveEvent = { type, eventId, body: { type, event_id: eventId, ...extra } };
      said.push(event);

      for (const connection of connections) Queue.offerUnsafe(connection, event);

      if (type === LIVE_SIDEBAND_EVENT.CLOSED) {
        for (const connection of connections) Queue.endUnsafe(connection);
      }

      return eventId;
    });

  const drop = Effect.sync(() => {
    for (const connection of connections) Queue.endUnsafe(connection);
  });

  const layer = Layer.succeed(LiveSidebands, {
    attach: (_sessionId: string, key: Redacted.Redacted) =>
      Effect.gen(function* () {
        attachedWith.push(Redacted.value(key));
        const status = refusals.shift();

        if (status !== undefined) return yield* new SidebandRefused({ status });
        const connection = yield* Queue.make<LiveEvent, Cause.Done>();

        for (const event of said.slice(-LIVE_REPLAYED)) Queue.offerUnsafe(connection, event);
        connections.add(connection);
        yield* Effect.addFinalizer(() => Effect.sync(() => connections.delete(connection)));

        return {
          events: Stream.fromQueue(connection),
          send: (event: { readonly type: string }) =>
            Effect.gen(function* () {
              sent.push(event.type);

              if (told !== undefined) Queue.offerUnsafe(told, event);

              if (event.type === LIVE_SIDEBAND_EVENT.CLOSE && closingSeconds !== undefined) {
                yield* say(LIVE_SIDEBAND_EVENT.CLOSED, { usage: { seconds: closingSeconds } });
              }
            }),
        };
      }),
  });

  return { say, drop, refusals, sent, attachedWith, layer };
}

export const openVoiceCall = Effect.gen(function* () {
  const db = yield* Database;
  const callerId = yield* openVoiceCaller();
  const workspaceId = yield* homeWorkspaceIdOf(callerId);
  const agentId = yield* openAgentOnOwnTask(callerId, workspaceId);

  const [agent] = yield* db
    .select({ conversationId: agentTable.conversationId })
    .from(agentTable)
    .where(eq(agentTable.id, agentId));

  assert.ok(agent);
  yield* db
    .update(conversations)
    .set({ runtime: CONVERSATION_RUNTIME.CLAUDE_CODE })
    .where(eq(conversations.id, agent.conversationId));

  const now = yield* Clock.currentTimeMillis;

  const call = yield* insertVoiceCall(yield* memberDb(callerId), {
    liveSessionId: "live_test",
    agentId,
    voice: LIVE_VOICE.MARIN,
    startedAt: new Date(now),
    leaseUntil: new Date(now + Duration.toMillis(VOICE_CALL_LIMIT.FUNCTION)),
  });

  return { call, callerId, workspaceId, agentId };
});
