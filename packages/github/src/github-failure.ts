import { Schema } from "effect";
import { IDENTITY_KIND } from "./github-identity.js";

const IdentityKind = Schema.Literals([
  IDENTITY_KIND.APP,
  IDENTITY_KIND.INSTALLATION,
  IDENTITY_KIND.MEMBER,
]);

export class GitHubRateLimited extends Schema.TaggedError<GitHubRateLimited>()(
  "GitHubRateLimited",
  {
    identity: IdentityKind,
    resource: Schema.optional(Schema.String),
    resetsAt: Schema.optional(Schema.Date),
  },
) {}

export class GitHubNotFound extends Schema.TaggedError<GitHubNotFound>()("GitHubNotFound", {
  message: Schema.String,
}) {}

export class GitHubForbidden extends Schema.TaggedError<GitHubForbidden>()("GitHubForbidden", {
  message: Schema.String,
  sso: Schema.optional(Schema.String),
}) {}

export class GitHubUnauthorized extends Schema.TaggedError<GitHubUnauthorized>()(
  "GitHubUnauthorized",
  { message: Schema.String },
) {}

export class GitHubRejected extends Schema.TaggedError<GitHubRejected>()("GitHubRejected", {
  status: Schema.Number,
  message: Schema.String,
}) {}

export class GitHubUnavailable extends Schema.TaggedError<GitHubUnavailable>()(
  "GitHubUnavailable",
  { message: Schema.String, status: Schema.optional(Schema.Number) },
) {}

export class GitHubUnreadable extends Schema.TaggedError<GitHubUnreadable>()("GitHubUnreadable", {
  message: Schema.String,
}) {}

export type GitHubFailure =
  | GitHubRateLimited
  | GitHubNotFound
  | GitHubForbidden
  | GitHubUnauthorized
  | GitHubRejected
  | GitHubUnavailable
  | GitHubUnreadable;
