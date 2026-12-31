import type { UnparsedWireValue } from "@repo/wire";
import { Effect, Result, Schema } from "effect";
import { readDelivery } from "../triggers/trigger-source.js";
import { GITHUB_WEBHOOK_EVENT } from "./github-webhook-event.js";

const RepositorySchema = Schema.Struct({
  full_name: Schema.String,
  html_url: Schema.optionalKey(Schema.String),
  default_branch: Schema.optionalKey(Schema.String),
});

const SenderSchema = Schema.Struct({
  login: Schema.String,
  id: Schema.optionalKey(Schema.Number),
  avatar_url: Schema.optionalKey(Schema.String),
  type: Schema.optionalKey(Schema.String),
});

const TypedSenderSchema = Schema.Struct({ type: Schema.String, login: Schema.String });

const LabelSchema = Schema.Struct({ name: Schema.String });

const HeadSchema = Schema.Struct({
  ref: Schema.String,
  sha: Schema.optionalKey(Schema.String),
});

const CheckAppSchema = Schema.Struct({
  slug: Schema.String,
  id: Schema.optionalKey(Schema.Number),
});

const CheckedPullRequestSchema = Schema.Struct({
  number: Schema.Int,
  head: Schema.optionalKey(HeadSchema),
});

const PullRequestSchema = Schema.Struct({
  action: Schema.String,
  reason: Schema.optionalKey(Schema.String),
  repository: RepositorySchema,
  sender: Schema.optionalKey(SenderSchema),
  label: Schema.optionalKey(LabelSchema),
  pull_request: Schema.Struct({
    number: Schema.Int,
    head: Schema.Struct({
      ...HeadSchema.fields,
      repo: Schema.optionalKey(Schema.NullOr(Schema.Struct({ full_name: Schema.String }))),
    }),
    title: Schema.optionalKey(Schema.String),
    html_url: Schema.optionalKey(Schema.String),
    state: Schema.optionalKey(Schema.String),
    labels: Schema.optionalKey(Schema.Array(LabelSchema)),
    base: Schema.optionalKey(Schema.Struct({ ref: Schema.String })),
    draft: Schema.optionalKey(Schema.Boolean),
    merged: Schema.optionalKey(Schema.NullOr(Schema.Boolean)),
    closed_at: Schema.optionalKey(Schema.NullOr(Schema.String)),
    user: Schema.optionalKey(Schema.NullOr(TypedSenderSchema)),
  }),
});

const PullRequestReviewSchema = Schema.Struct({
  action: Schema.String,
  repository: RepositorySchema,
  sender: Schema.optionalKey(SenderSchema),
  review: Schema.optionalKey(
    Schema.Struct({
      id: Schema.Number,
      state: Schema.String,
      submitted_at: Schema.NullOr(Schema.String),
      body: Schema.optionalKey(Schema.NullOr(Schema.String)),
      html_url: Schema.optionalKey(Schema.String),
    }),
  ),
  pull_request: Schema.Struct({
    number: Schema.Int,
    head: HeadSchema,
    user: Schema.optionalKey(Schema.NullOr(Schema.Struct({ login: Schema.String }))),
  }),
});

const PullRequestThreadSchema = Schema.Struct({
  pull_request: Schema.Struct({ number: Schema.Int, head: HeadSchema }),
});

const IssueCommentSchema = Schema.Struct({
  action: Schema.String,
  repository: RepositorySchema,
  installation: Schema.optionalKey(Schema.Struct({ id: Schema.Number })),
  sender: Schema.optionalKey(SenderSchema),
  issue: Schema.Struct({
    number: Schema.Int,
    title: Schema.optionalKey(Schema.String),
    html_url: Schema.optionalKey(Schema.String),
    pull_request: Schema.optionalKey(Schema.Unknown),
  }),
  comment: Schema.optionalKey(
    Schema.Struct({
      html_url: Schema.String,
      body: Schema.String,
      id: Schema.optionalKey(Schema.Number),
      created_at: Schema.optionalKey(Schema.String),
      author_association: Schema.optionalKey(Schema.String),
      user: Schema.optionalKey(
        Schema.NullOr(
          Schema.Struct({
            login: Schema.String,
            id: Schema.Number,
            type: Schema.optionalKey(Schema.String),
          }),
        ),
      ),
    }),
  ),
  changes: Schema.optionalKey(
    Schema.Struct({
      body: Schema.optionalKey(Schema.Struct({ from: Schema.String })),
    }),
  ),
});

const IssueSchema = Schema.Struct({
  action: Schema.String,
  repository: RepositorySchema,
  sender: TypedSenderSchema,
  label: Schema.optionalKey(LabelSchema),
  issue: Schema.Struct({
    number: Schema.Int,
    title: Schema.String,
    html_url: Schema.String,
    labels: Schema.Array(LabelSchema),
    pull_request: Schema.optionalKey(Schema.Unknown),
  }),
});

const PushSchema = Schema.Struct({
  ref: Schema.String,
  deleted: Schema.Boolean,
  compare: Schema.String,
  repository: RepositorySchema,
  sender: TypedSenderSchema,
});

const ReleaseSchema = Schema.Struct({
  action: Schema.String,
  repository: RepositorySchema,
  sender: TypedSenderSchema,
  release: Schema.Struct({
    tag_name: Schema.String,
    name: Schema.optionalKey(Schema.NullOr(Schema.String)),
    html_url: Schema.String,
    prerelease: Schema.Boolean,
  }),
});

