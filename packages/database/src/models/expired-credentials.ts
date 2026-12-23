import { and, isNotNull, lt, type SQL, sql } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { Duration, Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { accountChatGptDeviceLogin } from "../schemas/account-provider-key.js";
import { account, oauthAccessToken, oauthRefreshToken, session } from "../schemas/auth.js";
import { nativeCallKey } from "../schemas/native-call-key.js";

export const EXPIRED_CREDENTIALS = {
  BATCH: 1_000,
  NATIVE_CALL_KEY_KEEP: Duration.hours(1),
  KEEP: Duration.days(1),
  REFRESH_TOKEN_KEEP: Duration.days(30),
} as const;

const PurgedRowSchema = Schema.Struct({ purged: Schema.Number });

const PURGED_ROW = { purged: sql<number>`1` };

const before = (now: Date, keep: Duration.Duration) =>
  new Date(now.getTime() - Duration.toMillis(keep));

const batchOf = (table: PgTable, dead: SQL) =>
  and(
    sql`${table}.ctid = any(array(select ctid from ${table} where ${dead} limit ${EXPIRED_CREDENTIALS.BATCH}))`,
    dead,
  );

const deleteBatch = (table: PgTable, dead: (now: Date) => SQL) =>
  SqlSchema.findAll({
    Request: Schema.Date,
    Result: PurgedRowSchema,
    execute: (now) =>
      Database.use((db) =>
        db
          .delete(table)
          .where(batchOf(table, dead(now)))
          .returning(PURGED_ROW),
      ),
  });

const clearIdTokens = SqlSchema.findAll({
  Request: Schema.Date,
  Result: PurgedRowSchema,
  execute: () =>
    Database.use((db) =>
      db
        .update(account)
        .set({ idToken: null, updatedAt: sql`${account.updatedAt}` })
        .where(batchOf(account, isNotNull(account.idToken)))
        .returning(PURGED_ROW),
    ),
});

const PURGES = [
  deleteBatch(nativeCallKey, (now) =>
    lt(nativeCallKey.mintedAt, before(now, EXPIRED_CREDENTIALS.NATIVE_CALL_KEY_KEEP)),
  ),
  deleteBatch(session, (now) => lt(session.expiresAt, before(now, EXPIRED_CREDENTIALS.KEEP))),
  deleteBatch(oauthAccessToken, (now) =>
    lt(oauthAccessToken.expiresAt, before(now, EXPIRED_CREDENTIALS.KEEP)),
  ),
  deleteBatch(oauthRefreshToken, (now) =>
    lt(oauthRefreshToken.expiresAt, before(now, EXPIRED_CREDENTIALS.REFRESH_TOKEN_KEEP)),
  ),
  deleteBatch(accountChatGptDeviceLogin, (now) =>
    lt(accountChatGptDeviceLogin.expiresAt, before(now, EXPIRED_CREDENTIALS.KEEP)),
  ),
  clearIdTokens,
] as const;

export function purgeExpiredCredentials(
  now: Date,
): Effect.Effect<
  { readonly purged: number; readonly more: boolean },
  StoreFailure,
  DatabaseServices
> {
  return Effect.map(
    Effect.forEach(PURGES, (purge) => Effect.map(purge(now), (rows) => rows.length)),
    (counts) => ({
      purged: counts.reduce((total, count) => total + count, 0),
      more: counts.includes(EXPIRED_CREDENTIALS.BATCH),
    }),
  );
}
