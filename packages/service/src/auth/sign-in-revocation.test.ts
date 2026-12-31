import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { account } from "@repo/database/schemas/auth";
import { getTestDB, openAccounts } from "@repo/database/testing";
import { SOCIAL_PROVIDER } from "@repo/features/sign-in-provider";
import { recordingHttpClient } from "@repo/wire/testing";
import { symmetricEncrypt } from "better-auth/crypto";
import { Effect, Layer, Redacted } from "effect";
import { TestClock } from "effect/testing";
import { fixtureGitHubApp, overNoGitHub } from "../testing/github-app-fake.js";
import { type SignInGrant, SignInRevocation } from "./sign-in-revocation.js";

const SECRET = "sign-in-revocation-test-secret-of-enough-length";
const NOW = Date.parse("2026-12-31T12:00:00.000Z");
const EXPIRED = new Date(NOW - 1);
const LIVE = new Date(NOW + 1);

const revocation = SignInRevocation.layer(Redacted.make(SECRET)).pipe(
  Layer.provide(overNoGitHub(fixtureGitHubApp(undefined))),
);

const sealed = (token: string) =>
  Effect.promise(() => symmetricEncrypt({ key: SECRET, data: token }));

const signInWithGoogle = (
  userId: string,
  tokens: { readonly access: string; readonly refresh?: string; readonly expiresAt: Date },
) =>
  Effect.gen(function* () {
    const db = yield* Database;
    yield* db.insert(account).values({
      id: randomUUID(),
      accountId: randomUUID(),
      providerId: SOCIAL_PROVIDER.GOOGLE,
      userId,
      accessToken: yield* sealed(tokens.access),
      refreshToken: tokens.refresh === undefined ? null : yield* sealed(tokens.refresh),
      accessTokenExpiresAt: tokens.expiresAt,
      updatedAt: new Date(NOW),
    });
  });

const opened = (grants: readonly SignInGrant[]) =>
  grants.map(({ provider, token }) => ({ provider, token: Redacted.value(token) }));

it.layer(getTestDB())("revoking a deleted account's Google sign-in", (it) => {
  it.effect("an account's grants hold and revoke its own Google token, never another's", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(NOW);
      const { owner: ada, other: grace } = yield* openAccounts;
      yield* signInWithGoogle(ada, { access: "ada-access", expiresAt: LIVE });
      yield* signInWithGoogle(grace, { access: "grace-access", expiresAt: LIVE });
      const google = recordingHttpClient(() => new Response());

      yield* Effect.gen(function* () {
        const signIns = yield* SignInRevocation;
        const grants = yield* signIns.grantsOf(ada);

        assert.deepEqual(opened(grants), [
          { provider: SOCIAL_PROVIDER.GOOGLE, token: "ada-access" },
        ]);
        assert.equal(google.requests.length, 0);

        yield* signIns.revoke(grants);
      }).pipe(Effect.provide([revocation, google.layer]));

      const posted = yield* Effect.forEach(google.requests, ({ method, url, init }) =>
        Effect.map(
          Effect.promise(() => new Response(init.body).text()),
          (body) => ({ method, url, body }),
        ),
      );

      assert.deepEqual(posted, [
        {
          method: "POST",
          url: "https://oauth2.googleapis.com/revoke",
          body: "token=ada-access",
        },
      ]);
    }),
  );

  it.effect("an expired access token is skipped, and a refresh token is taken over either", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(NOW);
      const { owner: ada, other: grace } = yield* openAccounts;
      yield* signInWithGoogle(ada, { access: "ada-access", expiresAt: EXPIRED });
      yield* signInWithGoogle(grace, {
        access: "grace-access",
        refresh: "grace-refresh",
        expiresAt: EXPIRED,
      });

      yield* Effect.gen(function* () {
        const signIns = yield* SignInRevocation;

        assert.deepEqual(opened(yield* signIns.grantsOf(ada)), []);
        assert.deepEqual(opened(yield* signIns.grantsOf(grace)), [
          { provider: SOCIAL_PROVIDER.GOOGLE, token: "grace-refresh" },
        ]);
      }).pipe(Effect.provide([revocation, recordingHttpClient(() => new Response()).layer]));
    }),
  );
});
