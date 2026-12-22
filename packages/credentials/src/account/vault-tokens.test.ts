import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { type FakeResponder, fakeHttpClientLayer } from "@repo/wire/testing";
import { Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { shareSignInToken, vaultTokensFor } from "./vault-tokens.js";

const ACCOUNT_EMAIL = "developer@example.com";

const KEPT_VAULT = JSON.stringify({
  accessToken: "expired-access",
  refreshToken: "kept-refresh",
  accountEmail: ACCOUNT_EMAIL,
});

function streamlessAnswer(answer: string): Response {
  const response = new Response(answer, {
    status: 200,
    headers: { "content-type": "application/json" },
  });

  Object.defineProperty(response, "body", { value: null });

  return response;
}

it.effect(
  "a share made after its token expired renews with the vault's refresh token and keeps the rotated pair for the app, even where fetch answers no body stream, as the share extension's does",
  () =>
    Effect.gen(function* () {
      const asked: URLSearchParams[] = [];
      const kept: { vaultText: string; accessToken: string; expiresAt: number }[] = [];

      const fetch: FakeResponder = async (input, init) => {
        const request = new Request(input, init);
        assert.equal(new URL(request.url).pathname, "/api/auth/oauth2/token");
        asked.push(new URLSearchParams(await request.text()));

        return streamlessAnswer(
          JSON.stringify({ access_token: "renewed-access", refresh_token: "rotated-refresh" }),
        );
      };

      const token = yield* shareSignInToken({
        keptToken: undefined,
        vaultText: KEPT_VAULT,
        keepRenewed: (renewed) => Effect.sync(() => kept.push(renewed)),
        accountBaseUrl: "https://vespin.test/api/auth",
        httpClient: fakeHttpClientLayer(fetch),
      });

      assert.equal(token, "renewed-access");
      assert.deepEqual(
        asked.map((form) => [
          form.get("grant_type"),
          form.get("refresh_token"),
          form.get("client_id"),
        ]),
        [["refresh_token", "kept-refresh", "ios"]],
      );
      assert.deepEqual(
        kept.map((renewed) => ({
          tokens: vaultTokensFor(renewed.vaultText, ACCOUNT_EMAIL),
          accessToken: renewed.accessToken,
          expiresAt: renewed.expiresAt,
        })),
        [
          {
            tokens: { accessToken: "renewed-access", refreshToken: "rotated-refresh" },
            accessToken: "renewed-access",
            expiresAt: 50 * 60 * 1000,
          },
        ],
      );
    }),
);

it.effect(
  "a renewal the service never answers gives up after twenty seconds and keeps nothing",
  () =>
    Effect.gen(function* () {
      const kept: string[] = [];

      const renewing = yield* Effect.forkChild(
        shareSignInToken({
          keptToken: undefined,
          vaultText: KEPT_VAULT,
          keepRenewed: ({ accessToken }) => Effect.sync(() => kept.push(accessToken)),
          accountBaseUrl: "https://vespin.test/api/auth",
          httpClient: fakeHttpClientLayer(() => new Promise<Response>(() => undefined)),
        }),
      );

      yield* TestClock.adjust("20 seconds");

      assert.equal(yield* Fiber.join(renewing), undefined);
      assert.deepEqual(kept, []);
    }),
);
