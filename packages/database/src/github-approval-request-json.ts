import { Schema } from "effect";

export const GithubApprovalRequestSchema = Schema.Struct({
  requestedByUserId: Schema.NullOr(Schema.String),
  requestedAt: Schema.DateFromString,
});

export type GithubApprovalRequestJson = typeof GithubApprovalRequestSchema.Encoded;
