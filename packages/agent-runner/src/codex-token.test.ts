import { expect, it } from "@effect/vitest";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { Effect, Fiber, Redacted } from "effect";
import { TestClock } from "effect/testing";
import { askPlanTokens } from "./codex-token.js";

const TOKENS = { accessToken: "plan-token", chatgptAccountId: "workspace" };

const asked = (answer: (tries: number) => Response) =>
  Effect.gen(function* () {
    let tries = 0;

    const http = fakeHttpClientLayer(async () => {
      tries += 1;

      return answer(tries);
    });

    const asking = yield* askPlanTokens(
      "https://app.test/token",
      Redacted.make("bearer"),
      false,
    ).pipe(Effect.provide(http), Effect.result, Effect.forkScoped);

    for (let second = 0; second < 15; second += 1) yield* TestClock.adjust("1 second");

    return { result: yield* Fiber.join(asking), tries };
  });

it.effect("answers the plan tokens after the service first answered 503", () =>
  Effect.gen(function* () {
    const { result } = yield* asked((tries) =>
      tries === 1 ? new Response(null, { status: 503 }) : Response.json(TOKENS),
    );

    expect(result).toMatchObject({ success: TOKENS });
  }),
);

it.effect.each([
  { status: 401, tries: 1 },
  { status: 503, tries: 5 },
])("fails once the service has answered $status $tries times", ({ status, tries }) =>
  Effect.gen(function* () {
    const failed = yield* asked(() => new Response(null, { status }));

    expect(failed).toMatchObject({
      tries,
      result: { failure: { detail: `The service refused the token: ${status}` } },
    });
  }),
);
