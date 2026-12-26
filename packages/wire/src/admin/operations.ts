import { Schema as EffectSchema } from "effect";
import { HTTP_METHOD } from "../json.js";
import {
  mutation,
  OPERATION_SCOPE,
  OPERATION_STRUCTURE,
  query,
  UNDECLARED_OUTPUT,
} from "../operation/operation.js";
import { ADMIN_ERROR } from "./admin-error.js";
import { ADMIN_QUERY, ADMIN_ROUTE_PATH } from "./admin-wire.js";

const parameter = EffectSchema.optionalKey(EffectSchema.String);

const windowedQuerySchema = EffectSchema.Struct({
  [ADMIN_QUERY.SCOPE]: parameter,
  [ADMIN_QUERY.WINDOW]: parameter,
});

const usersQuerySchema = EffectSchema.Struct({
  [ADMIN_QUERY.SCOPE]: parameter,
  [ADMIN_QUERY.WINDOW]: parameter,
  [ADMIN_QUERY.SEARCH]: parameter,
});

const userQuerySchema = EffectSchema.Struct({
  [ADMIN_QUERY.USER_ID]: parameter,
  [ADMIN_QUERY.WINDOW]: parameter,
});

const dayQuerySchema = EffectSchema.Struct({
  [ADMIN_QUERY.DAY]: parameter,
  [ADMIN_QUERY.SCOPE]: parameter,
});

const billingQuerySchema = EffectSchema.Struct({
  [ADMIN_QUERY.MONTH]: parameter,
});

const workspaceQuerySchema = EffectSchema.Struct({
  [ADMIN_QUERY.WORKSPACE_ID]: parameter,
});

const workspacesQuerySchema = EffectSchema.Struct({
  [ADMIN_QUERY.SCOPE]: parameter,
  [ADMIN_QUERY.KIND]: parameter,
  [ADMIN_QUERY.SEARCH]: parameter,
});

const favoriteInputSchema = EffectSchema.Struct({
  query: EffectSchema.Struct({ [ADMIN_QUERY.USER_ID]: parameter }),
});

const SINCE = 36;

const shared = {
  scope: OPERATION_SCOPE.ACCOUNT,
  since: SINCE,
  output: UNDECLARED_OUTPUT,
  refuses: Object.values(ADMIN_ERROR),
} as const;

export const adminOperations = [
  query({
    ...shared,
    name: "admin.billing",
    method: HTTP_METHOD.GET,
    path: ADMIN_ROUTE_PATH.BILLING,
    input: billingQuerySchema,
  }),
  query({
    ...shared,
    name: "admin.catalog",
    method: HTTP_METHOD.GET,
    path: ADMIN_ROUTE_PATH.CATALOG,
    input: EffectSchema.Struct({}),
  }),
  query({
    ...shared,
    name: "admin.cost",
    method: HTTP_METHOD.GET,
    path: ADMIN_ROUTE_PATH.COST,
    input: windowedQuerySchema,
  }),
  query({
    ...shared,
    name: "admin.day",
    method: HTTP_METHOD.GET,
    path: ADMIN_ROUTE_PATH.DAY,
    input: dayQuerySchema,
  }),
  query({
    ...shared,
    name: "admin.metrics",
    method: HTTP_METHOD.GET,
    path: ADMIN_ROUTE_PATH.METRICS,
    input: windowedQuerySchema,
  }),
  query({
    ...shared,
    name: "admin.reliability",
    method: HTTP_METHOD.GET,
    path: ADMIN_ROUTE_PATH.RELIABILITY,
    input: windowedQuerySchema,
  }),
  query({
    ...shared,
    name: "admin.user",
    method: HTTP_METHOD.GET,
    path: ADMIN_ROUTE_PATH.USER,
    input: userQuerySchema,
  }),
  query({
    ...shared,
    name: "admin.users",
    method: HTTP_METHOD.GET,
    path: ADMIN_ROUTE_PATH.USERS,
    input: usersQuerySchema,
  }),
  query({
    ...shared,
    name: "admin.workspace",
    method: HTTP_METHOD.GET,
    path: ADMIN_ROUTE_PATH.WORKSPACE,
    input: workspaceQuerySchema,
  }),
  query({
    ...shared,
    name: "admin.workspaces",
    method: HTTP_METHOD.GET,
    path: ADMIN_ROUTE_PATH.WORKSPACES,
    input: workspacesQuerySchema,
  }),
  mutation({
    ...shared,
    name: "admin.favorite",
    method: HTTP_METHOD.PUT,
    path: ADMIN_ROUTE_PATH.FAVORITE,
    input: favoriteInputSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
  }),
  mutation({
    ...shared,
    name: "admin.unfavorite",
    method: HTTP_METHOD.DELETE,
    path: ADMIN_ROUTE_PATH.FAVORITE,
    input: favoriteInputSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
  }),
] as const;
