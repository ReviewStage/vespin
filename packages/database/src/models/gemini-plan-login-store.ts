import { GEMINI_PLAN_LOGIN, type GeminiPlanLoginSettled } from "@repo/features/provider-key-wire";
import { and, eq, isNull, ne, or, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices } from "../core/query.js";
import { findRowOption, type RowOf } from "../core/rows.js";
import { OAUTH_INTENT_FLOW } from "../oauth-intent-vocabulary.js";
import { accountProviderKey } from "../schemas/account-provider-key.js";
import { oauthIntent } from "../schemas/oauth-intent.js";
import { adoptGeminiPlanLogins } from "./oauth-intent-adoption.js";
import { ownerStillMember } from "./oauth-intent-store.js";
import type { TaskStoreEffect, TaskStoreFailure } from "./task-store.js";

export interface GeminiPlanLoginOwner {
  readonly userId: string;
  readonly loginId: string;
}

const LOGIN_LOCK = 53;

const SettledSchema = Schema.Literals([
  GEMINI_PLAN_LOGIN.CONNECTED,
  GEMINI_PLAN_LOGIN.EXPIRED,
  GEMINI_PLAN_LOGIN.REFUSED,
]);

const OwnerSchema = Schema.Struct({ userId: Schema.String, loginId: Schema.String });

export type GeminiPlanLoginRow = RowOf<typeof readLogin>;

const ownLogin = (owner: GeminiPlanLoginOwner) =>
  and(
    eq(oauthIntent.flow, OAUTH_INTENT_FLOW.GEMINI_PLAN),
    eq(oauthIntent.userId, owner.userId),
    sql`${oauthIntent.id}::text = ${owner.loginId}`,
  );

const inWorkspace = (userId: string, workspaceId: string) =>
  and(
    eq(oauthIntent.flow, OAUTH_INTENT_FLOW.GEMINI_PLAN),
    eq(oauthIntent.userId, userId),
    eq(oauthIntent.organizationId, workspaceId),
  );

const SandboxRowSchema = Schema.Struct({ sandboxName: Schema.String });

const insertLogin = SqlSchema.void({
  Request: Schema.Struct({
    ...OwnerSchema.fields,
    workspaceId: Schema.String,
    sandboxName: Schema.String,
    adds: Schema.Boolean,
    replaces: Schema.NullOr(Schema.String),
    expiresAt: Schema.Date,
    now: Schema.Date,
  }),
  execute: (write) =>
    Database.use((db) =>
      db.insert(oauthIntent).values({
        id: write.loginId,
        flow: OAUTH_INTENT_FLOW.GEMINI_PLAN,
        organizationId: write.workspaceId,
        userId: write.userId,
        sandboxName: write.sandboxName,
        adds: write.adds || write.replaces !== null,
        replacesKeyId: sql`(${db
          .select({ id: accountProviderKey.id })
          .from(accountProviderKey)
          .where(
            and(
              sql`${accountProviderKey.id} = ${write.replaces}`,
              eq(accountProviderKey.userId, write.userId),
              eq(accountProviderKey.organizationId, write.workspaceId),
            ),
          )})`,
        expiresAt: write.expiresAt,
        createdAt: write.now,
      }),
    ),
});

const deleteOthers = SqlSchema.findAll({
  Request: Schema.Struct({ ...OwnerSchema.fields, workspaceId: Schema.String }),
  Result: SandboxRowSchema,
  execute: (owner) =>
    Database.use((db) =>
      db
        .delete(oauthIntent)
        .where(and(inWorkspace(owner.userId, owner.workspaceId), ne(oauthIntent.id, owner.loginId)))
        .returning({ sandboxName: oauthIntent.sandboxName }),
    ),
});

const loginColumns = {
  organizationId: oauthIntent.organizationId,
  sandboxName: oauthIntent.sandboxName,
  adds: oauthIntent.adds,
  replaces: oauthIntent.replacesKeyId,
  commandId: oauthIntent.commandId,
  codeSentAt: oauthIntent.codeSentAt,
  outcome: oauthIntent.outcome,
  expiresAt: oauthIntent.expiresAt,
};

