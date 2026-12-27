import { Schema as EffectSchema } from "effect";
import { CHECK_SUMMARY, PULL_REQUEST_STATE } from "../agents/pull-request-state.js";
import { commitShaSchema } from "../commit-sha.js";
import { countedNumber } from "../counted-number.js";
import {
  arrayReadingKnown,
  itemKind,
  literalsReadingUnknown,
  nullWhereAbsent,
  optionalReadingUnknown,
  readingUnknownAs,
} from "../lenient-read.js";
import { wireUuidSchema } from "../wire-uuid.js";
import {
  mergeMethodSchema,
  PULL_REQUEST_WRITE_BOUNDS,
  REACTION,
} from "./pull-request-write-wire.js";

export const AGENT_AUTHOR = {
  DEVELOPER: "developer",
  APP_UNLINKED: "app-unlinked",
  APP_NO_PUSH: "app-no-push",
  APP_AUTOMATION: "app-automation",
  APP_UNREAD: "app-unread",
  TOKEN: "token",
  APP_CHOSEN: "app-chosen",
} as const;

export type AgentAuthor = (typeof AGENT_AUTHOR)[keyof typeof AGENT_AUTHOR];

const pullRequestStateReadSchema = literalsReadingUnknown(
  Object.values(PULL_REQUEST_STATE),
  PULL_REQUEST_STATE.OPEN,
);

const checkSummaryReadSchema = literalsReadingUnknown(
  Object.values(CHECK_SUMMARY),
  CHECK_SUMMARY.NONE,
);

export const agentPullRequestSchema = EffectSchema.Struct({
  number: countedNumber,
  title: EffectSchema.String,
  url: EffectSchema.String,
  state: pullRequestStateReadSchema,
  checks: checkSummaryReadSchema,
  additions: countedNumber,
  deletions: countedNumber,
  changedFiles: countedNumber,
  queued: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  headSha: EffectSchema.optionalKey(
    EffectSchema.String.check(EffectSchema.isMaxLength(PULL_REQUEST_WRITE_BOUNDS.MAX_COMMIT_CHARS)),
  ),
  author: EffectSchema.optionalKey(EffectSchema.String),
  authorAvatarUrl: EffectSchema.optionalKey(EffectSchema.String),
  authorBot: EffectSchema.optionalKey(EffectSchema.Boolean),
  repository: EffectSchema.optionalKey(EffectSchema.String),
});

export type AgentPullRequest = typeof agentPullRequestSchema.Type;

export const agentPullRequestAnswerSchema = EffectSchema.Struct({
  repository: nullWhereAbsent(EffectSchema.NullOr(EffectSchema.String)),
  branch: EffectSchema.NullOr(EffectSchema.String),
  pullRequest: EffectSchema.NullOr(agentPullRequestSchema),
});

export type AgentPullRequestAnswer = typeof agentPullRequestAnswerSchema.Type;

export const REVIEW_STATE = {
  APPROVED: "approved",
  CHANGES_REQUESTED: "changes-requested",
  DISMISSED: "dismissed",
  COMMENTED: "commented",
  REQUESTED: "requested",
} as const;

export type ReviewState = (typeof REVIEW_STATE)[keyof typeof REVIEW_STATE];

export const CHANGED_FILE_STATUS = {
  ADDED: "added",
  MODIFIED: "modified",
  DELETED: "deleted",
  RENAMED: "renamed",
} as const;

export type ChangedFileStatus = (typeof CHANGED_FILE_STATUS)[keyof typeof CHANGED_FILE_STATUS];

export const PATCH_OMITTED = {
  BINARY: "binary",
  TOO_LARGE: "too-large",
  SECRET: "secret",
} as const;

export const CHANGES_BOUNDS = {
  MAX_FILES: 300,
  MAX_PATCH_CHARS: 100_000,
  MAX_PEOPLE: 50,
  MAX_EXCERPT_CHARS: 280,
} as const;

