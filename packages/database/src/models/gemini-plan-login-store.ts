import { GEMINI_PLAN_LOGIN, type GeminiPlanLoginSettled } from "@repo/features/provider-key-wire";
import { and, eq, isNull, ne, or } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices } from "../core/query.js";
import { accountGeminiPlanLogin } from "../schemas/account-provider-key.js";
import { InstantColumnSchema } from "./columns.js";
import type { TaskStoreEffect, TaskStoreFailure } from "./task-store.js";

/**
 * gemini-plan-login-store.ts -- an account's pending connection of a Google AI plan through `agy`'s own login in a sandbox of its own: begun, checked under its row's lock, moved on, settled, and dropped.
 *
 * An account holds one pending login: a start drops every other the
 * account holds and answers their sandboxes, for the caller to delete. Every
 * read and write names the account and the login together, so no account
 * reaches another's login. A check runs under the row's lock
 * (`withGeminiPlanLoginLocked`), so two polls at once run one after the
 * other and the second reads how the first settled it. A settled login
 * keeps its outcome, so a poll after the one that settled it answers the
 * same. The row holds no secret: the code goes to `agy` alone and what `agy`
 * writes is sealed onto the account's plan, never here. Every function is
 * an effect over the ambient `SqlClient`.
 */

/** One login of one account, as every read and write names it. */
export interface GeminiPlanLoginOwner {
  readonly userId: string;
  readonly loginId: string;
}

/** The key an account's login lock is taken under beside its id, apart from every other lock an id is hashed for. */
const LOGIN_LOCK = 53;

const SettledSchema = Schema.Literals([
  GEMINI_PLAN_LOGIN.CONNECTED,
  GEMINI_PLAN_LOGIN.EXPIRED,
  GEMINI_PLAN_LOGIN.REFUSED,
]);

const OwnerSchema = Schema.Struct({ userId: Schema.String, loginId: Schema.String });

const LoginRowSchema = Schema.Struct({
  sandboxName: Schema.String,
  adds: Schema.Boolean,
  replaces: Schema.NullOr(Schema.String),
  commandId: Schema.NullOr(Schema.String),
  codeSentAt: Schema.NullOr(InstantColumnSchema),
  outcome: Schema.NullOr(SettledSchema),
  expiresAt: InstantColumnSchema,
});

/** A pending login as its row holds it: where it runs, where its plan lands, whether its code went to `agy`, how it settled, and when it lapses. */
export type GeminiPlanLoginRow = typeof LoginRowSchema.Type;

/** The account's login of this id, where it is still the account's one. */
const ownLogin = (owner: GeminiPlanLoginOwner) =>
  and(
    eq(accountGeminiPlanLogin.userId, owner.userId),
    eq(accountGeminiPlanLogin.loginId, owner.loginId),
  );

const insertLogin = SqlSchema.void({
  Request: Schema.Struct({
    ...OwnerSchema.fields,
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
  Request: OwnerSchema,
  Result: Schema.Struct({ sandboxName: Schema.String }),
  execute: (owner) =>
    Database.use((db) =>
      db
        .delete(accountGeminiPlanLogin)
        .where(
          and(
            eq(accountGeminiPlanLogin.userId, owner.userId),
            ne(accountGeminiPlanLogin.loginId, owner.loginId),
          ),
        )
        .returning({ sandboxName: accountGeminiPlanLogin.sandboxName }),
    ),
});

const lockLogin = SqlSchema.findAll({
  Request: OwnerSchema,
  Result: LoginRowSchema,
  execute: (owner) =>
    Database.use((db) =>
      db
        .select({
          sandboxName: accountGeminiPlanLogin.sandboxName,
          adds: accountGeminiPlanLogin.adds,
          replaces: accountGeminiPlanLogin.replaces,
          commandId: accountGeminiPlanLogin.commandId,
          codeSentAt: accountGeminiPlanLogin.codeSentAt,
          outcome: accountGeminiPlanLogin.outcome,
          expiresAt: accountGeminiPlanLogin.expiresAt,
        })
        .from(accountGeminiPlanLogin)
        .where(ownLogin(owner))
        .for("update"),
    ),
});

const writeCommand = SqlSchema.findAll({
  Request: Schema.Struct({ ...OwnerSchema.fields, commandId: Schema.String }),
  Result: Schema.Struct({ loginId: Schema.String }),
  execute: ({ commandId, ...owner }) =>
    Database.use((db) =>
      db
        .update(accountGeminiPlanLogin)
        .set({ commandId })
        .where(and(ownLogin(owner), isNull(accountGeminiPlanLogin.outcome)))
        .returning({ loginId: accountGeminiPlanLogin.loginId }),
    ),
});

const writeCodeSent = SqlSchema.void({
  Request: Schema.Struct({ ...OwnerSchema.fields, now: Schema.Date }),
  execute: ({ now, ...owner }) =>
    Database.use((db) =>
      db.update(accountGeminiPlanLogin).set({ codeSentAt: now }).where(ownLogin(owner)),
    ),
});

const settleLogin = SqlSchema.void({
  Request: Schema.Struct({ ...OwnerSchema.fields, outcome: SettledSchema }),
  execute: ({ outcome, ...owner }) =>
    Database.use((db) =>
      db
        .update(accountGeminiPlanLogin)
        .set({ outcome })
        .where(and(ownLogin(owner), isNull(accountGeminiPlanLogin.outcome))),
    ),
});

const deleteAll = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String }),
  Result: Schema.Struct({ sandboxName: Schema.String }),
  execute: ({ userId }) =>
    Database.use((db) =>
      db
        .delete(accountGeminiPlanLogin)
        .where(eq(accountGeminiPlanLogin.userId, userId))
        .returning({ sandboxName: accountGeminiPlanLogin.sandboxName }),
    ),
});

