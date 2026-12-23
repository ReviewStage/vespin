import { Database } from "@repo/database/core/query";
import { NumberFromBigIntColumn } from "@repo/database/models/columns";
import { account, user } from "@repo/database/schemas/auth";
import { ADMIN_METRICS_SCOPE, type AdminMetricsScope } from "@repo/features/admin-wire";
import { count, eq, inArray, isNull, ne, or } from "drizzle-orm";
import { Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { USER_ROLE } from "./admin-access.js";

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

export const findAccountFaces = SqlSchema.findAll({
  Request: Schema.Array(Schema.String),
  Result: Schema.Struct(ACCOUNT_FACE_FIELDS),
  execute: (ids) =>
    Database.use((db) =>
      db
        .select(ACCOUNT_FACE_COLUMNS)
        .from(user)
        .where(inArray(user.id, [...ids])),
    ),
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
