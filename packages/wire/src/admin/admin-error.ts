export const ADMIN_ERROR = {
  NOT_SIGNED_IN: "not-signed-in",
  NOT_AUTHORIZED: "not-authorized",
  METHOD_NOT_ALLOWED: "method-not-allowed",
  MISSING_USER_ID: "missing-user-id",
  INVALID_WINDOW: "invalid-window",
  INVALID_SEARCH: "invalid-search",
  INVALID_DAY: "invalid-day",
  INVALID_MONTH: "invalid-month",
  USER_NOT_FOUND: "user-not-found",
  MISSING_WORKSPACE_ID: "missing-workspace-id",
  WORKSPACE_NOT_FOUND: "workspace-not-found",
  NOT_FOUND: "not-found",
  UNAVAILABLE: "unavailable",
} as const;

export type AdminError = (typeof ADMIN_ERROR)[keyof typeof ADMIN_ERROR];
