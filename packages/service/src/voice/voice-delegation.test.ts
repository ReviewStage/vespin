import { it } from "@effect/vitest";
import type { WireValue } from "@repo/wire";
import { Effect, Stream } from "effect";
import { expect } from "vitest";
import {
  AGENT_TURN,
  VOICE_INPUT,
  VOICE_OUTPUT,
  type VoiceInput,
  voiceDelegations,
} from "./voice-delegation.js";
import { tokensOf } from "./voice-tokens.js";

const live = (body: WireValue): VoiceInput => ({ from: VOICE_INPUT.LIVE, body });

const spoken = (speaker: "input" | "output", delta: string, start_ms: number) =>
  live({
    type: `session.${speaker}_transcript.delta`,
    event_id: `event_${start_ms}`,
    delta,
    start_ms,
    end_ms: start_ms + 500,
  });

const delegated = (id: string) => live({ type: "session.delegation.created", delegation: { id } });

const outputsOf = (inputs: readonly VoiceInput[], agentWorking = false) =>
  voiceDelegations(Stream.fromIterable(inputs), {
    agentWorking,
    answering: null,
    lineId: (eventId) => `line_${eventId}`,
    lines: [],
    delegations: new Set(),
  }).pipe(
    Stream.filter((output) => output.kind !== VOICE_OUTPUT.RECORD),
    Stream.runCollect,
    Effect.map((outputs) => Array.from(outputs)),
  );

const thinking = (delegation_id: string, content: string) => ({
  kind: VOICE_OUTPUT.TELL,
  event: { type: "session.thinking.append", delegation_id, content },
});

it.effect("a delegation is acknowledged silently before its words go to the agent", () =>
  Effect.gen(function* () {
    expect(yield* outputsOf([spoken("input", "Run the tests.", 0), delegated("item_1")])).toEqual([
      thinking("item_1", ""),
      {
        kind: VOICE_OUTPUT.SEND,
        text: "Run the tests.",
        delegationId: "item_1",
        lines: ["line_event_0"],
      },
    ]);
  }),
);

it.effect("a refused handoff is told to the caller, and the next request goes to the agent", () =>
  Effect.gen(function* () {
    const outputs = yield* outputsOf([
      spoken("input", "Run the tests.", 0),
      delegated("item_1"),
      { from: VOICE_INPUT.AGENT, event: { kind: AGENT_TURN.REFUSED, delegationId: "item_1" } },
      spoken("input", "Run the tests again.", 2_000),
      delegated("item_2"),
    ]);

    expect(outputs.slice(2)).toEqual([
      {
        kind: VOICE_OUTPUT.TELL,
        event: {
          type: "session.commentary.append",
          delegation_id: "item_1",
          content: expect.stringContaining("could not be handed to the agent"),
        },
      },
      thinking("item_2", ""),
      expect.objectContaining({ kind: VOICE_OUTPUT.SEND, text: "Run the tests again." }),
    ]);
  }),
);

it.effect("a delegation made while the agent works is acknowledged before it is queued", () =>
  Effect.gen(function* () {
    expect(yield* outputsOf([spoken("input", "Then push.", 0), delegated("item_1")], true)).toEqual(
      [
        thinking("item_1", expect.stringContaining("still working")),
        expect.objectContaining({ kind: VOICE_OUTPUT.QUEUE, text: "Then push." }),
      ],
    );
  }),
);

it.effect("a delegation with nothing said by the caller is acknowledged and starts no turn", () =>
  Effect.gen(function* () {
    expect(yield* outputsOf([spoken("output", "Still checking.", 0), delegated("item_1")])).toEqual(
      [thinking("item_1", expect.stringContaining("not passed to the agent"))],
    );
  }),
);

it.effect("a reply goes whole up to 500 tokens, and a longer one is cut to 500", () =>
  Effect.gen(function* () {
    const whole = "The tests pass now. ".repeat(90).trim();
    const long = "数据库迁移已经完成。".repeat(200);

    const outputs = yield* outputsOf(
      [whole, long].map((text) => ({
        from: VOICE_INPUT.AGENT,
        event: { kind: AGENT_TURN.REPLY, text },
      })),
    );

    const told = outputs.flatMap((output) =>
      output.kind === VOICE_OUTPUT.TELL ? [output.event.content] : [],
    );

    expect(whole.length).toBeGreaterThan(1_500);
    expect(told[0]).toBe(whole);
    expect(told).toHaveLength(2);
    expect(told[1]).toMatch(/^数据库迁移.*…$/u);
    expect(tokensOf(told[1] ?? "")).toBeGreaterThan(490);
    expect(tokensOf(told[1] ?? "")).toBeLessThanOrEqual(500);
  }),
);

it.effect("what the voice model saw goes labeled with the caller's next words", () =>
  Effect.gen(function* () {
    expect(
      yield* outputsOf([
        spoken("output", "Safari shows a red banner.", 0),
        delegated("item_1"),
        spoken("input", "Fix that.", 2_000),
        delegated("item_2"),
      ]),
    ).toContainEqual(
      expect.objectContaining({
        kind: VOICE_OUTPUT.SEND,
        text: "The developer said: Fix that.\n\nThe call's voice assistant said: Safari shows a red banner.",
        delegationId: "item_2",
      }),
    );
  }),
);
