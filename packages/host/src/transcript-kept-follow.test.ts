import assert from "node:assert/strict";
import { expect, it } from "@effect/vitest";
import type { AgentTranscriptMessage } from "@repo/features/agent-wire";
import { MESSAGE_ROLE } from "@repo/wire";
import { Effect, Fiber, SubscriptionRef } from "effect";
import type { AppTranscript } from "./app-state.js";
import { LIVE_STATE } from "./live-follow.js";
import { memoryKept } from "./testing/memory-kept.js";
import { keptTranscripts, TranscriptKey, type TranscriptState } from "./transcript-follow.js";
import { followKeptTranscript } from "./transcript-kept-follow.js";

function message(seq: number): AgentTranscriptMessage {
  return { id: `message-${seq}`, seq, role: MESSAGE_ROLE.ASSISTANT, parts: [] };
}

function messages(from: number, to: number): readonly AgentTranscriptMessage[] {
  return Array.from({ length: to - from + 1 }, (_, at) => message(from + at));
}

it.effect(
  "a gap the transcript already held below the kept turns stays laid, so the turns under it are still read",
  () =>
    Effect.gen(function* () {
      const gap = { before: "70", below: "message-70" };

      let laid: AppTranscript | undefined = {
        messages: [...messages(1, 40), ...messages(70, 120)],
        before: "1",
        gaps: [gap],
        pages: 1,
      };

      const held = {
        rows: () => laid,
        answered: (rows: AppTranscript) =>
          Effect.sync(() => {
            laid = rows;
          }),
        redrawn: (rows: AppTranscript) =>
          Effect.sync(() => {
            laid = rows;
          }),
      };

      const state = yield* SubscriptionRef.make<TranscriptState>({ kind: LIVE_STATE.WAITING });
      const kept = Effect.succeed({ landed: true, messages: messages(71, 120), head: undefined });

      const following = yield* Effect.forkChild(
        followKeptTranscript(Effect.succeed(state), kept, held),
      );

      yield* Effect.yieldNow;

      assert.deepEqual(laid?.gaps, [gap]);
      assert.equal(laid?.messages.at(-1)?.seq, 120);

      yield* Fiber.interrupt(following);
    }),
);

it.effect(
  "keptTranscripts forgets a previously kept transcript when the newest run exceeds the character budget",
  () =>
    Effect.gen(function* () {
      const store = memoryKept();
      const kept = keptTranscripts(store);
      const key = new TranscriptKey({ agentId: "agent-1", callId: undefined });

      const small: AppTranscript = {
        messages: [message(1)],
        before: "1",
        starts: [{ from: "message-1", before: "1" }],
        pages: 1,
      };

      yield* kept.keep(key, small);
      expect((yield* kept.loaded(key))?.messages.map((row) => row.id)).toEqual(["message-1"]);

      const hugeText = "x".repeat(600 * 1024);

      const oversized: AppTranscript = {
        messages: [
          {
            id: "message-2",
            seq: 2,
            role: MESSAGE_ROLE.ASSISTANT,
            parts: [{ type: "text", text: hugeText }],
          },
        ],
        before: "2",
        starts: [{ from: "message-2", before: "2" }],
        pages: 1,
      };

      yield* kept.keep(key, oversized);
      expect(yield* kept.loaded(key)).toBeUndefined();
    }),
);
