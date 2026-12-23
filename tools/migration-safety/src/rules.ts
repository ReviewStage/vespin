export const RULE = {
  INDEX: "index-in-transaction",
  CONSTRAINT: "constraint-without-not-valid",
  NOT_NULL: "set-not-null-unproven",
  TYPE: "column-type-rewrite",
  DEFAULT: "volatile-default",
  ONLINE_ONLY: "online-only-statement",
  DROP: "drop-still-declared",
  NEVER: "cluster-or-vacuum-full",
  IDEMPOTENT: "online-not-idempotent",
  MIXED: "online-lock-with-backfill",
  HEADER: "online-header-malformed",
  PLURAL: "plural-table-name",
  TENANT: "tenant-not-organization-id",
  CREATED_AT: "created-at-missing",
  SPELLING: "british-stored-value",
  MARKER: "marker-malformed",
} as const;

export type Rule = (typeof RULE)[keyof typeof RULE];

export interface Broken {
  readonly rule: Rule;
  readonly message: string;
}
