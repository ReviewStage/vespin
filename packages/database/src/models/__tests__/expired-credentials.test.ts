import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import {
  account,
  oauthAccessToken,
  oauthClient,
  oauthRefreshToken,
  session,
} from "../../schemas/auth.js";
import { nativeCallKey } from "../../schemas/native-call-key.js";
import { conversations } from "../../schemas/storage.js";
import { CONVERSATION_KIND } from "../../storage-vocabulary.js";
import { getTestDB, openAccount } from "../../testing/index.js";
import { EXPIRED_CREDENTIALS, purgeExpiredCredentials } from "../expired-credentials.js";

const NOW = new Date("2026-12-15T14:00:00Z");
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const ago = (millis: number) => new Date(NOW.getTime() - millis);

it.layer(getTestDB())("the expired credentials purge", (it) => {
  it.effect("deletes what is past its keep and leaves a revoked refresh token until then", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const userId = yield* openAccount;
      const clientId = randomUUID();
      const conversationId = randomUUID();
      const scopes = ["mcp"];

      yield* db.insert(oauthClient).values({ id: clientId, clientId, redirectUris: [] });
      yield* db
        .insert(conversations)
        .values({ id: conversationId, userId, kind: CONVERSATION_KIND.AGENT });
      yield* db.insert(nativeCallKey).values([
        { userId, conversationId, digest: "stale", key: "k-1", mintedAt: ago(61 * MINUTE) },
        { userId, conversationId, digest: "live", key: "k-2", mintedAt: ago(59 * MINUTE) },
      ]);
      yield* db.insert(session).values([
        { id: "s-dead", token: "s-dead", userId, updatedAt: NOW, expiresAt: ago(DAY + MINUTE) },
        { id: "s-kept", token: "s-kept", userId, updatedAt: NOW, expiresAt: ago(DAY - MINUTE) },
      ]);
      yield* db.insert(oauthRefreshToken).values([
        { id: "r-dead", token: "r-dead", clientId, userId, scopes, expiresAt: ago(31 * DAY) },
        {
          id: "r-revoked",
          token: "r-revoked",
          clientId,
          userId,
          scopes,
          revoked: ago(60 * DAY),
          expiresAt: ago(29 * DAY),
        },
      ]);
      yield* db.insert(oauthAccessToken).values([
        { id: "a-dead", token: "a-dead", clientId, userId, scopes, expiresAt: ago(2 * DAY) },
        { id: "a-kept", token: "a-kept", clientId, userId, scopes, expiresAt: ago(MINUTE) },
      ]);
      yield* db.insert(account).values({
        id: "google",
        accountId: "g-1",
        providerId: "google",
        userId,
        idToken: "header.claims.signature",
        accessToken: "sealed",
        updatedAt: ago(DAY),
      });

      expect(yield* purgeExpiredCredentials(NOW)).toEqual({ purged: 5, more: false });

      const digests = yield* db.select({ left: nativeCallKey.digest }).from(nativeCallKey);
      const sessions = yield* db.select({ left: session.id }).from(session);
      const refresh = yield* db.select({ left: oauthRefreshToken.id }).from(oauthRefreshToken);
      const access = yield* db.select({ left: oauthAccessToken.id }).from(oauthAccessToken);
      expect(
        [digests, sessions, refresh, access].map((rows) => rows.map((row) => row.left)),
      ).toEqual([["live"], ["s-kept"], ["r-revoked"], ["a-kept"]]);

      const [google] = yield* db.select().from(account).where(eq(account.id, "google"));
      expect(google).toMatchObject({ idToken: null, accessToken: "sealed", updatedAt: ago(DAY) });
    }),
  );

  it.effect("takes a batch at a time and says when more is left", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const userId = yield* openAccount;
      const conversationId = randomUUID();
      yield* db
        .insert(conversations)
        .values({ id: conversationId, userId, kind: CONVERSATION_KIND.AGENT });
      yield* db.insert(nativeCallKey).values(
        Array.from({ length: EXPIRED_CREDENTIALS.BATCH + 1 }, (_, index) => ({
          userId,
          conversationId,
          digest: `d-${index}`,
          key: "k",
          mintedAt: ago(DAY),
        })),
      );

      expect(yield* purgeExpiredCredentials(NOW)).toEqual({
        purged: EXPIRED_CREDENTIALS.BATCH,
        more: true,
      });
      expect(yield* purgeExpiredCredentials(NOW)).toEqual({ purged: 1, more: false });
    }),
  );
});
