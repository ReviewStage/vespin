import { GEMINI_PLAN_LOGIN, type GeminiPlanLoginSettled } from "@repo/features/provider-key-wire";
import { and, eq, isNull, ne, or } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices } from "../core/query.js";
import { findRowOption, type RowOf } from "../core/rows.js";
import { accountGeminiPlanLogin } from "../schemas/account-provider-key.js";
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
    eq(accountGeminiPlanLogin.userId, owner.userId),
    eq(accountGeminiPlanLogin.loginId, owner.loginId),
  );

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
      db.insert(accountGeminiPlanLogin).values({
        loginId: write.loginId,
        organizationId: write.workspaceId,
        userId: write.userId,
        sandboxName: write.sandboxName,
        adds: write.adds,
        replaces: write.replaces,
        commandId: null,
        codeSentAt: null,
        outcome: null,
        expiresAt: write.expiresAt,
        createdAt: write.now,
      }),
    ),
});

const deleteOthers = SqlSchema.findAll({
  Request: Schema.Struct({ ...OwnerSchema.fields, workspaceId: Schema.String }),
  Result: Schema.Struct({ sandboxName: Schema.String }),
  execute: (owner) =>
    Database.use((db) =>
      db
        .delete(accountGeminiPlanLogin)
        .where(
          and(
            eq(accountGeminiPlanLogin.userId, owner.userId),
            eq(accountGeminiPlanLogin.organizationId, owner.workspaceId),
            ne(accountGeminiPlanLogin.loginId, owner.loginId),
          ),
        )
        .returning({ sandboxName: accountGeminiPlanLogin.sandboxName }),
    ),
});

const loginColumns = {
  organizationId: accountGeminiPlanLogin.organizationId,
  sandboxName: accountGeminiPlanLogin.sandboxName,
  adds: accountGeminiPlanLogin.adds,
  replaces: accountGeminiPlanLogin.replaces,
  commandId: accountGeminiPlanLogin.commandId,
  codeSentAt: accountGeminiPlanLogin.codeSentAt,
  outcome: accountGeminiPlanLogin.outcome,
  expiresAt: accountGeminiPlanLogin.expiresAt,
};

const readLogin = findRowOption({
  Request: OwnerSchema,
  execute: (owner) =>
    Database.use((db) =>
      db.select(loginColumns).from(accountGeminiPlanLogin).where(ownLogin(owner)),
    ),
});

const lockLogin = findRowOption({
  Request: OwnerSchema,
  execute: (owner) =>
    Database.use((db) =>
      db.select(loginColumns).from(accountGeminiPlanLogin).where(ownLogin(owner)).for("update"),
    ),
});

const writeSandbox = SqlSchema.findAll({
  Request: Schema.Struct({ ...OwnerSchema.fields, sandboxName: Schema.String }),
  Result: Schema.Struct({ loginId: Schema.String }),
  execute: ({ sandboxName, ...owner }) =>
    Database.use((db) =>
      db
        .update(accountGeminiPlanLogin)
        .set({ sandboxName })
        .where(and(ownLogin(owner), isNull(accountGeminiPlanLogin.outcome)))
        .returning({ loginId: accountGeminiPlanLogin.loginId }),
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
        .update(accountGeminiPlanLogin)
        .set({ commandId, sandboxName })
        .where(and(ownLogin(owner), isNull(accountGeminiPlanLogin.outcome)))
        .returning({ loginId: accountGeminiPlanLogin.loginId }),
    ),
});

const claimCode = SqlSchema.findAll({
  Request: Schema.Struct({ ...OwnerSchema.fields, now: Schema.Date }),
  Result: Schema.Struct({ loginId: Schema.String }),
  execute: ({ now, ...owner }) =>
    Database.use((db) =>
      db
        .update(accountGeminiPlanLogin)
        .set({ codeSentAt: now })
        .where(
          and(
            ownLogin(owner),
            isNull(accountGeminiPlanLogin.codeSentAt),
            isNull(accountGeminiPlanLogin.outcome),
          ),
        )
        .returning({ loginId: accountGeminiPlanLogin.loginId }),
    ),
});

const settleLogin = SqlSchema.findAll({
  Request: Schema.Struct({ ...OwnerSchema.fields, outcome: SettledSchema }),
  Result: Schema.Struct({ loginId: Schema.String }),
  execute: ({ outcome, ...owner }) =>
    Database.use((db) =>
      db
        .update(accountGeminiPlanLogin)
        .set({ outcome })
        .where(and(ownLogin(owner), isNull(accountGeminiPlanLogin.outcome)))
        .returning({ loginId: accountGeminiPlanLogin.loginId }),
    ),
});

const deleteAll = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, workspaceId: Schema.String }),
  Result: Schema.Struct({ sandboxName: Schema.String }),
  execute: ({ userId, workspaceId }) =>
    Database.use((db) =>
      db
        .delete(accountGeminiPlanLogin)
        .where(
          and(
            eq(accountGeminiPlanLogin.userId, userId),
            eq(accountGeminiPlanLogin.organizationId, workspaceId),
          ),
        )
        .returning({ sandboxName: accountGeminiPlanLogin.sandboxName }),
    ),
});

const deleteLandingOn = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    workspaceId: Schema.String,
    subscriptionId: Schema.String,
  }),
  Result: Schema.Struct({ sandboxName: Schema.String }),
  execute: ({ userId, workspaceId, subscriptionId }) =>
    Database.use((db) =>
      db
        .delete(accountGeminiPlanLogin)
        .where(
          and(
            eq(accountGeminiPlanLogin.userId, userId),
            eq(accountGeminiPlanLogin.organizationId, workspaceId),
            or(
              eq(accountGeminiPlanLogin.replaces, subscriptionId),
              and(eq(accountGeminiPlanLogin.adds, false), isNull(accountGeminiPlanLogin.replaces)),
            ),
          ),
        )
        .returning({ sandboxName: accountGeminiPlanLogin.sandboxName }),
    ),
});

const deleteLogin = SqlSchema.findAll({
  Request: OwnerSchema,
  Result: Schema.Struct({ sandboxName: Schema.String }),
  execute: (owner) =>
    Database.use((db) =>
      db
        .delete(accountGeminiPlanLogin)
        .where(ownLogin(owner))
        .returning({ sandboxName: accountGeminiPlanLogin.sandboxName }),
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
  return readLogin(owner);
}

export function withGeminiPlanLoginLocked<A, E>(
  owner: GeminiPlanLoginOwner,
  body: (row: Option.Option<GeminiPlanLoginRow>) => Effect.Effect<A, E, DatabaseServices>,
): Effect.Effect<A, E | TaskStoreFailure, DatabaseServices> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(Effect.flatMap(lockLogin(owner), body)),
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
  return Effect.map(deleteLogin(owner), (rows) =>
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

  return Effect.map(deleted, (rows) => rows.map((row) => row.sandboxName));
}