export const changedFileSchema = EffectSchema.Struct({
  path: EffectSchema.String,
  previousPath: EffectSchema.NullOr(EffectSchema.String),
  status: literalsReadingUnknown(Object.values(CHANGED_FILE_STATUS), CHANGED_FILE_STATUS.MODIFIED),
  additions: countedNumber,
  deletions: countedNumber,
  patch: EffectSchema.NullOr(EffectSchema.String),
  omitted: EffectSchema.NullOr(
    literalsReadingUnknown(Object.values(PATCH_OMITTED), PATCH_OMITTED.TOO_LARGE),
  ),
  blobSha: EffectSchema.optionalKey(commitShaSchema),
  repository: EffectSchema.optionalKey(EffectSchema.String),
});

export type AgentChangedFile = typeof changedFileSchema.Type;

const githubPersonSchema = EffectSchema.Struct({
  login: EffectSchema.String,
  avatarUrl: EffectSchema.optionalKey(EffectSchema.String),
  bot: EffectSchema.Boolean,
  userId: EffectSchema.optionalKey(EffectSchema.String),
});

export type GitHubPerson = typeof githubPersonSchema.Type;

const reviewStateSchema = literalsReadingUnknown(
  Object.values(REVIEW_STATE),
  REVIEW_STATE.COMMENTED,
);

const pullRequestReviewerSchema = EffectSchema.Struct({
  by: githubPersonSchema,
  state: reviewStateSchema,
});

const reviewCommentSchema = EffectSchema.Struct({
  by: githubPersonSchema,
  state: reviewStateSchema,
  excerpt: EffectSchema.String.check(EffectSchema.isMaxLength(CHANGES_BOUNDS.MAX_EXCERPT_CHARS)),
  at: countedNumber,
});

const pullRequestChangesSchema = EffectSchema.Struct({
  repository: EffectSchema.optionalKey(EffectSchema.String),
  url: EffectSchema.String,
  headSha: EffectSchema.optionalKey(commitShaSchema),
  baseSha: EffectSchema.optionalKey(commitShaSchema),
  files: EffectSchema.Array(changedFileSchema).check(
    EffectSchema.isMaxLength(CHANGES_BOUNDS.MAX_FILES),
  ),
  truncated: EffectSchema.Boolean,
  author: EffectSchema.optionalKey(githubPersonSchema),
  writtenAs: optionalReadingUnknown(EffectSchema.Literals(Object.values(AGENT_AUTHOR))),
  reviewers: EffectSchema.optionalKey(
    EffectSchema.Array(pullRequestReviewerSchema).check(
      EffectSchema.isMaxLength(CHANGES_BOUNDS.MAX_PEOPLE),
    ),
  ),
  comments: EffectSchema.optionalKey(
    EffectSchema.Array(reviewCommentSchema).check(
      EffectSchema.isMaxLength(CHANGES_BOUNDS.MAX_PEOPLE),
    ),
  ),
});

export const agentChangesAnswerSchema = EffectSchema.Struct({
  pullRequest: EffectSchema.NullOr(pullRequestChangesSchema),
  otherPullRequests: EffectSchema.optionalKey(EffectSchema.Array(pullRequestChangesSchema)),
});

type AgentChanges = typeof pullRequestChangesSchema.Type;

export type AgentChangesPeople = Pick<
  AgentChanges,
  "author" | "writtenAs" | "reviewers" | "comments"
>;

export const MERGE_STATE = {
  CLEAN: "clean",
  UNSTABLE: "unstable",
  BLOCKED: "blocked",
  BEHIND: "behind",
  CONFLICTS: "conflicts",
  DRAFT: "draft",
  UNKNOWN: "unknown",
} as const;

export type MergeState = (typeof MERGE_STATE)[keyof typeof MERGE_STATE];

export const REVIEW_DECISION = {
  APPROVED: "approved",
  CHANGES_REQUESTED: "changes-requested",
  REVIEW_REQUIRED: "review-required",
} as const;

export type ReviewDecision = (typeof REVIEW_DECISION)[keyof typeof REVIEW_DECISION];

