import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import {
  forgetPosthogPersonEffect,
  type PosthogForgetOptions,
  readFlagsEffect,
} from "./posthog.js";

const PERSONAL_KEY = "phx_personal";
const PROJECT_ID = "12345";

const QUEUED = {
  persons_found: 1,
  persons_deleted: 0,
  persons_queued_for_deletion: 1,
  events_queued_for_deletion: true,
  recordings_queued_for_deletion: true,
  deletion_errors: [],
};

interface Sent {
  url: string;
  init: RequestInit;
}

function upstream(status = 202, body: BodyInit = JSON.stringify(QUEUED)) {
  const sent: Sent[] = [];

  const layer = fakeHttpClientLayer((url, init) => {
    sent.push({ url, init });

    return new Response(body, { status });
  });

  return { layer, sent };
}

function options(overrides: Partial<PosthogForgetOptions> = {}): PosthogForgetOptions {
  return { personalApiKey: PERSONAL_KEY, projectId: PROJECT_ID, ...overrides };
}

it.effect("a refusal fails with the status alone, never anything that could name the key", () =>
  Effect.gen(function* () {
    const posthog = upstream(401, JSON.stringify({ detail: `bad key ${PERSONAL_KEY}` }));

    const error = yield* forgetPosthogPersonEffect("user-1", options()).pipe(
      Effect.provide(posthog.layer),
      Effect.flip,
    );

    assert.match(error.message, /refused with status 401/);
    assert.doesNotMatch(error.message, new RegExp(PERSONAL_KEY));
  }),
);

const FLAGS_ASKED = { api_key: "phc_project", distinct_id: "user-1", person_properties: {} };

const FLAGS_ANSWER = {
  flags: {
    on: { key: "on", enabled: true, reason: { code: "condition_match" } },
    off: { key: "off", enabled: false, reason: { code: "no_condition_match" } },
  },
  errorsWhileComputingFlags: false,
  requestId: "request-1",
};

it.effect("flags are asked for as a server and read by whether each is enabled", () =>
  Effect.gen(function* () {
    const posthog = upstream(200, JSON.stringify(FLAGS_ANSWER));

    const flags = yield* readFlagsEffect(FLAGS_ASKED, undefined).pipe(
      Effect.provide(posthog.layer),
    );

    assert.deepEqual(flags, { on: true, off: false });
    assert.equal(posthog.sent[0]?.url, "https://us.i.posthog.com/flags?v=2");
    assert.match(
      new Headers(posthog.sent[0]?.init.headers).get("user-agent") ?? "",
      /^posthog-node\//,
    );
  }),
);

it.effect("an answer PostHog did not fully compute is no answer, never every flag off", () =>
  Effect.gen(function* () {
    const unanswered = [
      upstream(200, JSON.stringify({ ...FLAGS_ANSWER, errorsWhileComputingFlags: true })),
      upstream(
        200,
        JSON.stringify({ ...FLAGS_ANSWER, flags: {}, quotaLimited: ["feature_flags"] }),
      ),
      upstream(503, JSON.stringify(FLAGS_ANSWER)),
      upstream(200, "not json"),
    ];

    for (const posthog of unanswered) {
      const flags = yield* readFlagsEffect(FLAGS_ASKED, undefined).pipe(
        Effect.provide(posthog.layer),
      );

      assert.equal(flags, undefined);
    }
  }),
);

it.effect("flags PostHog does not answer in two seconds are no answer", () =>
  Effect.gen(function* () {
    const silent = fakeHttpClientLayer(() => new Promise<Response>(() => undefined));

    const asking = yield* Effect.forkChild(
      readFlagsEffect(FLAGS_ASKED, undefined).pipe(Effect.provide(silent)),
    );

    yield* TestClock.adjust("2 seconds");
    assert.equal(yield* Fiber.join(asking), undefined);
  }),
);