const CheckSuiteSchema = Schema.Struct({
  action: Schema.String,
  repository: RepositorySchema,
  check_suite: Schema.Struct({
    head_branch: Schema.NullOr(Schema.String),
    pull_requests: Schema.Array(CheckedPullRequestSchema),
    head_sha: Schema.optionalKey(Schema.String),
    conclusion: Schema.optionalKey(Schema.NullOr(Schema.String)),
    updated_at: Schema.optionalKey(Schema.String),
    app: Schema.optionalKey(Schema.NullOr(CheckAppSchema)),
  }),
});

const CheckRunSchema = Schema.Struct({
  action: Schema.String,
  repository: RepositorySchema,
  check_run: Schema.Struct({
    head_sha: Schema.String,
    pull_requests: Schema.Array(CheckedPullRequestSchema),
    conclusion: Schema.optionalKey(Schema.NullOr(Schema.String)),
    completed_at: Schema.optionalKey(Schema.NullOr(Schema.String)),
    app: Schema.optionalKey(Schema.NullOr(CheckAppSchema)),
    check_suite: Schema.optionalKey(
      Schema.Struct({
        head_branch: Schema.optionalKey(Schema.NullOr(Schema.String)),
        status: Schema.optionalKey(Schema.NullOr(Schema.String)),
      }),
    ),
  }),
});

const StatusSchema = Schema.Struct({
  repository: RepositorySchema,
  branches: Schema.Array(Schema.Struct({ name: Schema.String })),
  state: Schema.optionalKey(Schema.String),
  sha: Schema.optionalKey(Schema.String),
  updated_at: Schema.optionalKey(Schema.String),
  sender: Schema.optionalKey(SenderSchema),
});

const InstallationSchema = Schema.Struct({
  action: Schema.String,
  installation: Schema.Struct({ id: Schema.Number }),
});

const InstallationRepositoriesSchema = Schema.Struct({
  ...InstallationSchema.fields,
  repositories_added: Schema.Array(Schema.Struct({ id: Schema.Number, full_name: Schema.String })),
});

const AuthorizationSchema = Schema.Struct({
  action: Schema.String,
  sender: Schema.Struct({ id: Schema.Number }),
});

const OwnerLoginSchema = Schema.Struct({ login: Schema.String });

const RepositoryChangeSchema = Schema.Struct({
  action: Schema.String,
  installation: Schema.optionalKey(Schema.Struct({ id: Schema.Number })),
  repository: Schema.Struct({ name: Schema.String, owner: OwnerLoginSchema }),
  changes: Schema.optionalKey(
    Schema.Struct({
      repository: Schema.optionalKey(
        Schema.Struct({ name: Schema.Struct({ from: Schema.String }) }),
      ),
      owner: Schema.optionalKey(
        Schema.Struct({
          from: Schema.Struct({
            user: Schema.optionalKey(OwnerLoginSchema),
            organization: Schema.optionalKey(OwnerLoginSchema),
          }),
        }),
      ),
    }),
  ),
});

const DELIVERY_SCHEMA = {
  [GITHUB_WEBHOOK_EVENT.INSTALLATION]: InstallationSchema,
  [GITHUB_WEBHOOK_EVENT.INSTALLATION_REPOSITORIES]: InstallationRepositoriesSchema,
  [GITHUB_WEBHOOK_EVENT.APP_AUTHORIZATION]: AuthorizationSchema,
  [GITHUB_WEBHOOK_EVENT.REPOSITORY]: RepositoryChangeSchema,
  [GITHUB_WEBHOOK_EVENT.PULL_REQUEST]: PullRequestSchema,
  [GITHUB_WEBHOOK_EVENT.PULL_REQUEST_REVIEW]: PullRequestReviewSchema,
  [GITHUB_WEBHOOK_EVENT.PULL_REQUEST_REVIEW_COMMENT]: PullRequestThreadSchema,
  [GITHUB_WEBHOOK_EVENT.PULL_REQUEST_REVIEW_THREAD]: PullRequestThreadSchema,
  [GITHUB_WEBHOOK_EVENT.ISSUE_COMMENT]: IssueCommentSchema,
  [GITHUB_WEBHOOK_EVENT.ISSUES]: IssueSchema,
  [GITHUB_WEBHOOK_EVENT.PUSH]: PushSchema,
  [GITHUB_WEBHOOK_EVENT.RELEASE]: ReleaseSchema,
  [GITHUB_WEBHOOK_EVENT.CHECK_SUITE]: CheckSuiteSchema,
  [GITHUB_WEBHOOK_EVENT.CHECK_RUN]: CheckRunSchema,
  [GITHUB_WEBHOOK_EVENT.STATUS]: StatusSchema,
} as const;

type DeliverySchemas = typeof DELIVERY_SCHEMA;

export type GitHubDelivery<Event extends keyof DeliverySchemas> = DeliverySchemas[Event]["Type"];

export function decodeGitHubDelivery<Event extends keyof DeliverySchemas>(
  event: Event,
  payload: UnparsedWireValue,
): Effect.Effect<GitHubDelivery<Event> | undefined> {
  const read = readDelivery(DELIVERY_SCHEMA[event], payload);

  return Result.isSuccess(read)
    ? Effect.succeed(read.success)
    : Effect.as(
        Effect.logWarning("github webhook: a delivery did not decode", { event }),
        undefined,
      );
}