const pullRequestMergingSchema = EffectSchema.Struct({
  methods: arrayReadingKnown(mergeMethodSchema),
  autoMergeAllowed: EffectSchema.Boolean,
  queue: EffectSchema.Boolean,
  queued: EffectSchema.NullOr(EffectSchema.Struct({ position: countedNumber })),
  autoMerge: EffectSchema.NullOr(
    readingUnknownAs(
      EffectSchema.Struct({ method: itemKind(EffectSchema.NullOr(mergeMethodSchema)) }),
      { method: null },
    ),
  ),
  headSha: EffectSchema.String.check(
    EffectSchema.isMaxLength(PULL_REQUEST_WRITE_BOUNDS.MAX_COMMIT_CHARS),
  ),
  review: EffectSchema.NullOr(
    literalsReadingUnknown(Object.values(REVIEW_DECISION), REVIEW_DECISION.REVIEW_REQUIRED),
  ),
  checks: checkSummaryReadSchema,
});

export type PullRequestMerging = typeof pullRequestMergingSchema.Type;

export const CHECK_STATE = {
  PENDING: "pending",
  PASSED: "passed",
  FAILED: "failed",
  SKIPPED: "skipped",
} as const;

export type CheckState = (typeof CHECK_STATE)[keyof typeof CHECK_STATE];

export const DEPLOYMENT_STATE = {
  READY: "ready",
  PENDING: "pending",
  FAILED: "failed",
  INACTIVE: "inactive",
} as const;

export type DeploymentState = (typeof DEPLOYMENT_STATE)[keyof typeof DEPLOYMENT_STATE];

export const CONVERSATION_ENTRY = {
  COMMENT: "comment",
  REVIEW: "review",
} as const;

export const OVERVIEW_BOUNDS = {
  MAX_CHECKS: 100,
  MAX_DEPLOYMENTS: 10,
  MAX_ENTRIES: 100,
  MAX_NAME_CHARS: 255,
  MAX_THREADS: 100,
  MAX_THREAD_COMMENTS: 50,
  MAX_LABELS: 100,
  MAX_STACK: 30,
  MAX_REACTORS: 10,
  MAX_OPTIONS: 300,
  MAX_PENDING_COMMENTS: 100,
} as const;

export const DIFF_SIDE = {
  LEFT: "left",
  RIGHT: "right",
} as const;

export type DiffSide = (typeof DIFF_SIDE)[keyof typeof DIFF_SIDE];

const overviewName = EffectSchema.String.check(
  EffectSchema.isMaxLength(OVERVIEW_BOUNDS.MAX_NAME_CHARS),
);

const pullRequestCheckSchema = EffectSchema.Struct({
  name: overviewName,
  app: EffectSchema.NullOr(overviewName),
  state: literalsReadingUnknown(Object.values(CHECK_STATE), CHECK_STATE.SKIPPED),
  url: EffectSchema.NullOr(EffectSchema.String),
  startedAt: EffectSchema.NullOr(countedNumber),
  completedAt: EffectSchema.NullOr(countedNumber),
  avatarUrl: EffectSchema.optionalKey(EffectSchema.String),
});

export type PullRequestCheck = typeof pullRequestCheckSchema.Type;

const pullRequestDeploymentSchema = EffectSchema.Struct({
  environment: overviewName,
  state: literalsReadingUnknown(Object.values(DEPLOYMENT_STATE), DEPLOYMENT_STATE.PENDING),
  url: EffectSchema.NullOr(EffectSchema.String),
  avatarUrl: EffectSchema.optionalKey(EffectSchema.String),
});

export type PullRequestDeployment = typeof pullRequestDeploymentSchema.Type;

const reactionGroupSchema = EffectSchema.Struct({
  content: itemKind(EffectSchema.Literals(Object.values(REACTION))),
  count: countedNumber,
  by: EffectSchema.optionalKey(
    EffectSchema.Array(githubPersonSchema).check(
      EffectSchema.isMaxLength(OVERVIEW_BOUNDS.MAX_REACTORS),
    ),
  ),
  mine: EffectSchema.optionalKey(EffectSchema.Boolean),
});

