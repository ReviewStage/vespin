import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { jsonResponse, recordingHttpClient } from "@repo/wire/testing";
import { Effect } from "effect";
import { accountBearer } from "./account-call.js";
import { HostedWorkspaceClient } from "./workspace-client.js";

it.effect(
  "a usage read spells includeAgents in its query, and leaves it out where it is not asked",
  () =>
    Effect.gen(function* () {
      const client = new HostedWorkspaceClient({
        serviceBaseUrl: "https://app.test",
        credential: accountBearer({
          readAccessToken: () => Effect.succeed("token-1"),
          refreshAccount: () => Effect.void,
          readAccountKey: () => Effect.succeed("account-1"),
        }),
      });

      const workspaceId = "00000000-0000-4000-8000-000000000001";

      for (const [asked, spelled] of [
        [{}, null],
        [{ includeAgents: true }, "true"],
        [{ includeAgents: false }, "false"],
      ] as const) {
        const recording = recordingHttpClient(() => jsonResponse({}));
        const request = { workspaceId, ...asked };

        yield* Effect.provide(client.billingTokens(request), recording.layer);
        yield* Effect.provide(client.billingActivity(request), recording.layer);

        assert.deepEqual(
          recording.requests.map((each) => each.searchParams.get("includeAgents")),
          [spelled, spelled],
        );
      }
    }),
);
