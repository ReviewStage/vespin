import { expect, it } from "@effect/vitest";
import { HOSTED_API_ERROR } from "@repo/wire";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { Effect, Fiber, Redacted } from "effect";
import { TestClock } from "effect/testing";
import { askPlanTokens } from "./codex-token.js";
import { RUNNER_FAILURE } from "./protocol.js";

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
  {
    said: "the refusal's code",
    status: 409,
    body: { error: HOSTED_API_ERROR.AGENT_PLAN_SIGNED_OUT },
    tries: 1,
    failure: RUNNER_FAILURE.REFUSED,
    names: "agent-plan-signed-out",
  },
  {
    said: "the status of a body that is no refusal",
    status: 401,
    body: { error: "sk-not-a-code" },
    tries: 1,
    failure: RUNNER_FAILURE.REFUSED,
    names: "401",
  },
  {
    said: "the code of an outage",
    status: 503,
    body: { error: HOSTED_API_ERROR.AGENT_PLAN_UNREACHABLE },
    tries: 5,
    failure: RUNNER_FAILURE.CRASHED,
    names: "agent-plan-unreachable",
  },
])("fails $failure on a $status after $tries tries, naming $said", (scenario) =>
  Effect.gen(function* () {
    const { status, body, tries, failure, names } = scenario;
    const failed = yield* asked(() => Response.json(body, { status }));

    expect(failed).toMatchObject({
      tries,
      result: {
        failure: { failure, detail: `The service refused the plan's sign-in: ${names}` },
      },
    });
  }),
);