const reactionSubjectSchema = EffectSchema.optionalKey(
  EffectSchema.String.check(EffectSchema.isMaxLength(OVERVIEW_BOUNDS.MAX_NAME_CHARS)),
);

export type ReactionGroup = typeof reactionGroupSchema.Type;

const editableSchema = EffectSchema.optionalKey(EffectSchema.Boolean);

const editedAtSchema = EffectSchema.optionalKey(countedNumber);

const reactionsSchema = arrayReadingKnown(reactionGroupSchema).check(
  EffectSchema.isMaxLength(Object.values(REACTION).length),
);

const reviewThreadCommentSchema = EffectSchema.Struct({
  by: githubPersonSchema,
  html: EffectSchema.NullOr(EffectSchema.String),
  body: EffectSchema.String,
  markdown: EffectSchema.optionalKey(EffectSchema.String),
  at: countedNumber,
  url: EffectSchema.String,
  reactions: EffectSchema.optionalKey(reactionsSchema),
  subject: reactionSubjectSchema,
  editable: editableSchema,
  editedAt: editedAtSchema,
});

const diffSideSchema = literalsReadingUnknown(Object.values(DIFF_SIDE), DIFF_SIDE.RIGHT);

const reviewThreadSchema = EffectSchema.Struct({
  path: EffectSchema.String,
  line: EffectSchema.NullOr(countedNumber),
  startLine: EffectSchema.NullOr(countedNumber),
  originalLine: EffectSchema.NullOr(countedNumber),
  originalStartLine: EffectSchema.NullOr(countedNumber),
  side: diffSideSchema,
  startSide: EffectSchema.NullOr(diffSideSchema),
  diffHunk: EffectSchema.String,
  resolved: EffectSchema.Boolean,
  outdated: EffectSchema.Boolean,
  comments: EffectSchema.Array(reviewThreadCommentSchema).check(
    EffectSchema.isMaxLength(OVERVIEW_BOUNDS.MAX_THREAD_COMMENTS),
  ),
  more: countedNumber,
  id: EffectSchema.optionalKey(EffectSchema.String),
});

export type ReviewThread = typeof reviewThreadSchema.Type;

const pendingReviewCommentSchema = EffectSchema.Struct({
  id: EffectSchema.String,
  threadId: EffectSchema.optionalKey(EffectSchema.String),
  by: githubPersonSchema,
  path: EffectSchema.String,
  line: EffectSchema.NullOr(countedNumber),
  startLine: EffectSchema.NullOr(countedNumber),
  side: diffSideSchema,
  startSide: EffectSchema.NullOr(diffSideSchema),
  html: EffectSchema.NullOr(EffectSchema.String),
  body: EffectSchema.String,
  at: countedNumber,
});

export type PendingReviewComment = typeof pendingReviewCommentSchema.Type;

export const CONVERSATION_PAGE = {
  NEWEST: "newest",
  OLDER: "older",
} as const;

export type ConversationPage = (typeof CONVERSATION_PAGE)[keyof typeof CONVERSATION_PAGE];

export interface ConversationPaging {
  readonly page: ConversationPage;
  readonly cursor?: string | undefined;
}

export const CONVERSATION_CURSOR_MAX_CHARS = 1024;

const conversationEntrySchema = EffectSchema.Struct({
  id: EffectSchema.optionalKey(
    EffectSchema.String.check(EffectSchema.isMaxLength(OVERVIEW_BOUNDS.MAX_NAME_CHARS)),
  ),
  kind: itemKind(EffectSchema.Literals(Object.values(CONVERSATION_ENTRY))),
  by: githubPersonSchema,
  state: EffectSchema.optionalKey(reviewStateSchema),
  html: EffectSchema.NullOr(EffectSchema.String),
  body: EffectSchema.String,
  markdown: EffectSchema.optionalKey(EffectSchema.String),
  at: countedNumber,
  url: EffectSchema.String,
  threads: EffectSchema.optionalKey(
    EffectSchema.Array(reviewThreadSchema).check(
      EffectSchema.isMaxLength(OVERVIEW_BOUNDS.MAX_THREADS),
    ),
  ),
  reactions: EffectSchema.optionalKey(reactionsSchema),
  subject: reactionSubjectSchema,
  editable: editableSchema,
  editedAt: editedAtSchema,
});

