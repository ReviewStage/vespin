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

const outputsOf = (inputs: readonly VoiceInput[]) =>
  voiceDelegations(Stream.fromIterable(inputs), {
    lineId: (eventId) => `line_${eventId}`,
  }).pipe(
    Stream.filter((output) => output.kind !== VOICE_OUTPUT.RECORD),
    Stream.runCollect,
    Effect.map((outputs) => Array.from(outputs)),
  );

const replied = (text: string, delegationId?: string): VoiceInput => ({
  from: VOICE_INPUT.AGENT,
  event: { kind: AGENT_TURN.REPLY, text, delegationId },
});

const commentary = (delegation_id: string | null, content: string) => ({
  kind: VOICE_OUTPUT.TELL,
  event: { type: "session.commentary.append", delegation_id, content },
});

const thinking = (delegation_id: string, content: string) => ({
  kind: VOICE_OUTPUT.TELL,
  event: { type: "session.thinking.append", delegation_id, content },
});

it.effect(
  "a delegation sends its words straight to the agent without suppressing acknowledgment",
  () =>
    Effect.gen(function* () {
      expect(yield* outputsOf([spoken("input", "Run the tests.", 0), delegated("item_1")])).toEqual(
        [
          {
            kind: VOICE_OUTPUT.SEND,
            text: "Run the tests.",
            delegationId: "item_1",
            lines: ["line_event_0"],
          },
        ],
      );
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

    expect(outputs.slice(1)).toEqual([
      {
        kind: VOICE_OUTPUT.TELL,
        event: {
          type: "session.commentary.append",
          delegation_id: "item_1",
          content: expect.stringContaining("could not be handed to the agent"),
        },
      },
      expect.objectContaining({ kind: VOICE_OUTPUT.SEND, text: "Run the tests again." }),
    ]);
  }),
);

it.effect("a newer delegation goes straight to the agent, and only its result is told", () =>
  Effect.gen(function* () {
    expect(
      yield* outputsOf([
        spoken("input", "Look up Friday.", 0),
        delegated("item_1"),
        spoken("input", "Thursday instead.", 2_000),
        delegated("item_2"),
        replied("Friday is free.", "item_1"),
        replied("Thursday is free.", "item_2"),
      ]),
    ).toEqual([
      expect.objectContaining({ kind: VOICE_OUTPUT.SEND, delegationId: "item_1" }),
      expect.objectContaining({
        kind: VOICE_OUTPUT.SEND,
        text: "Thursday instead.",
        delegationId: "item_2",
      }),
      commentary("item_2", "Thursday is free."),
    ]);
  }),
);

it.effect("progress is told quietly on its delegation, and never on a superseded one", () =>
  Effect.gen(function* () {
    const progressed = (step: string, delegationId: string): VoiceInput => ({
      from: VOICE_INPUT.AGENT,
      event: { kind: AGENT_TURN.PROGRESS, step, delegationId },
    });

    const told = (yield* outputsOf([
      spoken("input", "Run the tests.", 0),
      delegated("item_1"),
      progressed("Ran: pnpm test (running)", "item_1"),
      spoken("input", "Only the voice ones.", 2_000),
      delegated("item_2"),
      progressed("Ran: pnpm test", "item_1"),
    ])).filter((output) => output.kind === VOICE_OUTPUT.TELL);

    expect(told).toEqual([thinking("item_1", expect.stringContaining("Ran: pnpm test (running)"))]);
  }),
);

it.effect("the result of a turn no delegation asked for is told on no delegation", () =>
  Effect.gen(function* () {
    const outputs = yield* outputsOf([
      spoken("input", "Run the tests.", 0),
      delegated("item_1"),
      replied("The typed question is answered."),
      replied("The tests pass.", "item_1"),
    ]);

    expect(outputs.slice(1)).toEqual([
      commentary(null, "The typed question is answered."),
      commentary("item_1", "The tests pass."),
    ]);
  }),
);

it.effect("a newer delegation the agent refused leaves the earlier result to be told", () =>
  Effect.gen(function* () {
    const outputs = yield* outputsOf([
      spoken("input", "Run the tests.", 0),
      delegated("item_1"),
      spoken("input", "Then push.", 2_000),
      delegated("item_2"),
      { from: VOICE_INPUT.AGENT, event: { kind: AGENT_TURN.REFUSED, delegationId: "item_2" } },
      replied("The tests pass.", "item_1"),
    ]);

    expect(outputs.slice(2)).toEqual([
      commentary("item_2", expect.stringContaining("could not be handed to the agent")),
      commentary("item_1", "The tests pass."),
    ]);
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

    const outputs = yield* outputsOf([whole, long].map((text) => replied(text)));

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

it.effect.each([
  { kind: AGENT_TURN.FAILED, words: "failed before it answered" },
  { kind: AGENT_TURN.STOPPED, words: "was stopped before it answered" },
  { kind: AGENT_TURN.EMPTY, words: "there is no reply to read out" },
] as const)(
  "a turn that ends $kind is told on its delegation unless a newer one replaced it",
  (turn) =>
    Effect.gen(function* () {
      const ended = (delegationId: string): VoiceInput => ({
        from: VOICE_INPUT.AGENT,
        event: { kind: turn.kind, delegationId },
      });

      const outputs = yield* outputsOf([
        spoken("input", "Look up Friday.", 0),
        delegated("item_1"),
        spoken("input", "Thursday instead.", 2_000),
        delegated("item_2"),
        ended("item_1"),
        ended("item_2"),
      ]);

      expect(outputs.slice(2)).toEqual([commentary("item_2", expect.stringContaining(turn.words))]);
    }),
);
