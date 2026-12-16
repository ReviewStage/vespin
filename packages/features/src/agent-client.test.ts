import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { HTTP_STATUS, jsonResponse, recordingHttpClient } from "@repo/wire/testing";
import { Effect } from "effect";
import { accountBearer } from "./account-call.js";
import { HostedAgentClient } from "./agent-client.js";
import { LOCAL_AGENT_REFUSAL } from "./agent-wire.js";
import { HOSTED_API_ERROR } from "./service-wire.js";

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

      const client = new HostedAgentClient({
        serviceBaseUrl: "https://app.test",
        credential: accountBearer({
          readAccessToken: () => Effect.succeed("token-1"),
          refreshAccount: () => Effect.void,
          readAccountKey: () => Effect.succeed("account-1"),
        }),
      });

      const answer = yield* Effect.provide(
        client.rewind("agent-1", "00000000-0000-4000-8000-000000000001", true),
        recording.layer,
      );

      assert.ok("failure" in answer);
      assert.equal(answer.failure, HOSTED_API_ERROR.LOCAL_AGENT_REFUSED);
      assert.equal(answer.localAgentRefusal, LOCAL_AGENT_REFUSAL.MAC_AWAY);
    }),
);