export type ConversationEntry = typeof conversationEntrySchema.Type;

const pullRequestLabelSchema = EffectSchema.Struct({
  name: overviewName,
  color: EffectSchema.String,
});

export type PullRequestLabel = typeof pullRequestLabelSchema.Type;

const reviewTeamSchema = EffectSchema.Struct({
  slug: overviewName,
  name: EffectSchema.String,
});

export type PullRequestReviewTeam = typeof reviewTeamSchema.Type;

const stackAgentSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  taskId: EffectSchema.NullOr(wireUuidSchema),
});

const stackEntrySchema = EffectSchema.Struct({
  number: countedNumber,
  title: EffectSchema.String,
  url: EffectSchema.String,
  draft: EffectSchema.Boolean,
  queued: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  agent: EffectSchema.optionalKey(stackAgentSchema),
});

export type PullRequestStackEntry = typeof stackEntrySchema.Type;

export const agentOverviewPullRequestAnswerSchema = EffectSchema.Struct({
  pullRequest: EffectSchema.NullOr(
    EffectSchema.Struct({
      number: countedNumber,
      title: EffectSchema.String,
      url: EffectSchema.String,
      state: pullRequestStateReadSchema,
      body: EffectSchema.optionalKey(EffectSchema.String),
      html: EffectSchema.String,
      canEditDescription: EffectSchema.optionalKey(EffectSchema.Boolean),
      canBypassRules: EffectSchema.optionalKey(EffectSchema.Boolean),
      base: overviewName,
      head: overviewName,
      headOwner: EffectSchema.optionalKey(overviewName),
      createdAt: countedNumber,
      mergedAt: EffectSchema.NullOr(countedNumber),
      merge: literalsReadingUnknown(Object.values(MERGE_STATE), MERGE_STATE.UNKNOWN),
      author: EffectSchema.optionalKey(githubPersonSchema),
      writtenAs: optionalReadingUnknown(EffectSchema.Literals(Object.values(AGENT_AUTHOR))),
      requested: EffectSchema.Array(githubPersonSchema).check(
        EffectSchema.isMaxLength(CHANGES_BOUNDS.MAX_PEOPLE),
      ),
      merging: EffectSchema.optionalKey(pullRequestMergingSchema),
      requestedTeams: EffectSchema.optionalKey(
        EffectSchema.Array(reviewTeamSchema).check(
          EffectSchema.isMaxLength(CHANGES_BOUNDS.MAX_PEOPLE),
        ),
      ),
      labels: EffectSchema.optionalKey(
        EffectSchema.Array(pullRequestLabelSchema).check(
          EffectSchema.isMaxLength(OVERVIEW_BOUNDS.MAX_LABELS),
        ),
      ),
      stack: EffectSchema.optionalKey(
        EffectSchema.Array(stackEntrySchema).check(
          EffectSchema.isMaxLength(OVERVIEW_BOUNDS.MAX_STACK),
        ),
      ),
    }),
  ),
});

export const agentReviewOptionsAnswerSchema = EffectSchema.Struct({
  labels: EffectSchema.Array(pullRequestLabelSchema).check(
    EffectSchema.isMaxLength(OVERVIEW_BOUNDS.MAX_OPTIONS),
  ),
  users: EffectSchema.Array(githubPersonSchema).check(
    EffectSchema.isMaxLength(OVERVIEW_BOUNDS.MAX_OPTIONS),
  ),
  teams: EffectSchema.Array(reviewTeamSchema).check(
    EffectSchema.isMaxLength(OVERVIEW_BOUNDS.MAX_OPTIONS),
  ),
});

