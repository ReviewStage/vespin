import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import type { SealedLiveQueryWire } from "@repo/features/live-wire";
import { Clock, Effect } from "effect";
import { TestClock } from "effect/testing";
import { sentMetrics } from "../testing/sent-metrics.js";
import { recordingSentry } from "../testing/sentry-transport.js";
import { LIVE_ANSWER_ATTRIBUTE } from "./answer-span.js";
import { agentTranscriptRead } from "./reads/agent-transcript.js";
import { inboxItemsRead } from "./reads/inbox-items.js";
import { messagesRead } from "./reads/messages.js";

const ROWS = [{ id: "é" }, { id: "b" }];
const MORE = [{ id: "c" }];
const BYTES = Buffer.byteLength(JSON.stringify(ROWS)) + Buffer.byteLength(JSON.stringify(MORE));

const SEAL = { capability: "sealed", queryFingerprint: "fixture", expiresAt: 0 };

const QUERIES = {
  first: { ...SEAL, rows: ROWS },
  second: { ...SEAL, rows: MORE },
  unmoved: SEAL,
} satisfies Readonly<Record<string, SealedLiveQueryWire>>;

const READS = [
  { read: "messages", bound: messagesRead },
  { read: "inbox-items", bound: inboxItemsRead },
  { read: "agent-transcript", bound: agentTranscriptRead },
];

for (const { read, bound } of READS) {
  for (const sampled of [false, true]) {
    it.effect(`${read} reports its answer's lag and size on a span sampled ${sampled}`, () =>
      Effect.gen(function* () {
        const sentry = recordingSentry(sampled ? 1 : 0);

        const attributes = yield* Effect.gen(function* () {
          const span = yield* Effect.currentSpan;
          assert.equal(span.sampled, sampled);
          const heardAt = yield* Clock.monotonicTimeNanos;
          yield* TestClock.adjust("25 millis");
          yield* bound.woken?.(heardAt) ?? Effect.void;
          yield* bound.answered?.(QUERIES) ?? Effect.void;

          return new Map(span.attributes);
        }).pipe(Effect.withSpan("live.fixture"), Effect.provide(sentry.layer));

        const sent = sentMetrics(sentry)
          .filter(({ name }) => name.startsWith("app.live.answer_"))
          .map(({ name, value, unit, attributes }) => [name, value, unit, attributes.read?.value]);

        assert.deepEqual(sent, [
          ["app.live.answer_ms", 25, "millisecond", read],
          ["app.live.answer_rows", 3, undefined, read],
          ["app.live.answer_bytes", BYTES, "byte", read],
        ]);
        assert.equal(attributes.get(LIVE_ANSWER_ATTRIBUTE.ROWS), sampled ? 3 : undefined);
        assert.equal(attributes.get(LIVE_ANSWER_ATTRIBUTE.BYTES), sampled ? BYTES : undefined);
      }),
    );
  }
}
