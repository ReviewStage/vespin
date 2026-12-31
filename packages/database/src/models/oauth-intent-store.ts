import { createHash, randomBytes } from "node:crypto";
import { and, eq, exists, gt, isNull, lt, lte } from "drizzle-orm";
import { DateTime, Duration, Effect, type Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseClient } from "../core/query.js";
import { INSTALL_INTENT_PROVIDER, type InstallIntentProvider } from "../integration-vocabulary.js";
import { OAUTH_INTENT_FLOW } from "../oauth-intent-vocabulary.js";
import { member } from "../schemas/auth.js";
import { oauthIntent } from "../schemas/oauth-intent.js";
import type { TaskStoreEffect } from "./task-store.js";

const STATE_BYTES = 32;

const EXPIRED_KEEP = Duration.days(1);

const FlowSchema = Schema.Literals(Object.values(OAUTH_INTENT_FLOW));

const ProviderSchema = Schema.NullOr(Schema.Literals(Object.values(INSTALL_INTENT_PROVIDER)));

const StateIntentSchema = Schema.Struct({
  userId: Schema.String,
  organizationId: Schema.NullOr(Schema.String),
  installationId: Schema.NullOr(Schema.Number),
});

type StateIntentFlow =
  | typeof OAUTH_INTENT_FLOW.GITHUB_CONNECT
  | typeof OAUTH_INTENT_FLOW.GITHUB_INSTALL
  | typeof OAUTH_INTENT_FLOW.INTEGRATION_INSTALL;

export type StateIntent = typeof StateIntentSchema.Type;

export interface StateIntentToOpen {
  readonly flow: StateIntentFlow;
  readonly userId: string;
  readonly organizationId: string | null;
  readonly provider: InstallIntentProvider | null;
  readonly lifetime: Duration.Duration;
}

export interface StateIntentToFind {
  readonly flow: StateIntentFlow;
  readonly provider: InstallIntentProvider | null;
  readonly state: string;
}

const STATE_INTENT_COLUMNS = {
  userId: oauthIntent.userId,
  organizationId: oauthIntent.organizationId,
  installationId: oauthIntent.installationId,
};

const StandingSchema = Schema.Struct({
  flow: FlowSchema,
  provider: ProviderSchema,
  stateHash: Schema.String,
  now: Schema.Date,
});

const standing = (key: typeof StandingSchema.Type) =>
  and(
    eq(oauthIntent.stateHash, key.stateHash),
    eq(oauthIntent.flow, key.flow),
    key.provider === null ? isNull(oauthIntent.provider) : eq(oauthIntent.provider, key.provider),
    gt(oauthIntent.expiresAt, key.now),
  );

export const deleteLapsedIntents = SqlSchema.void({
  Request: Schema.Struct({ flow: FlowSchema, userId: Schema.String, now: Schema.Date }),
  execute: ({ flow, userId, now }) =>
    Database.use((db) =>
      db
        .delete(oauthIntent)
        .where(
          and(
            eq(oauthIntent.userId, userId),
            eq(oauthIntent.flow, flow),
            lte(oauthIntent.expiresAt, now),
          ),
        ),
    ),
});

const deleteExpired = SqlSchema.findAll({
  Request: Schema.Date,
  Result: Schema.Struct({ id: Schema.String }),
  execute: (before) =>
    Database.use((db) =>
      db
        .delete(oauthIntent)
        .where(lt(oauthIntent.expiresAt, before))
        .returning({ id: oauthIntent.id }),
    ),
});

const insertStateIntent = SqlSchema.void({
  Request: Schema.Struct({
    flow: FlowSchema,
    stateHash: Schema.String,
    userId: Schema.String,
    organizationId: Schema.NullOr(Schema.String),
    provider: ProviderSchema,
    expiresAt: Schema.Date,
    createdAt: Schema.Date,
  }),
  execute: (row) => Database.use((db) => db.insert(oauthIntent).values(row)),
});

const findStanding = SqlSchema.findOneOption({
  Request: StandingSchema,
  Result: StateIntentSchema,
  execute: (key) =>
    Database.use((db) => db.select(STATE_INTENT_COLUMNS).from(oauthIntent).where(standing(key))),
});

const deleteStanding = SqlSchema.findOneOption({
  Request: StandingSchema,
  Result: StateIntentSchema,
  execute: (key) =>
    Database.use((db) =>
      db.delete(oauthIntent).where(standing(key)).returning(STATE_INTENT_COLUMNS),
    ),
});

const updateInstallation = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...StandingSchema.fields, installationId: Schema.Number }),
  Result: StateIntentSchema,
  execute: ({ installationId, ...key }) =>
    Database.use((db) =>
      db
        .update(oauthIntent)
        .set({ installationId })
        .where(standing(key))
        .returning(STATE_INTENT_COLUMNS),
    ),
});

export const ownerStillMember = (db: DatabaseClient) =>
  exists(
    db
      .select({ id: member.id })
      .from(member)
      .where(
        and(
          eq(member.userId, oauthIntent.userId),
          eq(member.organizationId, oauthIntent.organizationId),
        ),
      ),
  );

function stateHashOf(state: string): string {
  return createHash("sha256").update(state).digest("hex");
}

const standingKey = ({ flow, provider, state }: StateIntentToFind) =>
  Effect.map(DateTime.nowAsDate, (now) => ({
    flow,
    provider,
    stateHash: stateHashOf(state),
    now,
  }));

export function openStateIntent(intent: StateIntentToOpen): TaskStoreEffect<string> {
  const { lifetime, ...row } = intent;

  return Effect.gen(function* () {
    const state = randomBytes(STATE_BYTES).toString("base64url");
    const now = yield* DateTime.now;
    const createdAt = DateTime.toDateUtc(now);
    yield* deleteLapsedIntents({ flow: row.flow, userId: row.userId, now: createdAt });
    yield* insertStateIntent({
      ...row,
      stateHash: stateHashOf(state),
      expiresAt: DateTime.toDateUtc(DateTime.addDuration(now, lifetime)),
      createdAt,
    });

    return state;
  });
}

export function readStateIntent(
  asked: StateIntentToFind,
): TaskStoreEffect<Option.Option<StateIntent>> {
  return Effect.flatMap(standingKey(asked), findStanding);
}

export function spendStateIntent(
  asked: StateIntentToFind,
): TaskStoreEffect<Option.Option<StateIntent>> {
  return Effect.flatMap(standingKey(asked), deleteStanding);
}

export function recordIntentInstallation(
  asked: StateIntentToFind,
  installationId: number,
): TaskStoreEffect<Option.Option<StateIntent>> {
  return Effect.flatMap(standingKey(asked), (key) =>
    updateInstallation({ ...key, installationId }),
  );
}

export function purgeExpiredIntents(now: number): TaskStoreEffect<number> {
  return Effect.map(
    deleteExpired(new Date(now - Duration.toMillis(EXPIRED_KEEP))),
    (rows) => rows.length,
  );
}
