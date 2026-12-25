import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { type Cause, Effect, Layer, Queue, Redacted } from "effect";
import { runAcp } from "./acp.js";
import { RUNNER_END, RUNNER_EVENT, type RunnerMessage } from "./protocol.js";
import { fakeAgy } from "./testing/fake-agy.js";
import { fakeCheckoutSnapshots } from "./testing/fake-checkout-snapshots.js";

it.effect("signs an agent in by its auth method before it opens a session", () => {
  const fake = fakeAgy([{ prompts: [] }]);
  const emitted: RunnerMessage[] = [];

  return Effect.gen(function* () {
    const lines = yield* Queue.unbounded<string, Cause.Done>();
    yield* Queue.end(lines);

    const outcome = yield* runAcp(
      {
        config: { cwd: "/repository", model: "a-model", effort: "high", firstSequence: 1 },
        lines,
        env: {},
        bearer: Redacted.make("bearer-for-tests"),
        sink: {
          emit: (message) => Effect.sync(() => void emitted.push(message)),
          drain: Effect.void,
          drainStopped: Effect.void,
          undelivered: Effect.never,
          withhold: () => Effect.void,
        },
        cutOff: Effect.never,
        trace: {
          traced: (effect) => effect,
          headers: {},
          step: (_name, effect) => effect,
          taken: Effect.void,
          prompted: Effect.void,
          settled: Effect.void,
          observe: () => Effect.void,
        },
      },
      Effect.succeed({
        name: "an agent",
        command: { executable: "agent", args: ["stdio"], cwd: "/repository", env: {} },
        signIn: { methodId: "api_key", _meta: { headless: true } },
        mcpServers: [],
        permissions: {
          allowed: () => true,
          allowForAgent: () => undefined,
          denialMeta: () => undefined,
        },
        efforts: [],
        compactCommand: "/compact",
        silence: { afterMs: 1000, detail: "silent" },
        sessionLostDetail: "lost",
        sessionReady: () => Effect.void,
        applyMode: () => Effect.void,
        applyModel: () => Effect.void,
        rewriteUpdate: Effect.succeed,
        answerRequest: () => undefined,
        usageOf: () => undefined,
        failureDetail: ({ detail }) => detail,
        sessionLost: () => false,
        refusedSteer: () => false,
        foldedSteer: () => false,
        errorSaid: () => undefined,
        afterPrompt: () => Effect.void,
        sessionMessage: () => ({ type: RUNNER_EVENT.IDLE }),
        promptEndedMessage: () => ({ type: RUNNER_EVENT.IDLE }),
      }),
    );

    assert.equal(outcome.end, RUNNER_END.INPUT_CLOSED);
    assert.deepEqual(emitted, [{ type: RUNNER_EVENT.IDLE }]);
    assert.deepEqual(
      fake.spawned[0]?.received.map(({ method, params }) => [method, params]),
      [
        ["initialize", { protocolVersion: 1, clientCapabilities: {} }],
        ["authenticate", { methodId: "api_key", _meta: { headless: true } }],
        ["session/new", { cwd: "/repository", mcpServers: [] }],
      ],
    );
  }).pipe(Effect.scoped, Effect.provide(Layer.merge(fake.layer, fakeCheckoutSnapshots().layer)));
});
