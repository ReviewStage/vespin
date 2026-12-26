import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { HTTP_STATUS, jsonResponse, recordingHttpClient } from "@repo/wire/testing";
import { Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { accountBearer } from "./account-call.js";
import { HostedAgentClient } from "./agent-client.js";
import { LOCAL_AGENT_REFUSAL } from "./agent-wire.js";
import { HOSTED_API_ERROR } from "./service-wire.js";

const agentClient = () =>
  new HostedAgentClient({
    serviceBaseUrl: "https://app.test",
    credential: accountBearer({
      readAccessToken: () => Effect.succeed("token-1"),
      refreshAccount: () => Effect.void,
      readAccountKey: () => Effect.succeed("account-1"),
    }),
  });

it.effect(
  "a rewind refused because the agent's Mac is away says so, not that nothing answered",
  () =>
    Effect.gen(function* () {
      const recording = recordingHttpClient(() =>
        jsonResponse(
          {
            error: HOSTED_API_ERROR.LOCAL_AGENT_REFUSED,
            localAgentRefusal: LOCAL_AGENT_REFUSAL.MAC_AWAY,
          },
          HTTP_STATUS.CONFLICT,
        ),
      );

      const client = agentClient();

      const answer = yield* Effect.provide(
        client.rewind("agent-1", "00000000-0000-4000-8000-000000000001"),
        recording.layer,
      );

      assert.ok("failure" in answer);
      assert.equal(answer.failure, HOSTED_API_ERROR.LOCAL_AGENT_REFUSED);
      assert.equal(answer.localAgentRefusal, LOCAL_AGENT_REFUSAL.MAC_AWAY);
    }),
);

it.effect("a plan login's start and code each outlast the usual deadline", () =>
  Effect.gen(function* () {
    const client = agentClient();

    for (const ask of [
      Effect.map(
        client.startGeminiPlanLogin({ workspaceId: "00000000-0000-4000-8000-000000000001" }),
        (answer) => "failure" in answer,
      ),
      Effect.map(
        client.sendGeminiPlanLoginCode({ loginId: "login-1", code: "4/code" }),
        (answer) => "failure" in answer,
      ),
      Effect.map(
        client.startClaudePlanLogin({ workspaceId: "00000000-0000-4000-8000-000000000001" }),
        (answer) => "failure" in answer,
      ),
      Effect.map(
        client.sendClaudePlanLoginCode({ loginId: "login-1", code: "code#state" }),
        (answer) => "failure" in answer,
      ),
    ]) {
      const silent = recordingHttpClient(() => new Promise<Response>(() => undefined));
      const asking = yield* Effect.forkChild(Effect.provide(ask, silent.layer));

      while (silent.requests.length === 0) yield* Effect.yieldNow;
      yield* TestClock.adjust("59 seconds");
      assert.equal(asking.pollUnsafe(), undefined);
      yield* TestClock.adjust("1 second");
      assert.equal(yield* Fiber.join(asking), true);
    }
  }),
);
