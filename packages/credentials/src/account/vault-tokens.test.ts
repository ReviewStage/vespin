import { it } from "@effect/vitest";
import { type FakeResponder, fakeHttpClientLayer } from "@repo/wire/testing";
import { Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import { shareSignInToken, vaultTokensFor } from "./vault-tokens.js";

const ACCOUNT_EMAIL = "developer@example.com";

const KEPT_VAULT = JSON.stringify({
  accessToken: "expired-access",
  accessTokenExpiresAt: 1,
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
        expect(new URL(request.url).pathname).toBe("/api/auth/oauth2/token");
        asked.push(new URLSearchParams(await request.text()));

        return streamlessAnswer(
          JSON.stringify({
            access_token: "renewed-access",
            refresh_token: "rotated-refresh",
            expires_in: 3600,
          }),
        );
      };

      const token = yield* shareSignInToken({
        keptToken: undefined,
        vaultText: KEPT_VAULT,
        keepRenewed: (renewed) => Effect.sync(() => kept.push(renewed)),
        accountBaseUrl: "https://vespin.test/api/auth",
        httpClient: fakeHttpClientLayer(fetch),
      });

      expect(token).toBe("renewed-access");
      expect(
        asked.map((form) => [
          form.get("grant_type"),
          form.get("refresh_token"),
          form.get("client_id"),
        ]),
      ).toEqual([["refresh_token", "kept-refresh", "ios"]]);
      expect(
        kept.map((renewed) => ({
          tokens: vaultTokensFor(renewed.vaultText, ACCOUNT_EMAIL),
          accessToken: renewed.accessToken,
          expiresAt: renewed.expiresAt,
        })),
      ).toEqual([
        {
          tokens: {
            accessToken: "renewed-access",
            accessTokenExpiresAt: 60 * 60 * 1000,
            refreshToken: "rotated-refresh",
          },
          accessToken: "renewed-access",
          expiresAt: 50 * 60 * 1000,
        },
      ]);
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

      expect(yield* Fiber.join(renewing)).toBeUndefined();
      expect(kept).toEqual([]);
    }),
);
