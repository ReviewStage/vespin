import { createHash } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import { getTestDB, openAccount } from "@repo/database/testing";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { Effect, Redacted, Result } from "effect";
import { GOOGLE_OAUTH_ENDPOINT, googleConnector } from "./google-oauth.js";
import { INTEGRATION_CONNECT_FAILURE } from "./integration-connect.js";

const ring = Result.getOrThrow(
  parseKeyRing(Redacted.make(`1:${Buffer.alloc(32, 7).toString("base64")}`)),
);

const client = { clientId: "client-fixture", clientSecret: Redacted.make("secret-fixture"), ring };

const SCOPES = ["https://www.googleapis.com/auth/calendar.events"];

const CALLBACK = "https://vespin.dev/api/account/integrations/connected";

const STATE = "s".repeat(43);

const connector = googleConnector(client, INTEGRATION_PROVIDER.GOOGLE_CALENDAR, SCOPES);

interface Heard {
  readonly url: string;
  readonly form: Record<string, string>;
}

function google(refreshStatus = 200, refusal = "invalid_grant", exchangedAccess = "access-first") {
  const heard: Heard[] = [];

  const layer = fakeHttpClientLayer(async (url, init) => {
    const form = Object.fromEntries(new URLSearchParams(await new Response(init.body).text()));
    heard.push({ url, form });

    if (url === GOOGLE_OAUTH_ENDPOINT.REVOKE) return new Response(null, { status: 200 });

    if (form.grant_type === "authorization_code") {
      return Response.json({
        access_token: exchangedAccess,
        expires_in: 3600,
        refresh_token: "refresh-fixture",
      });
    }

    return refreshStatus === 200
      ? Response.json({ access_token: "access-refreshed", expires_in: 3600 })
      : Response.json({ error: refusal }, { status: refreshStatus });
  });

  return { layer, heard };
}

const signedIn = (subject: string, api: ReturnType<typeof google>) =>
  Effect.gen(function* () {
    const userId = yield* openAccount;

    const { url } = yield* connector
      .authorize(subject, `${CALLBACK}?state=${STATE}`, { prompt: "select_account" })
      .pipe(Effect.provide(api.layer));

    const asked = new URL(url).searchParams;

    const token = yield* connector
      .settle({ userId, subject, callbackUrl: `${CALLBACK}?state=${STATE}&code=code-fixture` })
      .pipe(Effect.provide(api.layer));

    return { asked, token };
  });

it.layer(getTestDB())("Google sign-in for an integration", (it) => {
  it.effect("returns to our own callback and exchanges the code under the PKCE verifier", () =>
    Effect.gen(function* () {
      const api = google();
      const { asked, token } = yield* signedIn("subject-a", api);
      const exchange = api.heard[0];

      expect(asked.get("redirect_uri")).toBe(CALLBACK);
      expect(asked.get("state")).toBe(STATE);
      expect(asked.get("access_type")).toBe("offline");
      expect(asked.get("prompt")).toBe("select_account consent");
      expect(asked.get("scope")).toBe(SCOPES.join(" "));
      expect(exchange?.url).toBe(GOOGLE_OAUTH_ENDPOINT.TOKEN);
      expect(exchange?.form.redirect_uri).toBe(CALLBACK);
      expect(exchange?.form.code).toBe("code-fixture");

      expect(
        createHash("sha256")
          .update(exchange?.form.code_verifier ?? "")
          .digest("base64url"),
      ).toBe(asked.get("code_challenge"));

      expect(Redacted.value(token.token)).toBe("access-first");
    }),
  );

  it.effect("answers the stored token until it nears its end, then refreshes it", () =>
    Effect.gen(function* () {
      const api = google();
      yield* signedIn("subject-b", api);

      const standing = yield* connector
        .token("subject-b", { fresh: false })
        .pipe(Effect.provide(api.layer));

      const fresh = yield* connector
        .token("subject-b", { fresh: true })
        .pipe(Effect.provide(api.layer));

      const after = yield* connector
        .token("subject-b", { fresh: false })
        .pipe(Effect.provide(api.layer));

      expect(Redacted.value(standing.token)).toBe("access-first");
      expect(Redacted.value(fresh.token)).toBe("access-refreshed");
      expect(Redacted.value(after.token)).toBe("access-refreshed");
      expect(api.heard.map(({ form }) => form.grant_type)).toEqual([
        "authorization_code",
        "refresh_token",
      ]);
    }),
  );

  it.effect("answers a refused refresh, and a subject with no grant, as not authorized", () =>
    Effect.gen(function* () {
      const api = google(400);
      yield* signedIn("subject-c", api);

      const refused = yield* connector
        .token("subject-c", { fresh: true })
        .pipe(Effect.provide(api.layer), Effect.flip);

      const unknown = yield* connector
        .token("subject-other", { fresh: false })
        .pipe(Effect.provide(api.layer), Effect.flip);

      expect(refused.reason).toBe(INTEGRATION_CONNECT_FAILURE.NOT_AUTHORIZED);
      expect(unknown.reason).toBe(INTEGRATION_CONNECT_FAILURE.NOT_AUTHORIZED);
    }),
  );

  it.effect("answers a refused client as unavailable, so no connection expires on it", () =>
    Effect.gen(function* () {
      const api = google(401, "invalid_client");
      yield* signedIn("subject-f", api);

      const refused = yield* connector
        .token("subject-f", { fresh: true })
        .pipe(Effect.provide(api.layer), Effect.flip);

      expect(refused.reason).toBe(INTEGRATION_CONNECT_FAILURE.UNAVAILABLE);
    }),
  );

  it.effect("keeps one account's grant when another account signs in under its subject", () =>
    Effect.gen(function* () {
      yield* signedIn("subject-g", google());
      const other = yield* openAccount;

      yield* connector
        .settle({
          userId: other,
          subject: "subject-g",
          callbackUrl: `${CALLBACK}?state=${STATE}&code=code-other`,
        })
        .pipe(Effect.provide(google(200, "invalid_grant", "access-other").layer));

      const standing = yield* connector
        .token("subject-g", { fresh: false })
        .pipe(Effect.provide(google().layer));

      expect(Redacted.value(standing.token)).toBe("access-first");
    }),
  );

  it.effect("revokes the refresh token at Google and deletes the grant", () =>
    Effect.gen(function* () {
      const api = google();
      yield* signedIn("subject-d", api);
      yield* connector.revoke("subject-d").pipe(Effect.provide(api.layer));

      const after = yield* connector
        .token("subject-d", { fresh: false })
        .pipe(Effect.provide(api.layer), Effect.flip);

      expect(api.heard.at(-1)).toEqual({
        url: GOOGLE_OAUTH_ENDPOINT.REVOKE,
        form: { token: "refresh-fixture" },
      });
      expect(after.reason).toBe(INTEGRATION_CONNECT_FAILURE.NOT_AUTHORIZED);
    }),
  );

  it.effect("answers a declined consent as not authorized without asking Google", () =>
    Effect.gen(function* () {
      const api = google();
      const userId = yield* openAccount;

      const declined = yield* connector
        .settle({
          userId,
          subject: "subject-e",
          callbackUrl: `${CALLBACK}?state=${STATE}&error=access_denied`,
        })
        .pipe(Effect.provide(api.layer), Effect.flip);

      expect(declined.reason).toBe(INTEGRATION_CONNECT_FAILURE.NOT_AUTHORIZED);
      expect(api.heard).toEqual([]);
    }),
  );
});