const deleteLandingOn = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, subscriptionId: Schema.String }),
  Result: Schema.Struct({ sandboxName: Schema.String }),
  execute: ({ userId, subscriptionId }) =>
    Database.use((db) =>
      db
        .delete(accountGeminiPlanLogin)
        .where(
          and(
            eq(accountGeminiPlanLogin.userId, userId),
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

/** Where the plan a login connects lands: added at the bottom of the account's order, in place of the plan of this id, or, naming neither, in place of its first. */
export interface GeminiPlanLanding {
  readonly add?: boolean;
  readonly subscriptionId?: string;
}

/**
 * Keeps the account's new pending login, run in the sandbox named, its plan
 * to land where `landing` says, and
 * drops every other login the account held, answering their sandboxes for
 * the caller to delete. Note that the two run in one transaction under the
 * account's own lock, because two starts at once would each drop the
 * other's row and leave neither login standing.
 */
export function beginGeminiPlanLogin(
  owner: GeminiPlanLoginOwner,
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
          sandboxName,
          adds: landing.add === true,
          replaces: landing.subscriptionId ?? null,
          expiresAt,
          now,
        });
        const dropped = yield* deleteOthers(owner);

        return dropped.map((row) => row.sandboxName);
      }),
    ),
  );
}

/**
 * Runs `body` on the account's login of this id, or on none where it holds
 * none by that id, in one transaction with its row locked, so two checks of
 * one login run one after the other and the second reads how the first
 * moved it on.
 */
export function withGeminiPlanLoginLocked<A, E, R>(
  owner: GeminiPlanLoginOwner,
  body: (row: Option.Option<GeminiPlanLoginRow>) => Effect.Effect<A, E, R>,
): Effect.Effect<A, E | TaskStoreFailure, R | DatabaseServices> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.flatMap(lockLogin(owner), (rows) => body(Option.fromNullishOr(rows[0]))),
    ),
  );
}

/** Records `agy`'s login command for the account's login of this id, once it started in its sandbox; false where the login no longer stands pending, as a later start or a cancel dropped it or it settled meanwhile. */
export function recordGeminiPlanLoginCommand(
  owner: GeminiPlanLoginOwner,
  commandId: string,
): TaskStoreEffect<boolean> {
  return Effect.map(writeCommand({ ...owner, commandId }), (rows) => rows.length > 0);
}

/** Records that the code went to `agy` for the account's login of this id. */
export function recordGeminiPlanLoginCodeSent(
  owner: GeminiPlanLoginOwner,
  now: Date,
): TaskStoreEffect<void> {
  return writeCodeSent({ ...owner, now });
}

/** Settles the account's login of this id at `outcome`, where it is still pending: a login settled once keeps how it settled. */
export function settleGeminiPlanLogin(
  owner: GeminiPlanLoginOwner,
  outcome: GeminiPlanLoginSettled,
): TaskStoreEffect<void> {
  return settleLogin({ ...owner, outcome });
}

/** Drops the account's login of this id, answering its sandbox where it still held it. */
export function dropGeminiPlanLogin(
  owner: GeminiPlanLoginOwner,
): TaskStoreEffect<Option.Option<string>> {
  return Effect.map(deleteLogin(owner), (rows) =>
    Option.fromUndefinedOr(rows[0]).pipe(Option.map((row) => row.sandboxName)),
  );
}

/**
 * Drops the account's logins that would connect in place of the plan of
 * this id, answering their sandboxes for the caller to delete: what
 * disconnecting that plan does, so no login still standing connects it
 * again. A login that names it, and one that names no plan and adds none
 * (which replaces the first), go; one adding a plan, or reconnecting
 * another, stands. Naming no plan drops every login the account holds.
 */
export function dropGeminiPlanLogins(
  userId: string,
  subscriptionId?: string,
): TaskStoreEffect<readonly string[]> {
  const deleted =
    subscriptionId === undefined
      ? deleteAll({ userId })
      : deleteLandingOn({ userId, subscriptionId });

  return Effect.map(deleted, (rows) => rows.map((row) => row.sandboxName));
}
