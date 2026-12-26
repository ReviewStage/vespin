import { Database } from "@repo/database/core/query";
import { NumberFromBigIntColumn } from "@repo/database/models/columns";
import { account, user } from "@repo/database/schemas/auth";
import type { AdminAccountFace } from "@repo/features/admin-answer-wire";
import { ADMIN_METRICS_SCOPE, type AdminMetricsScope } from "@repo/features/admin-wire";
import { count, eq, inArray, isNull, ne, or } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { isAdminRole, USER_ROLE } from "./admin-access.js";

export const AggregateColumnSchema = Schema.Union([
  Schema.Number,
  Schema.NumberFromString,
  NumberFromBigIntColumn,
]);

export const NullableAggregateColumnSchema = Schema.NullOr(AggregateColumnSchema);

const UserRoleSchema = Schema.NullOr(Schema.Literals(Object.values(USER_ROLE)));

export const ACCOUNT_FACE_FIELDS = {
  id: Schema.String,
  name: Schema.String,
  email: Schema.String,
  image: Schema.NullOr(Schema.String),
  role: UserRoleSchema,
};

export const ACCOUNT_FACE_COLUMNS = {
  id: user.id,
  name: user.name,
  email: user.email,
  image: user.image,
  role: user.role,
};

const AccountFaceRowSchema = Schema.Struct(ACCOUNT_FACE_FIELDS);

export function accountFace(row: typeof AccountFaceRowSchema.Type): AdminAccountFace {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    image: row.image,
    admin: isAdminRole(row.role),
  };
}

const findAccountFaces = SqlSchema.findAll({
  Request: Schema.Array(Schema.String),
  Result: AccountFaceRowSchema,
  execute: (ids) =>
    Database.use((db) =>
      db
        .select(ACCOUNT_FACE_COLUMNS)
        .from(user)
        .where(inArray(user.id, [...ids])),
    ),
});

export const accountFacesById = /* @__PURE__ */ Effect.fnUntraced(function* (
  ids: readonly string[],
) {
  const rows = ids.length === 0 ? [] : yield* findAccountFaces(ids);

  return new Map(rows.map((row) => [row.id, accountFace(row)]));
});

export const CountRowSchema = Schema.Struct({ value: AggregateColumnSchema });

export const AdminMetricsScopeSchema = Schema.Literals([
  ADMIN_METRICS_SCOPE.NON_ADMINS,
  ADMIN_METRICS_SCOPE.ALL,
]);

export function keptByScope(scope: AdminMetricsScope) {
  return scope === ADMIN_METRICS_SCOPE.ALL
    ? undefined
    : or(ne(user.role, USER_ROLE.ADMIN), isNull(user.role));
}

export const countOf = Option.match({
  onNone: () => 0,
  onSome: (row: { value: number }) => row.value,
});

export const findUserTotal = SqlSchema.findOneOption({
  Request: AdminMetricsScopeSchema,
  Result: Schema.Struct({ value: AggregateColumnSchema }),
  execute: (scope) =>
    Database.use((db) => db.select({ value: count() }).from(user).where(keptByScope(scope))),
});

const SignInLinkRowSchema = Schema.Struct({
  userId: Schema.String,
  providerId: Schema.String,
});

export const findSignInLinks = SqlSchema.findAll({
  Request: AdminMetricsScopeSchema,
  Result: SignInLinkRowSchema,
  execute: (scope) =>
    Database.use((db) =>
      db
        .selectDistinct({ userId: account.userId, providerId: account.providerId })
        .from(account)
        .innerJoin(user, eq(user.id, account.userId))
        .where(keptByScope(scope)),
    ),
});
