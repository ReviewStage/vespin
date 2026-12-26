export const ADMIN_ROUTE_PATH = {
  METRICS: "/api/admin/metrics",
  COST: "/api/admin/cost",
  BILLING: "/api/admin/billing",
  USERS: "/api/admin/users",
  USER: "/api/admin/user",
  FAVORITE: "/api/admin/favorite",
  DAY: "/api/admin/day",
  WORKSPACES: "/api/admin/workspaces",
  WORKSPACE: "/api/admin/workspace",
  RELIABILITY: "/api/admin/reliability",
  CATALOG: "/api/admin/catalog",
} as const;

export const ADMIN_QUERY = {
  SCOPE: "scope",
  WINDOW: "window",
  SEARCH: "search",
  KIND: "kind",
  DAY: "date",
  MONTH: "month",
  USER_ID: "id",
  WORKSPACE_ID: "id",
} as const;
