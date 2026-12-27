import assert from "node:assert/strict";
import type { SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import { expect, it } from "@effect/vitest";
import { RUNNER_PROTOCOL } from "@repo/wire";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { CANONICAL_CALLS_KEY } from "@repo/wire/ui-messages";
import { Effect, Fiber, Redacted } from "effect";
import { TestClock } from "effect/testing";
import { openEventSink } from "./events.js";
import { IMAGE_MEDIA_TYPE, RUNNER_EVENTS_MAX_BYTES } from "./protocol.js";
import { makeFakeService } from "./testing/fake-service.js";

const EVENTS_URL = "https://app.test/runner/events";
const PICTURES_URL = "https://app.test/runner/pictures";
const FIRST_SEQUENCE = 1;
const HANDSHAKE = { protocol: RUNNER_PROTOCOL, harnessVersion: "1.0.0" };

const THIRD_OF_BOUND = Math.ceil(RUNNER_EVENTS_MAX_BYTES / 3);

function toolAnswer(
  id: string,
  text: string,
  pictures: readonly string[],
  parent: string | null = null,
): SDKUserMessage {
  return {
    type: "user",
    message: {
      role: "user",
      content: [
        {
          type: "tool_result",
          tool_use_id: id,
          content: [
            { type: "text", text },
            ...pictures.map((data) => ({
              type: "image" as const,
              source: { type: "base64" as const, media_type: IMAGE_MEDIA_TYPE.JPEG, data },
            })),
          ],
        },
      ],
    },
    parent_tool_use_id: parent,
    session_id: "session",
  };
}

function posted(messages: readonly SDKUserMessage[]) {
  return Effect.gen(function* () {
    const service = makeFakeService({
      url: EVENTS_URL,
      firstSequence: FIRST_SEQUENCE,
      picturesUrl: PICTURES_URL,
    });

    yield* Effect.gen(function* () {
      const sink = yield* openEventSink({
        url: EVENTS_URL,
        picturesUrl: PICTURES_URL,
        bearer: Redacted.make("runner-bearer"),
        firstSequence: FIRST_SEQUENCE,
        secrets: [],
        handshake: HANDSHAKE,
      });

      for (const message of messages) yield* sink.emit(message);
      yield* sink.drain;
    }).pipe(Effect.scoped, Effect.provide(service.layer));

    return { applied: service.applied, pictures: service.pictures };
  });
}

it.effect("posts events whose batch passes the route's bound, every one in order", () =>
  Effect.gen(function* () {
    const answers = ["a", "b", "c"].map((id) => toolAnswer(id, id.repeat(THIRD_OF_BOUND), []));
    const { applied } = yield* posted(answers);

    assert.deepEqual(
      applied.map(({ sequence }) => sequence),
      [1, 2, 3],
    );
  }),
);

it.effect(
  "posts a tool's answer whose pictures alone pass the route's bound, each picture kept apart and named in its place",
  () =>
    Effect.gen(function* () {
      const pages = Array.from(
        { length: 20 },
        (_, index) => `/9j/${"A".repeat(213_008)}${String(index).padStart(4, "0")}`,
      );

      const answer = toolAnswer(
        "toolu_read",
        "PDF pages extracted: 20 page(s)",
        pages,
        "toolu_agent",
      );

      const { applied, pictures } = yield* posted([answer]);

      assert.deepEqual(
        pictures.map((bytes) => bytes.byteLength),
        pages.map(() => 159_762),
      );

      assert.deepEqual(
        applied.map(({ message }) => message),
        [
          {
            type: "user",
            message: {
              role: "user",
              content: [
                {
                  type: "tool_result",
                  tool_use_id: "toolu_read",
                  content: [
                    { type: "text", text: "PDF pages extracted: 20 page(s)" },
                    ...pages.map((_, index) => ({
                      type: "image",
                      keptPicture: { id: `picture-${index + 1}`, byteCount: 159_762 },
                    })),
                  ],
                },
              ],
            },
            parent_tool_use_id: "toolu_agent",
            session_id: "session",
          },
        ],
      );
    }),
);

it.effect("posts a tool's answer whose words alone pass the route's bound, cut short", () =>
  Effect.gen(function* () {
    const words = `build log\n${"x".repeat(RUNNER_EVENTS_MAX_BYTES)}`;
    const { applied } = yield* posted([toolAnswer("toolu_bash", words, [])]);
    const posted0 = JSON.stringify(applied[0]?.message);

    assert.equal(applied.length, 1);
    assert.ok(posted0.includes("build log") && posted0.length < RUNNER_EVENTS_MAX_BYTES);
  }),
);

it.effect(
  "posts a call's canonical shape beside it, and leaves it out where the two pass the route's bound",
  () =>
    Effect.gen(function* () {
      const beside = (words: string) => {
        const canonical = { tool: "other", input: {}, output: words, traits: { name: "Bash" } };

        return {
          ...toolAnswer("toolu_bash", words, []),
          [CANONICAL_CALLS_KEY]: { toolu_bash: canonical },
        };
      };

      const large = "x".repeat(RUNNER_EVENTS_MAX_BYTES / 3);
      const escaped = "\u001b[m".repeat(270_000);
      const { applied } = yield* posted([beside("done"), beside(large), beside(escaped)]);

      assert.deepEqual(applied[0]?.message, beside("done"));
      assert.deepEqual(applied[1]?.message, toolAnswer("toolu_bash", large, []));
      assert.deepEqual(applied[2]?.message, toolAnswer("toolu_bash", escaped, []));
    }),
);

it.effect("stops draining after an hour when the service never recovers", () =>
  Effect.gen(function* () {
    const sink = yield* openEventSink({
      url: EVENTS_URL,
      bearer: Redacted.make("runner-bearer"),
      firstSequence: FIRST_SEQUENCE,
      secrets: [],
      handshake: HANDSHAKE,
    });

    yield* sink.emit(toolAnswer("toolu_bash", "done", []));
    const draining = yield* Effect.forkChild(sink.drain);

    yield* TestClock.adjust("59 minutes");
    expect(draining.pollUnsafe()).toBeUndefined();

    yield* TestClock.adjust("1 minute");
    yield* Fiber.join(draining);
  }).pipe(
    Effect.scoped,
    Effect.provide(fakeHttpClientLayer(async () => new Response(null, { status: 503 }))),
  ),
);
