import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Database } from "@repo/database/core/query";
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
import { type Cause, Deferred, Effect, Layer, Queue, Redacted, Result, Stream } from "effect";
import type { HostedEnvironmentValues } from "../environment.js";
import type { VoiceFrame } from "../http/socket.js";
import { LIVE_SIDEBAND_EVENT, LiveSidebands, liveEventsOf } from "../voice/live-sideband.js";

export const LIVE_REPLAYED = 2;

export const VOICE_CALLER_KEY = "sk-proj-account-test-key-00000000000voice";

export const VESPIN_VOICE_KEY = "vespin-voice-test-key";

const RING = `1:${Buffer.alloc(32, 5).toString("base64")}`;

export const VOICE_CALLER_ENVIRONMENT: HostedEnvironmentValues = {
  posthogPersonalApiKey: undefined,
  posthogProjectId: undefined,
  posthogApiHost: undefined,
  posthogProjectApiKey: undefined,
  posthogIngestHost: undefined,
  cronSecret: undefined,
  githubWebhookSecret: undefined,
  providerKeyEncryptionKeys: Redacted.make(RING),
  titleAnthropicApiKey: undefined,
  voiceOpenAiApiKey: Redacted.make(VESPIN_VOICE_KEY),
  suggestionsOpenAiApiKey: undefined,
  previewApiKeys: {},
  onPreview: false,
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

    yield* saveProviderKey(
      userId,
      owner.provider,
      owner.kind,
      sealProviderKey(ring.success, owner, Redacted.make(VOICE_CALLER_KEY)),
      "sk-…oice",
      null,
      new Date(0),
    );

    return userId;
  });

export function fakeLiveSession(
  closingSeconds: number | undefined,
  told?: Queue.Queue<{ readonly type: string }>,
) {
  const said: VoiceFrame[] = [];
  const sent: string[] = [];
  const attachedWith: string[] = [];
  const askedToClose = Deferred.makeUnsafe<void>();
  const connections = new Set<Queue.Queue<VoiceFrame, Cause.Done>>();

  const sayFrame = (text: string, closing = false) =>
    Effect.sync(() => {
      const frame = { text };
      said.push(frame);

      for (const connection of connections) Queue.offerUnsafe(connection, frame);

      if (closing) {
        for (const connection of connections) Queue.endUnsafe(connection);
      }
    });

  const say = (
    type: string,
    extra: { readonly [key: string]: WireValue } = {},
    named = `event_${said.length + 1}`,
  ) =>
    Effect.as(
      sayFrame(
        JSON.stringify({ type, event_id: named, ...extra }),
        type === LIVE_SIDEBAND_EVENT.CLOSED,
      ),
      named,
    );

  const layer = Layer.succeed(LiveSidebands, {
    attach: (_sessionId: string, key: Redacted.Redacted) =>
      Effect.gen(function* () {
        attachedWith.push(Redacted.value(key));
        const connection = yield* Queue.make<VoiceFrame, Cause.Done>();

        for (const event of said.slice(-LIVE_REPLAYED)) Queue.offerUnsafe(connection, event);
        connections.add(connection);
        yield* Effect.addFinalizer(() => Effect.sync(() => connections.delete(connection)));

        return {
          events: liveEventsOf(Stream.fromQueue(connection)),
          send: (event: { readonly type: string }) =>
            Effect.gen(function* () {
              sent.push(event.type);

              if (told !== undefined) Queue.offerUnsafe(told, event);

              if (event.type === LIVE_SIDEBAND_EVENT.CLOSE)
                Deferred.doneUnsafe(askedToClose, Effect.void);

              if (event.type === LIVE_SIDEBAND_EVENT.CLOSE && closingSeconds !== undefined) {
                yield* say(LIVE_SIDEBAND_EVENT.CLOSED, { usage: { seconds: closingSeconds } });
              }
            }),
        };
      }),
  });

  return { say, sayFrame, sent, attachedWith, askedToClose, layer };
}

export const openVoiceCall = Effect.gen(function* () {
  const db = yield* Database;
  const callerId = yield* openVoiceCaller();
  const workspaceId = yield* openWorkspace(callerId);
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

  const call = yield* insertVoiceCall({
    liveSessionId: "live_test",
    callerId,
    agentId,
    voice: LIVE_VOICE.MARIN,
    startedAt: new Date(0),
    leaseUntil: new Date(0),
  });

  return { call, callerId, workspaceId, agentId };
});
