import { CHATGPT_DEVICE_LOGIN, type ChatGptDeviceSettled } from "@repo/features/provider-key-wire";
import { and, eq, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices } from "../core/query.js";
import { OAUTH_INTENT_FLOW } from "../oauth-intent-vocabulary.js";
import { oauthIntent } from "../schemas/oauth-intent.js";
import { InstantColumnSchema } from "./columns.js";
import { adoptChatGptDeviceLogin } from "./oauth-intent-adoption.js";
import { deleteLapsedIntents, ownerStillMember } from "./oauth-intent-store.js";
import type { DeviceLoginOwner } from "./provider-key-seal.js";
import type { TaskStoreEffect, TaskStoreFailure } from "./task-store.js";

const SettledSchema = Schema.Literals([
  CHATGPT_DEVICE_LOGIN.CONNECTED,
  CHATGPT_DEVICE_LOGIN.EXPIRED,
  CHATGPT_DEVICE_LOGIN.REFUSED,
]);

const OwnerSchema = Schema.Struct({ userId: Schema.String, loginId: Schema.String });

const LoginRowSchema = Schema.Struct({
  organizationId: Schema.String,
  adds: Schema.Boolean,
  sealedCodes: Schema.NullOr(Schema.String),
  outcome: Schema.NullOr(SettledSchema),
  expiresAt: InstantColumnSchema,
});

export type ChatGptDeviceLoginRow = typeof LoginRowSchema.Type;

const ownLogin = (owner: DeviceLoginOwner) =>
  and(
    eq(oauthIntent.flow, OAUTH_INTENT_FLOW.CHATGPT_DEVICE),
    eq(oauthIntent.userId, owner.userId),
    sql`${oauthIntent.id}::text = ${owner.loginId}`,
  );

const insertLogin = SqlSchema.void({
  Request: Schema.Struct({
    ...OwnerSchema.fields,
    workspaceId: Schema.String,
    adds: Schema.Boolean,
    sealedCodes: Schema.String,
    expiresAt: Schema.Date,
    now: Schema.Date,
  }),
  execute: (write) =>
    Database.use((db) =>
      db.insert(oauthIntent).values({
        id: write.loginId,
        flow: OAUTH_INTENT_FLOW.CHATGPT_DEVICE,
        organizationId: write.workspaceId,
        userId: write.userId,
        adds: write.adds,
        sealedCodes: write.sealedCodes,
        expiresAt: write.expiresAt,
        createdAt: write.now,
      }),
    ),
});

const lockLogin = SqlSchema.findAll({
  Request: OwnerSchema,
  Result: LoginRowSchema,
  execute: (owner) =>
    Database.use((db) =>
      db
        .select({
          organizationId: oauthIntent.organizationId,
          adds: oauthIntent.adds,
          sealedCodes: oauthIntent.sealedCodes,
          outcome: oauthIntent.outcome,
          expiresAt: oauthIntent.expiresAt,
        })
        .from(oauthIntent)
        .where(and(ownLogin(owner), ownerStillMember(db)))
        .for("update"),
    ),
});

const settleLogin = SqlSchema.void({
  Request: Schema.Struct({ ...OwnerSchema.fields, outcome: SettledSchema }),
  execute: ({ outcome, ...owner }) =>
    Database.use((db) =>
      db.update(oauthIntent).set({ outcome, sealedCodes: null }).where(ownLogin(owner)),
    ),
});

const deleteLogin = SqlSchema.void({
  Request: OwnerSchema,
  execute: (owner) => Database.use((db) => db.delete(oauthIntent).where(ownLogin(owner))),
});

export function beginChatGptDeviceLogin(
  owner: DeviceLoginOwner,
  workspaceId: string,
  sealedCodes: string,
  expiresAt: Date,
  now: Date,
  adds = false,
): TaskStoreEffect<void> {
  return Effect.andThen(
    deleteLapsedIntents(OAUTH_INTENT_FLOW.CHATGPT_DEVICE, owner.userId, now),
    insertLogin({ ...owner, workspaceId, adds, sealedCodes, expiresAt, now }),
  );
}

export function withChatGptDeviceLoginLocked<A, E, R>(
  owner: DeviceLoginOwner,
  body: (row: Option.Option<ChatGptDeviceLoginRow>) => Effect.Effect<A, E, R>,
): Effect.Effect<A, E | TaskStoreFailure, R | DatabaseServices> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.flatMap(Effect.andThen(adoptChatGptDeviceLogin(owner), lockLogin(owner)), (rows) =>
        body(Option.fromNullishOr(rows[0])),
      ),
    ),
  );
}

export function settleChatGptDeviceLogin(
  owner: DeviceLoginOwner,
  outcome: ChatGptDeviceSettled,
): TaskStoreEffect<void> {
  return settleLogin({ ...owner, outcome });
}

export function dropChatGptDeviceLogin(owner: DeviceLoginOwner): TaskStoreEffect<void> {
  return Effect.andThen(adoptChatGptDeviceLogin(owner), deleteLogin(owner));
}