const LOGIN_DECODE = { organizationId: Schema.String, sandboxName: Schema.String };

const readLogin = findRowOption({
  Request: OwnerSchema,
  decode: LOGIN_DECODE,
  execute: (owner) =>
    Database.use((db) =>
      db
        .select(loginColumns)
        .from(oauthIntent)
        .where(and(ownLogin(owner), ownerStillMember(db))),
    ),
});

const lockLogin = findRowOption({
  Request: OwnerSchema,
  decode: LOGIN_DECODE,
  execute: (owner) =>
    Database.use((db) =>
      db
        .select(loginColumns)
        .from(oauthIntent)
        .where(and(ownLogin(owner), ownerStillMember(db)))
        .for("update"),
    ),
});

const writeSandbox = SqlSchema.findAll({
  Request: Schema.Struct({ ...OwnerSchema.fields, sandboxName: Schema.String }),
  Result: Schema.Struct({ loginId: Schema.String }),
  execute: ({ sandboxName, ...owner }) =>
    Database.use((db) =>
      db
        .update(oauthIntent)
        .set({ sandboxName })
        .where(and(ownLogin(owner), isNull(oauthIntent.outcome), ownerStillMember(db)))
        .returning({ loginId: oauthIntent.id }),
    ),
});

const writeCommand = SqlSchema.findAll({
  Request: Schema.Struct({
    ...OwnerSchema.fields,
    commandId: Schema.String,
    sandboxName: Schema.String,
  }),
  Result: Schema.Struct({ loginId: Schema.String }),
  execute: ({ commandId, sandboxName, ...owner }) =>
    Database.use((db) =>
      db
        .update(oauthIntent)
        .set({ commandId, sandboxName })
        .where(and(ownLogin(owner), isNull(oauthIntent.outcome), ownerStillMember(db)))
        .returning({ loginId: oauthIntent.id }),
    ),
});

const claimCode = SqlSchema.findAll({
  Request: Schema.Struct({ ...OwnerSchema.fields, now: Schema.Date }),
  Result: Schema.Struct({ loginId: Schema.String }),
  execute: ({ now, ...owner }) =>
    Database.use((db) =>
      db
        .update(oauthIntent)
        .set({ codeSentAt: now })
        .where(
          and(
            ownLogin(owner),
            isNull(oauthIntent.codeSentAt),
            isNull(oauthIntent.outcome),
            ownerStillMember(db),
          ),
        )
        .returning({ loginId: oauthIntent.id }),
    ),
});

const settleLogin = SqlSchema.findAll({
  Request: Schema.Struct({ ...OwnerSchema.fields, outcome: SettledSchema }),
  Result: Schema.Struct({ loginId: Schema.String }),
  execute: ({ outcome, ...owner }) =>
    Database.use((db) =>
      db
        .update(oauthIntent)
        .set({ outcome })
        .where(and(ownLogin(owner), isNull(oauthIntent.outcome)))
        .returning({ loginId: oauthIntent.id }),
    ),
});

const deleteAll = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, workspaceId: Schema.String }),
  Result: SandboxRowSchema,
  execute: ({ userId, workspaceId }) =>
    Database.use((db) =>
      db
        .delete(oauthIntent)
        .where(inWorkspace(userId, workspaceId))
        .returning({ sandboxName: oauthIntent.sandboxName }),
    ),
});

const deleteLandingOn = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    workspaceId: Schema.String,
    subscriptionId: Schema.String,
  }),
  Result: SandboxRowSchema,
  execute: ({ userId, workspaceId, subscriptionId }) =>
    Database.use((db) =>
      db
        .delete(oauthIntent)
        .where(
          and(
            inWorkspace(userId, workspaceId),
            or(
              eq(oauthIntent.replacesKeyId, subscriptionId),
              and(eq(oauthIntent.adds, false), isNull(oauthIntent.replacesKeyId)),
            ),
          ),
        )
        .returning({ sandboxName: oauthIntent.sandboxName }),
    ),
});

