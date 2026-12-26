import {
  PLAN_LOGIN,
  PLAN_LOGIN_KINDS,
  type PlanLoginKind,
  type PlanLoginSettled,
} from "@repo/features/provider-key-wire";
import { and, eq, isNull, ne, or } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices } from "../core/query.js";
import { findRowOption, type RowOf } from "../core/rows.js";
import { accountPlanLogin } from "../schemas/account-provider-key.js";
import type { TaskStoreEffect, TaskStoreFailure } from "./task-store.js";

export interface PlanLoginOwner {
  readonly userId: string;
  readonly loginId: string;
  readonly kind: PlanLoginKind;
}

const LOGIN_LOCK = 53;

const SettledSchema = Schema.Literals([
  PLAN_LOGIN.CONNECTED,
  PLAN_LOGIN.EXPIRED,
  PLAN_LOGIN.REFUSED,
]);

const KindSchema = Schema.Literals(PLAN_LOGIN_KINDS);

const OwnerSchema = Schema.Struct({
  userId: Schema.String,
  loginId: Schema.String,
  kind: KindSchema,
});

export type PlanLoginRow = RowOf<typeof readLogin>;

const ownLogin = (owner: PlanLoginOwner) =>
  and(
    eq(accountPlanLogin.userId, owner.userId),
    eq(accountPlanLogin.loginId, owner.loginId),
    eq(accountPlanLogin.kind, owner.kind),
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
      db.insert(accountPlanLogin).values({
        loginId: write.loginId,
        kind: write.kind,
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
        .delete(accountPlanLogin)
        .where(
          and(
            eq(accountPlanLogin.userId, owner.userId),
            eq(accountPlanLogin.organizationId, owner.workspaceId),
            eq(accountPlanLogin.kind, owner.kind),
            ne(accountPlanLogin.loginId, owner.loginId),
          ),
        )
        .returning({ sandboxName: accountPlanLogin.sandboxName }),
    ),
});

const loginColumns = {
  organizationId: accountPlanLogin.organizationId,
  sandboxName: accountPlanLogin.sandboxName,
  adds: accountPlanLogin.adds,
  replaces: accountPlanLogin.replaces,
  commandId: accountPlanLogin.commandId,
  codeSentAt: accountPlanLogin.codeSentAt,
  outcome: accountPlanLogin.outcome,
  expiresAt: accountPlanLogin.expiresAt,
};

const readLogin = findRowOption({
  Request: OwnerSchema,
  execute: (owner) =>
    Database.use((db) => db.select(loginColumns).from(accountPlanLogin).where(ownLogin(owner))),
});

const lockLogin = findRowOption({
  Request: OwnerSchema,
  execute: (owner) =>
    Database.use((db) =>
      db.select(loginColumns).from(accountPlanLogin).where(ownLogin(owner)).for("update"),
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
        .update(accountPlanLogin)
        .set({ commandId, sandboxName })
        .where(and(ownLogin(owner), isNull(accountPlanLogin.outcome)))
        .returning({ loginId: accountPlanLogin.loginId }),
    ),
});

const claimCode = SqlSchema.findAll({
  Request: Schema.Struct({ ...OwnerSchema.fields, now: Schema.Date }),
  Result: Schema.Struct({ loginId: Schema.String }),
  execute: ({ now, ...owner }) =>
    Database.use((db) =>
      db
        .update(accountPlanLogin)
        .set({ codeSentAt: now })
        .where(
          and(
            ownLogin(owner),
            isNull(accountPlanLogin.codeSentAt),
            isNull(accountPlanLogin.outcome),
          ),
        )
        .returning({ loginId: accountPlanLogin.loginId }),
    ),
});

const settleLogin = SqlSchema.findAll({
  Request: Schema.Struct({ ...OwnerSchema.fields, outcome: SettledSchema }),
  Result: Schema.Struct({ loginId: Schema.String }),
  execute: ({ outcome, ...owner }) =>
    Database.use((db) =>
      db
        .update(accountPlanLogin)
        .set({ outcome })
        .where(and(ownLogin(owner), isNull(accountPlanLogin.outcome)))
        .returning({ loginId: accountPlanLogin.loginId }),
    ),
});