export type AgentReviewOptions = typeof agentReviewOptionsAnswerSchema.Type;

export type AgentOverviewPullRequest = NonNullable<
  (typeof agentOverviewPullRequestAnswerSchema.Type)["pullRequest"]
>;

export const agentOverviewChecksAnswerSchema = EffectSchema.Struct({
  pullRequest: EffectSchema.NullOr(
    EffectSchema.Struct({
      checks: EffectSchema.Array(pullRequestCheckSchema).check(
        EffectSchema.isMaxLength(OVERVIEW_BOUNDS.MAX_CHECKS),
      ),
      deployments: EffectSchema.optionalKey(
        EffectSchema.Array(pullRequestDeploymentSchema).check(
          EffectSchema.isMaxLength(OVERVIEW_BOUNDS.MAX_DEPLOYMENTS),
        ),
      ),
    }),
  ),
});

export type AgentOverviewChecks = NonNullable<
  (typeof agentOverviewChecksAnswerSchema.Type)["pullRequest"]
>;

export const agentOverviewConversationAnswerSchema = EffectSchema.Struct({
  pullRequest: EffectSchema.NullOr(
    EffectSchema.Struct({
      reviewers: EffectSchema.Array(pullRequestReviewerSchema).check(
        EffectSchema.isMaxLength(CHANGES_BOUNDS.MAX_PEOPLE),
      ),
      conversation: arrayReadingKnown(conversationEntrySchema).check(
        EffectSchema.isMaxLength(OVERVIEW_BOUNDS.MAX_ENTRIES),
      ),
      earlier: countedNumber,
      cursor: EffectSchema.optionalKey(
        EffectSchema.String.check(EffectSchema.isMaxLength(CONVERSATION_CURSOR_MAX_CHARS)),
      ),
      after: EffectSchema.optionalKey(
        EffectSchema.String.check(EffectSchema.isMaxLength(OVERVIEW_BOUNDS.MAX_NAME_CHARS)),
      ),
      descriptionReactions: EffectSchema.optionalKey(reactionsSchema),
      descriptionSubject: reactionSubjectSchema,
      descriptionEditedAt: editedAtSchema,
      pendingReview: EffectSchema.optionalKey(
        EffectSchema.NullOr(
          EffectSchema.Struct({
            comments: countedNumber,
            drafts: EffectSchema.optionalKey(
              EffectSchema.Array(pendingReviewCommentSchema).check(
                EffectSchema.isMaxLength(OVERVIEW_BOUNDS.MAX_PENDING_COMMENTS),
              ),
            ),
          }),
        ),
      ),
    }),
  ),
});

export const EDIT_HISTORY_BOUNDS = {
  MAX_EDITS: 50,
  MAX_TEXT_CHARS: 262_144,
} as const;

const contentEditSchema = EffectSchema.Struct({
  text: EffectSchema.NullOr(
    EffectSchema.String.check(EffectSchema.isMaxLength(EDIT_HISTORY_BOUNDS.MAX_TEXT_CHARS)),
  ),
  at: countedNumber,
  by: EffectSchema.optionalKey(overviewName),
  deletedBy: EffectSchema.optionalKey(overviewName),
});

export type ContentEdit = typeof contentEditSchema.Type;

export const pullRequestEditHistoryAnswerSchema = EffectSchema.Struct({
  edits: EffectSchema.Array(contentEditSchema).check(
    EffectSchema.isMaxLength(EDIT_HISTORY_BOUNDS.MAX_EDITS),
  ),
});

export type PullRequestEditHistory = typeof pullRequestEditHistoryAnswerSchema.Type;

export type AgentOverviewConversation = NonNullable<
  (typeof agentOverviewConversationAnswerSchema.Type)["pullRequest"]
>;

export type PullRequestReviewer = typeof pullRequestReviewerSchema.Type;
