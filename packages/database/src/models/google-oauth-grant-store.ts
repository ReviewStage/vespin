import {
  type IntegrationProvider,
  integrationProviderSchema,
} from "@repo/features/integration-wire";
import { and, eq, sql } from "drizzle-orm";
import { DateTime, Effect, Option, type Redacted, Result, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { googleOAuthGrant } from "../schemas/google-oauth-grant.js";
import {
  GOOGLE_OAUTH_TOKEN,
  type KeyRing,
  openGoogleOAuthToken,
  sealGoogleOAuthToken,
} from "./provider-key-seal.js";

type GrantStoreEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export interface GoogleOAuthGrantKey {
  readonly provider: IntegrationProvider;
  readonly connectSubject: string;
}

export interface GoogleOAuthGrant extends GoogleOAuthGrantKey {
  readonly userId: string;
  readonly accessToken: Redacted.Redacted<string>;
  readonly refreshToken: Redacted.Redacted<string>;
  readonly accessTokenExpiresAt: Date;
}

export interface GoogleOAuthAccessToken extends GoogleOAuthGrantKey {
  readonly userId: string;
  readonly accessToken: Redacted.Redacted<string>;
  readonly accessTokenExpiresAt: Date;
}

const KeySchema = Schema.Struct({
  provider: integrationProviderSchema,
  connectSubject: Schema.String,
});

function ofKey({ provider, connectSubject }: GoogleOAuthGrantKey) {
  return and(
    eq(googleOAuthGrant.provider, provider),
    eq(googleOAuthGrant.connectSubject, connectSubject),
  );
}

const upsertGrant = SqlSchema.void({
  Request: Schema.Struct({
    provider: integrationProviderSchema,
    connectSubject: Schema.String,
    userId: Schema.String,
    sealedAccessToken: Schema.String,
    sealedRefreshToken: Schema.String,
    accessTokenExpiresAt: Schema.Date,
    now: Schema.Date,
  }),
  execute: ({ now, ...row }) =>
    Database.use((db) =>
      db
        .insert(googleOAuthGrant)
        .values({ ...row, createdAt: now, updatedAt: now })
        .onConflictDoUpdate({
          target: [googleOAuthGrant.provider, googleOAuthGrant.connectSubject],
          set: {
            sealedAccessToken: sql`excluded.sealed_access_token`,
            sealedRefreshToken: sql`excluded.sealed_refresh_token`,
            accessTokenExpiresAt: sql`excluded.access_token_expires_at`,
            updatedAt: sql`excluded.updated_at`,
          },
          setWhere: eq(googleOAuthGrant.userId, row.userId),
        }),
    ),
});

const updateAccess = SqlSchema.void({
  Request: Schema.Struct({
    provider: integrationProviderSchema,
    connectSubject: Schema.String,
    userId: Schema.String,
    sealedAccessToken: Schema.String,
    accessTokenExpiresAt: Schema.Date,
    now: Schema.Date,
  }),
  execute: ({ now, userId, sealedAccessToken, accessTokenExpiresAt, ...key }) =>
    Database.use((db) =>
      db
        .update(googleOAuthGrant)
        .set({ sealedAccessToken, accessTokenExpiresAt, updatedAt: now })
        .where(and(ofKey(key), eq(googleOAuthGrant.userId, userId))),
    ),
});

const findGrant = SqlSchema.findOneOption({
  Request: KeySchema,
  Result: Schema.Struct({
    userId: Schema.String,
    sealedAccessToken: Schema.String,
    sealedRefreshToken: Schema.String,
    accessTokenExpiresAt: Schema.Date,
  }),
  execute: (key) =>
    Database.use((db) =>
      db
        .select({
          userId: googleOAuthGrant.userId,
          sealedAccessToken: googleOAuthGrant.sealedAccessToken,
          sealedRefreshToken: googleOAuthGrant.sealedRefreshToken,
          accessTokenExpiresAt: googleOAuthGrant.accessTokenExpiresAt,
        })
        .from(googleOAuthGrant)
        .where(ofKey(key)),
    ),
});

const deleteGrant = SqlSchema.void({
  Request: KeySchema,
  execute: (key) => Database.use((db) => db.delete(googleOAuthGrant).where(ofKey(key))),
});

export function saveGoogleOAuthGrant(
  ring: KeyRing,
  grant: GoogleOAuthGrant,
): GrantStoreEffect<void> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    upsertGrant({
      provider: grant.provider,
      connectSubject: grant.connectSubject,
      userId: grant.userId,
      sealedAccessToken: sealGoogleOAuthToken(
        ring,
        grant,
        GOOGLE_OAUTH_TOKEN.ACCESS,
        grant.accessToken,
      ),
      sealedRefreshToken: sealGoogleOAuthToken(
        ring,
        grant,
        GOOGLE_OAUTH_TOKEN.REFRESH,
        grant.refreshToken,
      ),
      accessTokenExpiresAt: grant.accessTokenExpiresAt,
      now,
    }),
  );
}

export function saveGoogleOAuthAccessToken(
  ring: KeyRing,
  token: GoogleOAuthAccessToken,
): GrantStoreEffect<void> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    updateAccess({
      provider: token.provider,
      connectSubject: token.connectSubject,
      userId: token.userId,
      sealedAccessToken: sealGoogleOAuthToken(
        ring,
        token,
        GOOGLE_OAUTH_TOKEN.ACCESS,
        token.accessToken,
      ),
      accessTokenExpiresAt: token.accessTokenExpiresAt,
      now,
    }),
  );
}

export function googleOAuthGrantOf(
  ring: KeyRing,
  key: GoogleOAuthGrantKey,
): GrantStoreEffect<Option.Option<GoogleOAuthGrant>> {
  return Effect.gen(function* () {
    const found = yield* findGrant(key);

    if (Option.isNone(found)) return Option.none();
    const row = found.value;
    const owner = { userId: row.userId, ...key };

    const access = openGoogleOAuthToken(
      ring,
      owner,
      GOOGLE_OAUTH_TOKEN.ACCESS,
      row.sealedAccessToken,
    );

    const refresh = openGoogleOAuthToken(
      ring,
      owner,
      GOOGLE_OAUTH_TOKEN.REFRESH,
      row.sealedRefreshToken,
    );

    if (Result.isFailure(access) || Result.isFailure(refresh)) {
      yield* Effect.logWarning(`A ${key.provider} Google grant cannot be opened.`);

      return Option.none();
    }

    return Option.some({
      ...owner,
      accessToken: access.success,
      refreshToken: refresh.success,
      accessTokenExpiresAt: row.accessTokenExpiresAt,
    });
  });
}

export function deleteGoogleOAuthGrant(key: GoogleOAuthGrantKey): GrantStoreEffect<void> {
  return deleteGrant(key);
}