const deleteLogin = SqlSchema.findAll({
  Request: OwnerSchema,
  Result: SandboxRowSchema,
  execute: (owner) =>
    Database.use((db) =>
      db
        .delete(oauthIntent)
        .where(ownLogin(owner))
        .returning({ sandboxName: oauthIntent.sandboxName }),
    ),
});

export interface GeminiPlanLanding {
  readonly add?: boolean;
  readonly subscriptionId?: string;
}

export function beginGeminiPlanLogin(
  owner: GeminiPlanLoginOwner,
  workspaceId: string,
  sandboxName: string,
  landing: GeminiPlanLanding,
  expiresAt: Date,
  now: Date,
): TaskStoreEffect<readonly string[]> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        yield* client`select pg_advisory_xact_lock(hashtextextended(${owner.userId}, ${LOGIN_LOCK}))`;
        yield* adoptGeminiPlanLogins({ userId: owner.userId, workspaceId });
        yield* insertLogin({
          ...owner,
          workspaceId,
          sandboxName,
          adds: landing.add === true,
          replaces: landing.subscriptionId ?? null,
          expiresAt,
          now,
        });
        const dropped = yield* deleteOthers({ ...owner, workspaceId });

        return dropped.map((row) => row.sandboxName);
      }),
    ),
  );
}

export function readGeminiPlanLogin(
  owner: GeminiPlanLoginOwner,
): TaskStoreEffect<Option.Option<GeminiPlanLoginRow>> {
  return Effect.andThen(adoptGeminiPlanLogins(owner), readLogin(owner));
}

export function withGeminiPlanLoginLocked<A, E>(
  owner: GeminiPlanLoginOwner,
  body: (row: Option.Option<GeminiPlanLoginRow>) => Effect.Effect<A, E, DatabaseServices>,
): Effect.Effect<A, E | TaskStoreFailure, DatabaseServices> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.flatMap(Effect.andThen(adoptGeminiPlanLogins(owner), lockLogin(owner)), body),
    ),
  );
}

export function recordGeminiPlanLoginSandbox(
  owner: GeminiPlanLoginOwner,
  sandboxName: string,
): TaskStoreEffect<boolean> {
  return Effect.map(writeSandbox({ ...owner, sandboxName }), (rows) => rows.length > 0);
}

export function recordGeminiPlanLoginCommand(
  owner: GeminiPlanLoginOwner,
  sandboxName: string,
  commandId: string,
): TaskStoreEffect<boolean> {
  return Effect.map(writeCommand({ ...owner, commandId, sandboxName }), (rows) => rows.length > 0);
}

export function claimGeminiPlanLoginCode(
  owner: GeminiPlanLoginOwner,
  now: Date,
): TaskStoreEffect<boolean> {
  return Effect.map(claimCode({ ...owner, now }), (rows) => rows.length > 0);
}

export function settleGeminiPlanLogin(
  owner: GeminiPlanLoginOwner,
  outcome: GeminiPlanLoginSettled,
): TaskStoreEffect<boolean> {
  return Effect.map(settleLogin({ ...owner, outcome }), (rows) => rows.length > 0);
}

export function dropGeminiPlanLogin(
  owner: GeminiPlanLoginOwner,
): TaskStoreEffect<Option.Option<string>> {
  return Effect.map(Effect.andThen(adoptGeminiPlanLogins(owner), deleteLogin(owner)), (rows) =>
    Option.fromUndefinedOr(rows[0]).pipe(Option.map((row) => row.sandboxName)),
  );
}

export function dropGeminiPlanLogins(
  userId: string,
  workspaceId: string,
  subscriptionId?: string,
): TaskStoreEffect<readonly string[]> {
  const deleted =
    subscriptionId === undefined
      ? deleteAll({ userId, workspaceId })
      : deleteLandingOn({ userId, workspaceId, subscriptionId });

  const dropped = Effect.andThen(adoptGeminiPlanLogins({ userId, workspaceId }), deleted);

  return Effect.map(dropped, (rows) => rows.map((row) => row.sandboxName));
}