const deleteAll = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, workspaceId: Schema.String, kind: KindSchema }),
  Result: Schema.Struct({ sandboxName: Schema.String }),
  execute: ({ userId, workspaceId, kind }) =>
    Database.use((db) =>
      db
        .delete(accountPlanLogin)
        .where(
          and(
            eq(accountPlanLogin.userId, userId),
            eq(accountPlanLogin.organizationId, workspaceId),
            eq(accountPlanLogin.kind, kind),
          ),
        )
        .returning({ sandboxName: accountPlanLogin.sandboxName }),
    ),
});

const deleteLandingOn = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    workspaceId: Schema.String,
    kind: KindSchema,
    subscriptionId: Schema.String,
  }),
  Result: Schema.Struct({ sandboxName: Schema.String }),
  execute: ({ userId, workspaceId, kind, subscriptionId }) =>
    Database.use((db) =>
      db
        .delete(accountPlanLogin)
        .where(
          and(
            eq(accountPlanLogin.userId, userId),
            eq(accountPlanLogin.organizationId, workspaceId),
            eq(accountPlanLogin.kind, kind),
            or(
              eq(accountPlanLogin.replaces, subscriptionId),
              and(eq(accountPlanLogin.adds, false), isNull(accountPlanLogin.replaces)),
            ),
          ),
        )
        .returning({ sandboxName: accountPlanLogin.sandboxName }),
    ),
});

const deleteLogin = SqlSchema.findAll({
  Request: OwnerSchema,
  Result: Schema.Struct({ sandboxName: Schema.String }),
  execute: (owner) =>
    Database.use((db) =>
      db
        .delete(accountPlanLogin)
        .where(ownLogin(owner))
        .returning({ sandboxName: accountPlanLogin.sandboxName }),
    ),
});

export interface PlanLoginLanding {
  readonly add?: boolean;
  readonly subscriptionId?: string;
}

export function beginPlanLogin(
  owner: PlanLoginOwner,
  workspaceId: string,
  sandboxName: string,
  landing: PlanLoginLanding,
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

export function readPlanLogin(owner: PlanLoginOwner): TaskStoreEffect<Option.Option<PlanLoginRow>> {
  return readLogin(owner);
}

export function withPlanLoginLocked<A, E>(
  owner: PlanLoginOwner,
  body: (row: Option.Option<PlanLoginRow>) => Effect.Effect<A, E, DatabaseServices>,
): Effect.Effect<A, E | TaskStoreFailure, DatabaseServices> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(Effect.flatMap(lockLogin(owner), body)),
  );
}

export function recordPlanLoginCommand(
  owner: PlanLoginOwner,
  sandboxName: string,
  commandId: string,
): TaskStoreEffect<boolean> {
  return Effect.map(writeCommand({ ...owner, commandId, sandboxName }), (rows) => rows.length > 0);
}

export function claimPlanLoginCode(owner: PlanLoginOwner, now: Date): TaskStoreEffect<boolean> {
  return Effect.map(claimCode({ ...owner, now }), (rows) => rows.length > 0);
}

export function settlePlanLogin(
  owner: PlanLoginOwner,
  outcome: PlanLoginSettled,
): TaskStoreEffect<boolean> {
  return Effect.map(settleLogin({ ...owner, outcome }), (rows) => rows.length > 0);
}

export function dropPlanLogin(owner: PlanLoginOwner): TaskStoreEffect<Option.Option<string>> {
  return Effect.map(deleteLogin(owner), (rows) =>
    Option.fromUndefinedOr(rows[0]).pipe(Option.map((row) => row.sandboxName)),
  );
}

export function dropPlanLogins(
  userId: string,
  workspaceId: string,
  kind: PlanLoginKind,
  subscriptionId?: string,
): TaskStoreEffect<readonly string[]> {
  const deleted =
    subscriptionId === undefined
      ? deleteAll({ userId, workspaceId, kind })
      : deleteLandingOn({ userId, workspaceId, kind, subscriptionId });

  return Effect.map(deleted, (rows) => rows.map((row) => row.sandboxName));
}
