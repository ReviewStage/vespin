import { githubAppAvatarUrl, githubAvatarUrl } from "@repo/features/account-picture";
import {
  type AgentChangedFile,
  CHANGED_FILE_STATUS,
  CHANGES_BOUNDS,
  CHECK_STATE,
  CHECK_SUMMARY,
  type ChangedFileStatus,
  type CheckState,
  type CheckSummary,
  CONVERSATION_ENTRY,
  type ContentEdit,
  type ConversationPaging,
  DEPLOYMENT_STATE,
  type DeploymentState,
  DIFF_SIDE,
  type DiffSide,
  EDIT_HISTORY_BOUNDS,
  MERGE_STATE,
  type MergeState,
  OVERVIEW_BOUNDS,
  PATCH_OMITTED,
  PULL_REQUEST_STATE,
  type PullRequestCheck,
  type PullRequestDeployment,
  type PullRequestEditHistory,
  type PullRequestMerging,
  type PullRequestState,
  REVIEW_STATE,
  type ReviewState,
} from "@repo/features/agent-wire";
import { githubImageOf, imageTypeOfPath } from "@repo/features/github-image";
import { REACTION, type Reaction } from "@repo/features/pull-request-write-wire";
import type { GitHubFailure } from "@repo/github";
import {
  GITHUB_CHECK_CONCLUSION,
  type GitHubCheckConclusion,
  isFailingConclusion,
  repositoryParts,
} from "@repo/wire";
import { Duration, Effect, Fiber, Option, Result, Schema } from "effect";
import { parse as parseYaml } from "yaml";
import { conversationPage } from "./conversation-pages.js";
import { type GitHubBearer, githubRead, PAGING, readOptional } from "./github-app.js";
import { MERGING_FIELDS, MergingFieldsSchema, mergingOf } from "./pull-request-merging.js";
import { type StackCandidate, type StackEntry, stackOf } from "./pull-request-stack.js";

export interface GitHubPullRequest {
  readonly number: number;
  readonly title: string;
  readonly url: string;
  readonly state: PullRequestState;
  readonly headRef: string;
  readonly headSha: string;
  readonly additions: number;
  readonly deletions: number;
  readonly changedFiles: number;
  readonly author?: string;
  readonly authorAvatarUrl?: string;
  readonly authorBot?: boolean;
  readonly openedAt?: number;
  readonly mergedAt?: number;
  readonly closedAt?: number;
  readonly baseRef?: string;
  readonly baseSha?: string;
  readonly labels?: readonly GitHubLabel[];
  readonly comments?: number;
  readonly commits?: number;
  readonly body?: string;
}

interface GitHubLabel {
  readonly name: string;
  readonly color: string;
}

export type PullRequestReadFailure = GitHubFailure;

type Read<A> = Effect.Effect<A, PullRequestReadFailure>;

const GITHUB_PULL_STATE = { OPEN: "open", CLOSED: "closed" } as const;

const NEWEST_ONE = 1;
const SORT = { CREATED: "created", DESCENDING: "desc" } as const;
const ANY_STATE = "all";

const CHECKS_PER_PAGE = 100;

const FAILING_STATUS_STATES: ReadonlySet<string> = new Set(["failure", "error"]);

const COMPLETED = "completed";
const PENDING_STATUS_STATE = "pending";
const ACTIONS_APP_SLUG = "github-actions";
const REQUIRED_STATUS_CHECKS_RULE = "required_status_checks";

const RUN_CONCLUSION: ReadonlyMap<string, GitHubCheckConclusion> = new Map(
  Object.values(GITHUB_CHECK_CONCLUSION).map((conclusion) => [conclusion, conclusion]),
);

const STATUS_CONCLUSION: ReadonlyMap<string, GitHubCheckConclusion> = new Map([
  ["success", GITHUB_CHECK_CONCLUSION.SUCCESS],
  ["failure", GITHUB_CHECK_CONCLUSION.FAILURE],
  ["error", GITHUB_CHECK_CONCLUSION.FAILURE],
]);

const DEFAULT_STATUS_CONTEXT = "default";

export const GitHubOpenerSchema = Schema.Struct({
  login: Schema.String,
  type: Schema.optional(Schema.String),
  avatar_url: Schema.optional(Schema.String),
});

interface OpenerFields {
  readonly author?: string;
  readonly authorAvatarUrl?: string;
  readonly authorBot?: boolean;
}

export function openerFieldsOf(
  user: typeof GitHubOpenerSchema.Type | null | undefined,
): OpenerFields {
  if (user == null) return {};
  const avatarUrl = githubAvatarUrl(user.avatar_url);

  return {
    author: user.login,
    authorBot: user.type === GITHUB_BOT_TYPE || user.login.endsWith(BOT_LOGIN_SUFFIX),
    ...(avatarUrl === undefined ? undefined : { authorAvatarUrl: avatarUrl }),
  };
}

const PullRequestSchema = Schema.Struct({
  number: Schema.Number,
  title: Schema.String,
  html_url: Schema.String,
  state: Schema.String,
  draft: Schema.Boolean,
  merged: Schema.Boolean,
  additions: Schema.Number,
  deletions: Schema.Number,
  changed_files: Schema.Number,
  head: Schema.Struct({ ref: Schema.String, sha: Schema.String }),
  user: Schema.optional(Schema.NullOr(GitHubOpenerSchema)),
  created_at: Schema.optional(Schema.String),
  merged_at: Schema.optional(Schema.NullOr(Schema.String)),
  closed_at: Schema.optional(Schema.NullOr(Schema.String)),
  base: Schema.optional(Schema.Struct({ ref: Schema.String, sha: Schema.optional(Schema.String) })),
  labels: Schema.optional(
    Schema.Array(Schema.Struct({ name: Schema.String, color: Schema.String })),
  ),
  comments: Schema.optional(Schema.Number),
  review_comments: Schema.optional(Schema.Number),
  commits: Schema.optional(Schema.Number),
  body: Schema.optional(Schema.NullOr(Schema.String)),
});

const ListedPullRequestSchema = Schema.Struct({ number: Schema.Number });
const ListedPullRequestsSchema = Schema.Array(ListedPullRequestSchema);

const CheckRunsSchema = Schema.Struct({
  check_runs: Schema.Array(
    Schema.Struct({
      id: Schema.optionalKey(Schema.Number),
      name: Schema.String,
      status: Schema.String,
      conclusion: Schema.NullOr(Schema.String),
      html_url: Schema.optionalKey(Schema.NullOr(Schema.String)),
      details_url: Schema.optionalKey(Schema.NullOr(Schema.String)),
    }),
  ),
});

const CheckSuitesSchema = Schema.Struct({
  check_suites: Schema.Array(
    Schema.Struct({
      status: Schema.NullOr(Schema.String),
      latest_check_runs_count: Schema.optionalKey(Schema.Number),
      app: Schema.optionalKey(
        Schema.NullOr(Schema.Struct({ slug: Schema.optionalKey(Schema.String) })),
      ),
    }),
  ),
});

const RequiredContextSchema = Schema.Struct({ context: Schema.String });

const RequiredCheckRulesSchema = Schema.Array(
  Schema.Struct({
    type: Schema.String,
    parameters: Schema.optionalKey(
      Schema.Struct({
        required_status_checks: Schema.optionalKey(Schema.Array(RequiredContextSchema)),
      }),
    ),
  }),
);

const BranchProtectionSchema = Schema.Struct({
  protection: Schema.optionalKey(
    Schema.Struct({
      required_status_checks: Schema.optionalKey(
        Schema.NullOr(
          Schema.Struct({
            contexts: Schema.optionalKey(Schema.Array(Schema.String)),
            checks: Schema.optionalKey(Schema.Array(RequiredContextSchema)),
          }),
        ),
      ),
    }),
  ),
});

const PULL_REQUEST_TRIGGERS: ReadonlySet<string> = new Set(["pull_request", "pull_request_target"]);
const WORKFLOWS_FOLDER = ".github/workflows";
const WORKFLOW_FILE = /\.ya?ml$/u;

const WORKFLOW_FILES_QUERY = `query WorkflowFiles($owner: String!, $name: String!, $folder: String!) {
  repository(owner: $owner, name: $name) {
    object(expression: $folder) {
      ... on Tree { entries { name object { ... on Blob { text } } } }
    }
  }
}`;

const WorkflowFilesSchema = Schema.Struct({
  repository: Schema.NullOr(
    Schema.Struct({
      object: Schema.NullOr(
        Schema.Struct({
          entries: Schema.optionalKey(
            Schema.Array(
              Schema.Struct({
                name: Schema.String,
                object: Schema.NullOr(
                  Schema.Struct({ text: Schema.optionalKey(Schema.NullOr(Schema.String)) }),
                ),
              }),
            ),
          ),
        }),
      ),
    }),
  ),
});

const decodeTriggerName = Schema.decodeUnknownOption(Schema.Struct({ on: Schema.String }));

const decodeTriggerNames = Schema.decodeUnknownOption(
  Schema.Struct({ on: Schema.Array(Schema.String) }),
);

const decodeTriggerMap = Schema.decodeUnknownOption(
  Schema.Struct({ on: Schema.Record(Schema.String, Schema.Unknown) }),
);

const FILES_PER_PAGE = 100;

const GIT_OBJECT = /^[0-9a-f]{40}$/u;

const GITHUB_FILE_STATUS = new Map<string, ChangedFileStatus>([
  ["added", CHANGED_FILE_STATUS.ADDED],
  ["removed", CHANGED_FILE_STATUS.DELETED],
  ["renamed", CHANGED_FILE_STATUS.RENAMED],
]);

const PullRequestFilesSchema = Schema.Array(
  Schema.Struct({
    filename: Schema.String,
    previous_filename: Schema.optionalKey(Schema.String),
    status: Schema.String,
    additions: Schema.Number,
    deletions: Schema.Number,
    changes: Schema.Number,
    patch: Schema.optionalKey(Schema.String),
    sha: Schema.optionalKey(Schema.NullOr(Schema.String)),
  }),
);

const CombinedStatusSchema = Schema.Struct({
  statuses: Schema.Array(
    Schema.Struct({
      state: Schema.String,
      context: Schema.optionalKey(Schema.String),
      target_url: Schema.optionalKey(Schema.NullOr(Schema.String)),
      updated_at: Schema.optionalKey(Schema.String),
    }),
  ),
});

const GitHubAccountSchema = Schema.Struct({
  login: Schema.String,
  id: Schema.Number,
  type: Schema.String,
  avatar_url: Schema.optionalKey(Schema.String),
});

const PullRequestPeopleSchema = Schema.Struct({
  user: Schema.NullOr(GitHubAccountSchema),
  requested_reviewers: Schema.optionalKey(Schema.Array(GitHubAccountSchema)),
});

const ReviewsSchema = Schema.Array(
  Schema.Struct({
    id: Schema.optionalKey(Schema.Number),
    user: Schema.NullOr(GitHubAccountSchema),
    state: Schema.String,
    body: Schema.NullOr(Schema.String),
    submitted_at: Schema.optionalKey(Schema.NullOr(Schema.String)),
    html_url: Schema.optionalKey(Schema.String),
    body_html: Schema.optionalKey(Schema.NullOr(Schema.String)),
    node_id: Schema.optionalKey(Schema.String),
    last_edited_at: Schema.optionalKey(Schema.NullOr(Schema.String)),
  }),
);

export const GITHUB_REVIEW_STATE = new Map<string, ReviewState>([
  ["APPROVED", REVIEW_STATE.APPROVED],
  ["CHANGES_REQUESTED", REVIEW_STATE.CHANGES_REQUESTED],
  ["DISMISSED", REVIEW_STATE.DISMISSED],
  ["COMMENTED", REVIEW_STATE.COMMENTED],
]);

const GITHUB_BOT_TYPE = "Bot";

const GITHUB_USER_TYPE = "User";

const BOT_LOGIN_SUFFIX = "[bot]";

const PEOPLE_PER_PAGE = 100;

const PEOPLE_MAX_PAGES = { REVIEWS: 30 } as const;

function listed<A>(
  listing: Effect.Effect<ReadonlyArray<A>, GitHubFailure>,
): Effect.Effect<{ readonly data: ReadonlyArray<A> }, GitHubFailure> {
  return Effect.map(listing, (items) => ({ data: items }));
}

function cutAt(maxPages: number) {
  return {
    maxPages,
    enough: (items: ReadonlyArray<unknown>) => items.length >= maxPages * PAGING.PER_PAGE,
  };
}

function momentOf(spelled: string | null | undefined): number | undefined {
  if (spelled == null) return undefined;
  const at = Date.parse(spelled);

  return Number.isNaN(at) ? undefined : at;
}

function commentCountOf(record: typeof PullRequestSchema.Type): number | undefined {
  if (record.comments === undefined && record.review_comments === undefined) return undefined;

  return (record.comments ?? 0) + (record.review_comments ?? 0);
}

function pullRequestOf(record: typeof PullRequestSchema.Type): GitHubPullRequest {
  const state = record.merged
    ? PULL_REQUEST_STATE.MERGED
    : record.state === GITHUB_PULL_STATE.CLOSED
      ? PULL_REQUEST_STATE.CLOSED
      : record.draft
        ? PULL_REQUEST_STATE.DRAFT
        : PULL_REQUEST_STATE.OPEN;

  const openedAt = momentOf(record.created_at);
  const mergedAt = momentOf(record.merged_at);
  const closedAt = momentOf(record.closed_at);
  const comments = commentCountOf(record);

  return {
    number: record.number,
    title: record.title,
    url: record.html_url,
    state,
    headRef: record.head.ref,
    headSha: record.head.sha,
    additions: record.additions,
    deletions: record.deletions,
    changedFiles: record.changed_files,
    ...openerFieldsOf(record.user),
    ...(openedAt === undefined ? undefined : { openedAt }),
    ...(mergedAt === undefined ? undefined : { mergedAt }),
    ...(closedAt === undefined ? undefined : { closedAt }),
    ...(record.base === undefined ? undefined : { baseRef: record.base.ref }),
    ...(record.base?.sha === undefined ? undefined : { baseSha: record.base.sha }),
    ...(record.labels === undefined ? undefined : { labels: record.labels }),
    ...(comments === undefined ? undefined : { comments }),
    ...(record.commits === undefined ? undefined : { commits: record.commits }),
    ...(record.body == null || record.body === "" ? undefined : { body: record.body }),
  };
}

export function pullRequestByNumber(
  bearer: GitHubBearer,
  fullName: string,
  number: number,
): Read<Option.Option<GitHubPullRequest>> {
  return Effect.map(
    readOptional(
      githubRead(
        bearer.client.request("GET /repos/{owner}/{repo}/pulls/{pull_number}", {
          ...repositoryParts(fullName),
          pull_number: number,
        }),
        PullRequestSchema,
      ),
    ),
    Option.map(pullRequestOf),
  );
}

export function pullRequestOfBranch(
  bearer: GitHubBearer,
  fullName: string,
  branch: string,
): Read<Option.Option<GitHubPullRequest>> {
  const parts = repositoryParts(fullName);

  const listing = bearer.client.request("GET /repos/{owner}/{repo}/pulls", {
    ...parts,
    head: `${parts.owner}:${branch}`,
    state: ANY_STATE,
    sort: SORT.CREATED,
    direction: SORT.DESCENDING,
    per_page: NEWEST_ONE,
  });

  return Effect.flatMap(readOptional(githubRead(listing, ListedPullRequestsSchema)), (found) => {
    const [newest] = Option.getOrElse(found, () => []);

    return newest === undefined
      ? Effect.succeed(Option.none())
      : pullRequestByNumber(bearer, fullName, newest.number);
  });
}

export function branchStands(
  bearer: GitHubBearer,
  fullName: string,
  branch: string,
): Read<boolean> {
  return Effect.map(
    readOptional(
      githubRead(
        bearer.client.request("GET /repos/{owner}/{repo}/branches/{branch}", {
          ...repositoryParts(fullName),
          branch,
        }),
        Schema.Struct({ name: Schema.String }),
      ),
    ),
    Option.isSome,
  );
}

export const HEAD_CHECK_KIND = {
  RUN: "run",
  STATUS: "status",
} as const;

type HeadCheckKind = (typeof HEAD_CHECK_KIND)[keyof typeof HEAD_CHECK_KIND];

export interface HeadCheck {
  readonly kind: HeadCheckKind;
  readonly name: string;
  readonly conclusion: GitHubCheckConclusion | null;
  readonly url: string | null;
}

export interface HeadChecks {
  readonly failing: boolean;
  readonly pending: boolean;
  readonly any: boolean;
  readonly actionsSuite: boolean;
  readonly outcomes: readonly string[];
  readonly checks: readonly HeadCheck[];
}

export function headCheckFailed(check: HeadCheck): boolean {
  return check.conclusion !== null && isFailingConclusion(check.conclusion);
}

export function checkSummaryOfHead(checks: HeadChecks): CheckSummary {
  if (checks.failing) return CHECK_SUMMARY.FAILING;

  if (checks.pending) return CHECK_SUMMARY.PENDING;

  return checks.any ? CHECK_SUMMARY.PASSING : CHECK_SUMMARY.NONE;
}

function runConclusionOf(status: string, conclusion: string | null): GitHubCheckConclusion | null {
  if (status !== COMPLETED || conclusion === null) return null;

  return RUN_CONCLUSION.get(conclusion) ?? null;
}

function readChecks<A>(
  what: string,
  request: Effect.Effect<{ readonly data: unknown }, GitHubFailure>,
  schema: Schema.Decoder<A>,
  tally: (answer: A) => HeadChecks,
): Read<HeadChecks> {
  const none: HeadChecks = {
    failing: false,
    pending: false,
    any: false,
    actionsSuite: false,
    outcomes: [],
    checks: [],
  };

  return githubRead(request, schema).pipe(
    Effect.map(tally),
    Effect.catchTag("GitHubNotFound", () => Effect.succeed(none)),
    Effect.catchTag("GitHubForbidden", () =>
      Effect.as(
        Effect.logWarning(`the GitHub App may not read a head's ${what}; the checks read as none`),
        none,
      ),
    ),
  );
}

export function headChecksOf(
  bearer: GitHubBearer,
  fullName: string,
  sha: string,
): Read<HeadChecks> {
  const commit = { ...repositoryParts(fullName), ref: sha, per_page: CHECKS_PER_PAGE };

  const runs = readChecks(
    "check runs",
    bearer.client.request("GET /repos/{owner}/{repo}/commits/{ref}/check-runs", commit),
    CheckRunsSchema,
    (answer) => ({
      failing: answer.check_runs.some(
        (run) => run.conclusion !== null && isFailingConclusion(run.conclusion),
      ),
      pending: answer.check_runs.some((run) => run.status !== COMPLETED),
      any: answer.check_runs.length > 0,
      actionsSuite: false,
      outcomes: answer.check_runs.map((run) =>
        JSON.stringify(["run", run.id ?? null, run.status, run.conclusion]),
      ),
      checks: answer.check_runs.map((run) => ({
        kind: HEAD_CHECK_KIND.RUN,
        name: run.name,
        conclusion: runConclusionOf(run.status, run.conclusion),
        url: run.html_url ?? run.details_url ?? null,
      })),
    }),
  );

  const statuses = readChecks(
    "commit statuses",
    bearer.client.request("GET /repos/{owner}/{repo}/commits/{ref}/status", commit),
    CombinedStatusSchema,
    (answer) => ({
      failing: answer.statuses.some((status) => FAILING_STATUS_STATES.has(status.state)),
      pending: answer.statuses.some((status) => status.state === PENDING_STATUS_STATE),
      any: answer.statuses.length > 0,
      actionsSuite: false,
      outcomes: answer.statuses.map((status) =>
        JSON.stringify(["status", status.context ?? null, status.state, status.updated_at ?? null]),
      ),
      checks: answer.statuses.map((status) => ({
        kind: HEAD_CHECK_KIND.STATUS,
        name: status.context ?? DEFAULT_STATUS_CONTEXT,
        conclusion: STATUS_CONCLUSION.get(status.state) ?? null,
        url: status.target_url ?? null,
      })),
    }),
  );

  const suites = readChecks(
    "check suites",
    bearer.client.request("GET /repos/{owner}/{repo}/commits/{ref}/check-suites", commit),
    CheckSuitesSchema,
    (answer) => ({
      failing: false,
      pending: answer.check_suites.some(
        (suite) =>
          suite.status !== COMPLETED &&
          (suite.app?.slug === ACTIONS_APP_SLUG || (suite.latest_check_runs_count ?? 0) > 0),
      ),
      any: false,
      actionsSuite: answer.check_suites.some((suite) => suite.app?.slug === ACTIONS_APP_SLUG),
      outcomes: [],
      checks: [],
    }),
  );

  return Effect.map(Effect.all([runs, statuses, suites]), (read) => ({
    failing: read.some((each) => each.failing),
    pending: read.some((each) => each.pending),
    any: read.some((each) => each.any),
    actionsSuite: read.some((each) => each.actionsSuite),
    outcomes: read.flatMap((each) => each.outcomes).toSorted(),
    checks: read.flatMap((each) => each.checks),
  }));
}

export interface HeadCiRule {
  readonly required: readonly string[];
  readonly pullRequestActions: boolean;
}

function readOr<A>(what: string, read: Read<A>, fallback: A): Read<A> {
  return read.pipe(
    Effect.catchTag("GitHubNotFound", () => Effect.succeed(fallback)),
    Effect.catchTag("GitHubForbidden", () =>
      Effect.as(Effect.logWarning(`the GitHub App may not read a repository's ${what}`), fallback),
    ),
  );
}

export const headCiRuleOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  bearer: GitHubBearer,
  fullName: string,
  branch: string,
): Effect.fn.Return<HeadCiRule, PullRequestReadFailure> {
  const parts = repositoryParts(fullName);

  const [rules, branchRead] = yield* Effect.all([
    readOr(
      "branch rules",
      githubRead(
        bearer.client.request("GET /repos/{owner}/{repo}/rules/branches/{branch}", {
          ...parts,
          branch,
          per_page: CHECKS_PER_PAGE,
        }),
        RequiredCheckRulesSchema,
      ),
      [],
    ),
    readOr(
      "branch protection",
      githubRead(
        bearer.client.request("GET /repos/{owner}/{repo}/branches/{branch}", { ...parts, branch }),
        BranchProtectionSchema,
      ),
      {},
    ),
  ]);

  const protection = branchRead.protection?.required_status_checks;

  const required = [
    ...new Set([
      ...rules.flatMap((rule) =>
        rule.type === REQUIRED_STATUS_CHECKS_RULE
          ? (rule.parameters?.required_status_checks ?? []).map((check) => check.context)
          : [],
      ),
      ...(protection?.contexts ?? []),
      ...(protection?.checks ?? []).map((check) => check.context),
    ]),
  ];

  if (required.length > 0) return { required, pullRequestActions: false };

  const workflows = yield* readOr(
    "workflows",
    bearer.client.graphql(
      WORKFLOW_FILES_QUERY,
      { owner: parts.owner, name: parts.repo, folder: `${branch}:${WORKFLOWS_FOLDER}` },
      WorkflowFilesSchema,
    ),
    { repository: null },
  );

  const entries = workflows.repository?.object?.entries ?? [];

  return {
    required,
    pullRequestActions: entries.some(
      (entry) =>
        WORKFLOW_FILE.test(entry.name) && workflowRunsOnPullRequests(entry.object?.text ?? ""),
    ),
  };
});

function workflowRunsOnPullRequests(text: string): boolean {
  const parsed = Result.try(() => parseYaml(text));

  if (Result.isFailure(parsed)) return false;

  const triggers = Option.firstSomeOf([
    Option.map(decodeTriggerName(parsed.success), ({ on }) => [on]),
    Option.map(decodeTriggerNames(parsed.success), ({ on }) => on),
    Option.map(decodeTriggerMap(parsed.success), ({ on }) => Object.keys(on)),
  ]);

  return Option.exists(triggers, (names) => names.some((name) => PULL_REQUEST_TRIGGERS.has(name)));
}

export function headCiRan(checks: HeadChecks, rule: HeadCiRule): boolean {
  if (!checks.any || checks.pending) return false;

  if (rule.required.length > 0) {
    return rule.required.every((name) => checks.checks.some((check) => check.name === name));
  }

  return !rule.pullRequestActions || checks.actionsSuite;
}

export function checkSummaryOf(
  bearer: GitHubBearer,
  fullName: string,
  sha: string,
): Read<CheckSummary> {
  return Effect.map(headChecksOf(bearer, fullName, sha), checkSummaryOfHead);
}

function changedFileOf(file: (typeof PullRequestFilesSchema.Type)[number]): AgentChangedFile {
  const status = GITHUB_FILE_STATUS.get(file.status) ?? CHANGED_FILE_STATUS.MODIFIED;
  const movedOnly = status === CHANGED_FILE_STATUS.RENAMED && file.changes === 0;
  const patch = file.patch ?? (movedOnly ? "" : null);

  const omitted =
    patch === null
      ? file.changes === 0
        ? PATCH_OMITTED.BINARY
        : PATCH_OMITTED.TOO_LARGE
      : patch.length > CHANGES_BOUNDS.MAX_PATCH_CHARS
        ? PATCH_OMITTED.TOO_LARGE
        : null;

  return {
    path: file.filename,
    previousPath: file.previous_filename ?? null,
    status,
    additions: file.additions,
    deletions: file.deletions,
    patch: omitted === null ? patch : null,
    omitted,
    ...(status === CHANGED_FILE_STATUS.DELETED || file.sha == null || !GIT_OBJECT.test(file.sha)
      ? undefined
      : { blobSha: file.sha }),
  };
}

export interface PullRequestFiles {
  readonly files: readonly AgentChangedFile[];
  readonly truncated: boolean;
}

export const pullRequestFiles = /* @__PURE__ */ Effect.fn("web/pullRequestFiles")(function* (
  bearer: GitHubBearer,
  fullName: string,
  pullRequest: { readonly number: number; readonly changedFiles: number },
): Effect.fn.Return<PullRequestFiles, PullRequestReadFailure> {
  const listing = bearer.client.paginate(
    "GET /repos/{owner}/{repo}/pulls/{pull_number}/files",
    { ...repositoryParts(fullName), pull_number: pullRequest.number, per_page: FILES_PER_PAGE },
    cutAt(Math.ceil(CHANGES_BOUNDS.MAX_FILES / FILES_PER_PAGE)),
  );

  const read = yield* readOptional(githubRead(listed(listing), PullRequestFilesSchema));
  const files = Option.getOrElse(read, () => []).map(changedFileOf);
  const kept = files.slice(0, CHANGES_BOUNDS.MAX_FILES);

  return { files: kept, truncated: pullRequest.changedFiles > kept.length };
});

const PullRequestCommitsSchema = Schema.Array(
  Schema.Struct({ commit: Schema.Struct({ message: Schema.String }) }),
);

const MAX_COMMIT_MESSAGES = 100;

export function pullRequestCommitMessages(
  bearer: GitHubBearer,
  fullName: string,
  number: number,
): Read<readonly string[]> {
  const request = bearer.client.request("GET /repos/{owner}/{repo}/pulls/{pull_number}/commits", {
    ...repositoryParts(fullName),
    pull_number: number,
    per_page: MAX_COMMIT_MESSAGES,
  });

  return Effect.map(readOptional(githubRead(request, PullRequestCommitsSchema)), (read) =>
    Option.getOrElse(read, () => []).map(({ commit }) => commit.message),
  );
}

const CompareSchema = Schema.Struct({ merge_base_commit: Schema.Struct({ sha: Schema.String }) });

export interface ReadCommits {
  readonly headSha?: string;
  readonly baseSha?: string;
}

function readAtBase(file: AgentChangedFile): boolean {
  if (file.status === CHANGED_FILE_STATUS.ADDED) return false;

  return (
    imageTypeOfPath(file.previousPath ?? file.path) !== undefined ||
    file.omitted === PATCH_OMITTED.TOO_LARGE
  );
}

export const readCommits = /* @__PURE__ */ Effect.fn("web/readCommits")(function* (
  bearer: GitHubBearer,
  fullName: string,
  pullRequest: Option.Option<Pick<GitHubPullRequest, "headSha" | "baseSha">>,
  files: readonly AgentChangedFile[],
): Effect.fn.Return<ReadCommits> {
  if (Option.isNone(pullRequest)) return {};
  const { headSha, baseSha } = pullRequest.value;

  if (baseSha === undefined || !files.some(readAtBase)) return { headSha };

  const request = bearer.client.request("GET /repos/{owner}/{repo}/compare/{basehead}", {
    ...repositoryParts(fullName),
    basehead: `${baseSha}...${headSha}`,
    per_page: 1,
  });

  const compared = yield* readOptional(githubRead(request, CompareSchema)).pipe(
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(`a pull request's merge base could not be read: ${failure._tag}`),
        Option.none(),
      ),
    ),
  );

  return Option.match(compared, {
    onNone: () => ({ headSha }),
    onSome: (compare) => ({ headSha, baseSha: compare.merge_base_commit.sha }),
  });
});

export interface GitHubAccount {
  readonly id: number;
  readonly login: string;
  readonly bot: boolean;
  readonly avatarUrl: string | undefined;
}

export interface GitHubReviewer {
  readonly account: GitHubAccount;
  readonly state: ReviewState;
}

export interface GitHubReviewComment {
  readonly account: GitHubAccount;
  readonly state: ReviewState;
  readonly excerpt: string;
  readonly at: number;
}

export interface PullRequestPeople {
  readonly author: GitHubAccount | undefined;
  readonly reviewers: readonly GitHubReviewer[];
  readonly comments: readonly GitHubReviewComment[];
}

function accountOf(record: typeof GitHubAccountSchema.Type): GitHubAccount {
  return {
    id: record.id,
    login: record.login,
    bot: record.type === GITHUB_BOT_TYPE || record.login.endsWith(BOT_LOGIN_SUFFIX),
    avatarUrl: githubAvatarUrl(record.avatar_url),
  };
}

function distinctAccounts(accounts: readonly GitHubAccount[]): readonly GitHubAccount[] {
  const seen = new Map<number, GitHubAccount>();

  for (const account of accounts) if (!seen.has(account.id)) seen.set(account.id, account);

  return [...seen.values()].slice(0, CHANGES_BOUNDS.MAX_PEOPLE);
}

function excerptOf(body: string): string {
  return body.replace(/\s+/gu, " ").trim().slice(0, CHANGES_BOUNDS.MAX_EXCERPT_CHARS).trimEnd();
}

function reviewersOf(
  reviews: typeof ReviewsSchema.Type,
  requested: readonly GitHubAccount[],
): readonly GitHubReviewer[] {
  const standing = new Map<number, GitHubReviewer>();

  for (const review of reviews) {
    const state = GITHUB_REVIEW_STATE.get(review.state);

    if (review.user === null || state === undefined) continue;
    const account = accountOf(review.user);
    const held = standing.get(account.id);

    if (state === REVIEW_STATE.COMMENTED && held !== undefined) continue;
    standing.set(account.id, { account, state });
  }

  for (const account of requested)
    standing.set(account.id, { account, state: REVIEW_STATE.REQUESTED });

  return [...standing.values()].slice(0, CHANGES_BOUNDS.MAX_PEOPLE);
}

function commentsOf(reviews: typeof ReviewsSchema.Type): readonly GitHubReviewComment[] {
  return reviews
    .flatMap((review) => {
      const state = GITHUB_REVIEW_STATE.get(review.state);
      const words = review.body?.trim() ?? "";

      if (review.user === null || state === undefined || words === "") return [];
      const at = Date.parse(review.submitted_at ?? "");

      return [
        {
          account: accountOf(review.user),
          state,
          excerpt: excerptOf(words),
          at: Number.isNaN(at) ? 0 : at,
        },
      ];
    })
    .slice(-CHANGES_BOUNDS.MAX_PEOPLE);
}

const NOBODY: PullRequestPeople = {
  author: undefined,
  reviewers: [],
  comments: [],
};

function everyPage<A, I>(
  listing: Effect.Effect<ReadonlyArray<I>, GitHubFailure>,
  schema: Schema.Decoder<readonly A[]>,
): Read<readonly A[]> {
  return Effect.map(readOptional(githubRead(listed(listing), schema)), (read) =>
    Option.getOrElse(read, () => []),
  );
}

export const pullRequestPeople = /* @__PURE__ */ Effect.fn("web/pullRequestPeople")(function* (
  bearer: GitHubBearer,
  fullName: string,
  number: number,
): Effect.fn.Return<PullRequestPeople, PullRequestReadFailure> {
  const pullRequest = { ...repositoryParts(fullName), pull_number: number };

  const [pull, reviews] = yield* Effect.all(
    [
      readOptional(
        githubRead(
          bearer.client.request("GET /repos/{owner}/{repo}/pulls/{pull_number}", pullRequest),
          PullRequestPeopleSchema,
        ),
      ),
      everyPage(
        bearer.client.paginate(
          "GET /repos/{owner}/{repo}/pulls/{pull_number}/reviews",
          { ...pullRequest, per_page: PEOPLE_PER_PAGE },
          cutAt(PEOPLE_MAX_PAGES.REVIEWS),
        ),
        ReviewsSchema,
      ),
    ],
    { concurrency: "unbounded" },
  );

  if (Option.isNone(pull)) return NOBODY;
  const requested = (pull.value.requested_reviewers ?? []).map(accountOf);

  return {
    author: pull.value.user === null ? undefined : accountOf(pull.value.user),
    reviewers: reviewersOf(reviews, requested),
    comments: commentsOf(reviews),
  };
});

export interface GitHubReviewLineComment {
  readonly path: string;
  readonly line: number | undefined;
  readonly body: string;
  readonly html: string | undefined;
  readonly url: string;
}

const ReviewLineCommentsSchema = Schema.Array(
  Schema.Struct({
    path: Schema.String,
    line: Schema.optionalKey(Schema.NullOr(Schema.Number)),
    original_line: Schema.optionalKey(Schema.NullOr(Schema.Number)),
    body: Schema.String,
    body_html: Schema.optionalKey(Schema.NullOr(Schema.String)),
    html_url: Schema.String,
  }),
);

const REVIEW_COMMENTS_MAX_PAGES = 3;

export const reviewLineComments = /* @__PURE__ */ Effect.fn("web/reviewLineComments")(function* (
  bearer: GitHubBearer,
  fullName: string,
  number: number,
  reviewId: number,
): Effect.fn.Return<readonly GitHubReviewLineComment[], PullRequestReadFailure> {
  const comments = yield* everyPage(
    bearer.client.paginate(
      "GET /repos/{owner}/{repo}/pulls/{pull_number}/reviews/{review_id}/comments",
      {
        ...repositoryParts(fullName),
        pull_number: number,
        review_id: reviewId,
        per_page: PEOPLE_PER_PAGE,
        headers: WITH_RENDERING,
      },
      cutAt(REVIEW_COMMENTS_MAX_PAGES),
    ),
    ReviewLineCommentsSchema,
  );

  return comments.map((comment) => ({
    path: comment.path,
    line: comment.line ?? comment.original_line ?? undefined,
    body: comment.body,
    html: renderingOf(comment.body_html),
    url: comment.html_url,
  }));
});

const RenderedBodySchema = Schema.Struct({
  body_html: Schema.optionalKey(Schema.NullOr(Schema.String)),
});

const SIGNED_UPLOAD =
  /(https:\/\/private-user-images\.githubusercontent\.com\/[^"'\s?#<>]*)\?[^"'\s#<>]*/gu;

function renderingOf(html: string | null | undefined): string | undefined {
  const rendered = html?.trim().replace(SIGNED_UPLOAD, "$1") ?? "";

  return rendered === "" ? undefined : rendered;
}

export const RENDERED_BODY = {
  ISSUE_COMMENT: "issue-comment",
  REVIEW: "review",
} as const;

export type RenderedBody =
  | { readonly kind: typeof RENDERED_BODY.ISSUE_COMMENT; readonly commentId: number }
  | {
      readonly kind: typeof RENDERED_BODY.REVIEW;
      readonly number: number;
      readonly reviewId: number;
    };

function renderedBodyRead(bearer: GitHubBearer, fullName: string, body: RenderedBody) {
  const repository = repositoryParts(fullName);

  return body.kind === RENDERED_BODY.ISSUE_COMMENT
    ? bearer.client.request("GET /repos/{owner}/{repo}/issues/comments/{comment_id}", {
        ...repository,
        comment_id: body.commentId,
        headers: WITH_RENDERING,
      })
    : bearer.client.request("GET /repos/{owner}/{repo}/pulls/{pull_number}/reviews/{review_id}", {
        ...repository,
        pull_number: body.number,
        review_id: body.reviewId,
        headers: WITH_RENDERING,
      });
}

export const renderedBody = /* @__PURE__ */ Effect.fn("web/renderedBody")(function* (
  bearer: GitHubBearer,
  fullName: string,
  body: RenderedBody,
): Effect.fn.Return<Option.Option<string>, PullRequestReadFailure> {
  const read = yield* readOptional(
    githubRead(renderedBodyRead(bearer, fullName, body), RenderedBodySchema),
  );

  return Option.flatMap(read, (each) => Option.fromNullishOr(renderingOf(each.body_html)));
});

const FULL_MEDIA_TYPE = "application/vnd.github.full+json";

const WITH_RENDERING = { accept: FULL_MEDIA_TYPE } as const;

const TeamSchema = Schema.Struct({ slug: Schema.String, name: Schema.String });

type GitHubTeam = typeof TeamSchema.Type;

const OverviewPullSchema = Schema.Struct({
  ...PullRequestSchema.fields,
  body: Schema.NullOr(Schema.String),
  body_html: Schema.optionalKey(Schema.NullOr(Schema.String)),
  head: Schema.Struct({
    ref: Schema.String,
    sha: Schema.String,
    repo: Schema.optionalKey(
      Schema.NullOr(
        Schema.Struct({
          id: Schema.Number,
          owner: Schema.optionalKey(Schema.Struct({ login: Schema.String })),
        }),
      ),
    ),
  }),
  base: Schema.Struct({
    ref: Schema.String,
    repo: Schema.optionalKey(Schema.NullOr(Schema.Struct({ id: Schema.Number }))),
  }),
  created_at: Schema.String,
  merged_at: Schema.NullOr(Schema.String),
  mergeable_state: Schema.optionalKey(Schema.String),
  user: Schema.NullOr(GitHubAccountSchema),
  requested_reviewers: Schema.optionalKey(Schema.Array(GitHubAccountSchema)),
  requested_teams: Schema.optionalKey(Schema.Array(TeamSchema)),
});

const ListedCheckRunsSchema = Schema.Struct({
  check_runs: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      status: Schema.String,
      conclusion: Schema.NullOr(Schema.String),
      html_url: Schema.NullOr(Schema.String),
      details_url: Schema.optionalKey(Schema.NullOr(Schema.String)),
      started_at: Schema.NullOr(Schema.String),
      completed_at: Schema.NullOr(Schema.String),
      app: Schema.NullOr(Schema.Struct({ id: Schema.Number, name: Schema.String })),
    }),
  ),
});

const ListedStatusesSchema = Schema.Struct({
  statuses: Schema.Array(
    Schema.Struct({
      context: Schema.String,
      state: Schema.String,
      target_url: Schema.NullOr(Schema.String),
      created_at: Schema.String,
      updated_at: Schema.String,
      avatar_url: Schema.optionalKey(Schema.NullOr(Schema.String)),
    }),
  ),
});

const ReactionRollupSchema = Schema.Struct({
  "+1": Schema.optionalKey(Schema.Number),
  "-1": Schema.optionalKey(Schema.Number),
  laugh: Schema.optionalKey(Schema.Number),
  hooray: Schema.optionalKey(Schema.Number),
  confused: Schema.optionalKey(Schema.Number),
  heart: Schema.optionalKey(Schema.Number),
  rocket: Schema.optionalKey(Schema.Number),
  eyes: Schema.optionalKey(Schema.Number),
});

type ReactionRollup = typeof ReactionRollupSchema.Type;

const ROLLUP_KEY = {
  [REACTION.THUMBS_UP]: "+1",
  [REACTION.THUMBS_DOWN]: "-1",
  [REACTION.LAUGH]: "laugh",
  [REACTION.HOORAY]: "hooray",
  [REACTION.CONFUSED]: "confused",
  [REACTION.HEART]: "heart",
  [REACTION.ROCKET]: "rocket",
  [REACTION.EYES]: "eyes",
} as const satisfies Record<Reaction, keyof ReactionRollup>;

const IssueCommentsSchema = Schema.Array(
  Schema.Struct({
    id: Schema.optionalKey(Schema.Number),
    user: Schema.NullOr(GitHubAccountSchema),
    body: Schema.optionalKey(Schema.NullOr(Schema.String)),
    body_html: Schema.optionalKey(Schema.NullOr(Schema.String)),
    created_at: Schema.String,
    html_url: Schema.String,
    node_id: Schema.optionalKey(Schema.String),
    last_edited_at: Schema.optionalKey(Schema.NullOr(Schema.String)),
    reactions: Schema.optionalKey(ReactionRollupSchema),
  }),
);

const COMMENTS_MAX_PAGES = 10;

const GITHUB_MERGE_STATE = new Map<string, MergeState>([
  ["clean", MERGE_STATE.CLEAN],
  ["has_hooks", MERGE_STATE.CLEAN],
  ["unstable", MERGE_STATE.UNSTABLE],
  ["blocked", MERGE_STATE.BLOCKED],
  ["behind", MERGE_STATE.BEHIND],
  ["dirty", MERGE_STATE.CONFLICTS],
  ["draft", MERGE_STATE.DRAFT],
]);

const SKIPPED_CONCLUSIONS: ReadonlySet<string> = new Set(["skipped", "neutral", "stale"]);

const SUCCESS = "success";

export interface GitHubOverviewPullRequest {
  readonly pullRequest: GitHubPullRequest;
  readonly body: string;
  readonly html: string;
  readonly base: string;
  readonly head: string;
  readonly headOwner?: string;
  readonly createdAt: number;
  readonly mergedAt: number | null;
  readonly merge: MergeState;
  readonly author: GitHubAccount | undefined;
  readonly requested: readonly GitHubAccount[];
  readonly requestedTeams: readonly GitHubTeam[];
  readonly labels: readonly GitHubLabel[];
  readonly stack: readonly StackEntry[];
}

export interface GitHubOverviewRead {
  readonly overview: GitHubOverviewPullRequest;
  readonly merging: Option.Option<PullRequestMerging> | undefined;
}

export interface GitHubOverviewConversation {
  readonly reviewers: readonly GitHubReviewer[];
  readonly conversation: readonly (GitHubConversationEntry & { readonly id?: string })[];
  readonly earlier: number;
  readonly cursor?: string;
  readonly after?: string;
  readonly descriptionReactions: readonly GitHubReaction[];
  readonly descriptionSubject: string | undefined;
  readonly descriptionEditedAt?: number;
}

export interface GitHubReaction {
  readonly content: Reaction;
  readonly count: number;
  readonly accounts: readonly GitHubAccount[] | undefined;
  readonly mine: boolean | undefined;
}

export interface ViewerReads {
  readonly given: ReadonlyMap<string, ReadonlySet<Reaction>>;
  readonly editable: ReadonlyMap<string, boolean>;
}

interface GitHubConversationEntry {
  readonly kind: (typeof CONVERSATION_ENTRY)[keyof typeof CONVERSATION_ENTRY];
  readonly account: GitHubAccount;
  readonly state: ReviewState | undefined;
  readonly html: string | null;
  readonly body: string;
  readonly markdown?: string;
  readonly at: number;
  readonly url: string;
  readonly threads: readonly GitHubReviewThread[];
  readonly reactions: readonly GitHubReaction[];
  readonly subject: string | undefined;
  readonly editable?: boolean;
  readonly editedAt?: number;
}

interface GitHubThreadComment {
  readonly account: GitHubAccount;
  readonly html: string | null;
  readonly body: string;
  readonly markdown?: string;
  readonly at: number;
  readonly url: string;
  readonly reactions: readonly GitHubReaction[];
  readonly subject: string | undefined;
  readonly editable?: boolean;
  readonly editedAt?: number;
}

interface GitHubReviewThread {
  readonly reviewId: number | null;
  readonly id: string;
  readonly path: string;
  readonly line: number | null;
  readonly startLine: number | null;
  readonly originalLine: number | null;
  readonly originalStartLine: number | null;
  readonly side: DiffSide;
  readonly startSide: DiffSide | null;
  readonly diffHunk: string;
  readonly resolved: boolean;
  readonly outdated: boolean;
  readonly comments: readonly GitHubThreadComment[];
  readonly more: number;
}

function timeOf(spelled: string | null | undefined): number | null {
  const at = Date.parse(spelled ?? "");

  return Number.isNaN(at) ? null : at;
}

function editedAtOf(spelled: string | null | undefined): { readonly editedAt?: number } {
  const at = timeOf(spelled);

  return at === null ? {} : { editedAt: at };
}

function nameOf(name: string): string {
  return name.slice(0, OVERVIEW_BOUNDS.MAX_NAME_CHARS);
}

function runStateOf(status: string, conclusion: string | null): CheckState {
  if (status !== COMPLETED || conclusion === null) return CHECK_STATE.PENDING;

  if (conclusion === SUCCESS) return CHECK_STATE.PASSED;

  return SKIPPED_CONCLUSIONS.has(conclusion) ? CHECK_STATE.SKIPPED : CHECK_STATE.FAILED;
}

function statusStateOf(state: string): CheckState {
  if (state === SUCCESS) return CHECK_STATE.PASSED;

  return FAILING_STATUS_STATES.has(state) ? CHECK_STATE.FAILED : CHECK_STATE.PENDING;
}

function checkAvatarOf(spelled: string | null | undefined): string | undefined {
  if (spelled === null || spelled === undefined) return undefined;

  return githubAvatarUrl(spelled) ?? (githubImageOf(spelled) === undefined ? undefined : spelled);
}

function withAvatar(check: PullRequestCheck, avatarUrl: string | undefined): PullRequestCheck {
  return avatarUrl === undefined ? check : { ...check, avatarUrl };
}

const CHECK_RANK = {
  [CHECK_STATE.FAILED]: 0,
  [CHECK_STATE.PENDING]: 1,
  [CHECK_STATE.PASSED]: 2,
  [CHECK_STATE.SKIPPED]: 3,
} as const satisfies Record<CheckState, number>;

function pullHeadRef(number: number): string {
  return `refs/pull/${number}/head`;
}

export function pullRequestChecks(
  bearer: GitHubBearer,
  fullName: string,
  number: number,
): Read<readonly PullRequestCheck[]> {
  const commit = {
    ...repositoryParts(fullName),
    ref: pullHeadRef(number),
    per_page: CHECKS_PER_PAGE,
  };

  const runs = readListed(
    "check runs",
    bearer.client.request("GET /repos/{owner}/{repo}/commits/{ref}/check-runs", commit),
    ListedCheckRunsSchema,
    (answer): readonly PullRequestCheck[] =>
      answer.check_runs.map((run) =>
        withAvatar(
          {
            name: nameOf(run.name),
            app: run.app === null ? null : nameOf(run.app.name),
            state: runStateOf(run.status, run.conclusion),
            url: run.html_url ?? run.details_url ?? null,
            startedAt: timeOf(run.started_at),
            completedAt: timeOf(run.completed_at),
          },
          run.app === null ? undefined : githubAppAvatarUrl(run.app.id),
        ),
      ),
  );

  const statuses = readListed(
    "commit statuses",
    bearer.client.request("GET /repos/{owner}/{repo}/commits/{ref}/status", commit),
    ListedStatusesSchema,
    (answer): readonly PullRequestCheck[] =>
      answer.statuses.map((status) => {
        const state = statusStateOf(status.state);

        const check: PullRequestCheck = {
          name: nameOf(status.context),
          app: null,
          state,
          url: status.target_url,
          startedAt: timeOf(status.created_at),
          completedAt: state === CHECK_STATE.PENDING ? null : timeOf(status.updated_at),
        };

        return withAvatar(check, checkAvatarOf(status.avatar_url));
      }),
  );

  return Effect.map(Effect.all([runs, statuses], { concurrency: "unbounded" }), ([a, b]) =>
    [...a, ...b]
      .sort((one, other) => CHECK_RANK[one.state] - CHECK_RANK[other.state])
      .slice(0, OVERVIEW_BOUNDS.MAX_CHECKS),
  );
}

function readListed<A>(
  what: string,
  request: Effect.Effect<{ readonly data: unknown }, GitHubFailure>,
  schema: Schema.Decoder<A>,
  checksOf: (answer: A) => readonly PullRequestCheck[],
): Read<readonly PullRequestCheck[]> {
  const none: readonly PullRequestCheck[] = [];

  return githubRead(request, schema).pipe(
    Effect.map(checksOf),
    Effect.catchTag("GitHubNotFound", () => Effect.succeed(none)),
    Effect.catchTag("GitHubForbidden", () =>
      Effect.as(
        Effect.logWarning(`the GitHub App may not read a head's ${what}; none are listed`),
        none,
      ),
    ),
  );
}

interface EntryWords {
  readonly html: string | null;
  readonly body: string;
  readonly markdown?: string;
  readonly said: boolean;
}

function wordsOf(body: string | null | undefined, html: string | null | undefined): EntryWords {
  const words = body?.trim() ?? "";
  const rendered = html?.trim() ?? "";

  if (rendered === "") return { html: null, body: words, said: words !== "" };

  return words === ""
    ? { html: rendered, body: "", said: false }
    : { html: rendered, body: "", markdown: words, said: true };
}

const ENTRY_FIELDS = `databaseId id author { __typename login avatarUrl ... on User { databaseId } ... on Bot { databaseId } } body createdAt lastEditedAt url`;

const OLDER_COMMENTS_QUERY = `query ConversationComments($owner: String!, $name: String!, $number: Int!, $before: String!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      comments(last: ${OVERVIEW_BOUNDS.MAX_ENTRIES}, before: $before) {
        pageInfo { hasPreviousPage startCursor }
        nodes { ${ENTRY_FIELDS} bodyHTML reactionGroups { content reactors { totalCount } } }
      }
    }
  }
}`;

const OLDER_REVIEWS_QUERY = `query ConversationReviews($owner: String!, $name: String!, $number: Int!, $before: String!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      reviews(last: ${OVERVIEW_BOUNDS.MAX_ENTRIES}, before: $before) {
        pageInfo { hasPreviousPage startCursor }
        nodes { ${ENTRY_FIELDS} state submittedAt bodyHTML }
      }
    }
  }
}`;

const CONVERSATION_QUERY = `query Conversation($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      id
      lastEditedAt
      reactionGroups { ...Reaction }
      comments(last: ${OVERVIEW_BOUNDS.MAX_ENTRIES}) {
        pageInfo { hasPreviousPage startCursor }
        nodes { ${ENTRY_FIELDS} bodyHTML reactionGroups { ...Reaction } }
      }
      reviews(last: ${OVERVIEW_BOUNDS.MAX_ENTRIES}) {
        pageInfo { hasPreviousPage startCursor }
        nodes { ${ENTRY_FIELDS} state submittedAt bodyHTML reactionGroups { ...Reaction } }
      }
      reviewThreads(last: ${OVERVIEW_BOUNDS.MAX_THREADS}) {
        totalCount
        nodes {
          id
          path
          line
          startLine
          originalLine
          originalStartLine
          diffSide
          startDiffSide
          isResolved
          isOutdated
          comments(first: ${OVERVIEW_BOUNDS.MAX_THREAD_COMMENTS}) {
            totalCount
            nodes {
              author { __typename login avatarUrl ... on User { databaseId } ... on Bot { databaseId } }
              body
              bodyHTML
              createdAt
              lastEditedAt
              url
              diffHunk
              pullRequestReview { databaseId state }
              id
              reactionGroups { content reactors { totalCount } }
            }
          }
        }
      }
    }
  }
}

fragment Reaction on ReactionGroup {
  content
  reactors(first: ${OVERVIEW_BOUNDS.MAX_REACTORS}) {
    totalCount
    nodes {
      __typename
      ... on Actor { login avatarUrl }
      ... on User { databaseId }
      ... on Bot { databaseId }
    }
  }
}`;

const STACK_CANDIDATES = 100;

const STACK_PAGES = 5;

const GRAPHQL_BOT = "Bot";
const GRAPHQL_LEFT = "LEFT";

const GRAPHQL_PENDING = "PENDING";

const GHOST: GitHubAccount = { id: 10_137, login: "ghost", bot: false, avatarUrl: undefined };

const GRAPHQL_REACTION_CONTENT = {
  THUMBS_UP: "THUMBS_UP",
  THUMBS_DOWN: "THUMBS_DOWN",
  LAUGH: "LAUGH",
  HOORAY: "HOORAY",
  CONFUSED: "CONFUSED",
  HEART: "HEART",
  ROCKET: "ROCKET",
  EYES: "EYES",
} as const;

type GraphqlReactionContent =
  (typeof GRAPHQL_REACTION_CONTENT)[keyof typeof GRAPHQL_REACTION_CONTENT];

export const GRAPHQL_REACTION_OF = {
  [REACTION.THUMBS_UP]: GRAPHQL_REACTION_CONTENT.THUMBS_UP,
  [REACTION.THUMBS_DOWN]: GRAPHQL_REACTION_CONTENT.THUMBS_DOWN,
  [REACTION.LAUGH]: GRAPHQL_REACTION_CONTENT.LAUGH,
  [REACTION.HOORAY]: GRAPHQL_REACTION_CONTENT.HOORAY,
  [REACTION.CONFUSED]: GRAPHQL_REACTION_CONTENT.CONFUSED,
  [REACTION.HEART]: GRAPHQL_REACTION_CONTENT.HEART,
  [REACTION.ROCKET]: GRAPHQL_REACTION_CONTENT.ROCKET,
  [REACTION.EYES]: GRAPHQL_REACTION_CONTENT.EYES,
} as const satisfies Record<Reaction, GraphqlReactionContent>;

const GRAPHQL_REACTION = new Map<string, Reaction>(
  Object.values(REACTION).map((reaction) => [GRAPHQL_REACTION_OF[reaction], reaction]),
);

const REACTION_ORDER: readonly Reaction[] = Object.values(REACTION);

const GraphActorSchema = Schema.Struct({
  __typename: Schema.String,
  login: Schema.String,
  avatarUrl: Schema.optionalKey(Schema.String),
  databaseId: Schema.optionalKey(Schema.NullOr(Schema.Number)),
});

const ReactionGroupSchema = Schema.Struct({
  content: Schema.String,
  reactors: Schema.Struct({
    totalCount: Schema.Number,
    nodes: Schema.optionalKey(Schema.Array(Schema.NullOr(GraphActorSchema))),
  }),
});

const ReactionGroupsSchema = Schema.optionalKey(Schema.NullOr(Schema.Array(ReactionGroupSchema)));

const ReactedSchema = Schema.Struct({
  databaseId: Schema.NullOr(Schema.Number),
  reactionGroups: ReactionGroupsSchema,
});

const PageInfoSchema = Schema.Struct({
  hasPreviousPage: Schema.Boolean,
  startCursor: Schema.NullOr(Schema.String),
});

const GraphCommentSchema = Schema.Struct({
  databaseId: Schema.NullOr(Schema.Number),
  id: Schema.optionalKey(Schema.String),
  author: Schema.NullOr(GraphActorSchema),
  body: Schema.String,
  createdAt: Schema.String,
  lastEditedAt: Schema.optionalKey(Schema.NullOr(Schema.String)),
  url: Schema.String,
  bodyHTML: Schema.optionalKey(Schema.String),
  reactionGroups: ReactionGroupsSchema,
});

const GraphReviewSchema = Schema.Struct({
  ...GraphCommentSchema.fields,
  state: Schema.String,
  submittedAt: Schema.NullOr(Schema.String),
});

const GraphCommentsSchema = Schema.Struct({
  pageInfo: PageInfoSchema,
  nodes: Schema.Array(Schema.NullOr(GraphCommentSchema)),
});

const GraphReviewsSchema = Schema.Struct({
  pageInfo: PageInfoSchema,
  nodes: Schema.Array(Schema.NullOr(GraphReviewSchema)),
});

const OlderCommentsAnswerSchema = Schema.Struct({
  repository: Schema.NullOr(
    Schema.Struct({
      pullRequest: Schema.NullOr(Schema.Struct({ comments: GraphCommentsSchema })),
    }),
  ),
});

const OlderReviewsAnswerSchema = Schema.Struct({
  repository: Schema.NullOr(
    Schema.Struct({
      pullRequest: Schema.NullOr(Schema.Struct({ reviews: GraphReviewsSchema })),
    }),
  ),
});

const ThreadCommentSchema = Schema.Struct({
  author: Schema.NullOr(GraphActorSchema),
  body: Schema.String,
  bodyHTML: Schema.optionalKey(Schema.NullOr(Schema.String)),
  createdAt: Schema.String,
  lastEditedAt: Schema.optionalKey(Schema.NullOr(Schema.String)),
  url: Schema.String,
  diffHunk: Schema.optionalKey(Schema.NullOr(Schema.String)),
  pullRequestReview: Schema.optionalKey(
    Schema.NullOr(
      Schema.Struct({ databaseId: Schema.NullOr(Schema.Number), state: Schema.String }),
    ),
  ),
  id: Schema.optionalKey(Schema.String),
  reactionGroups: ReactionGroupsSchema,
});

const ThreadSchema = Schema.Struct({
  id: Schema.String,
  path: Schema.String,
  line: Schema.NullOr(Schema.Number),
  startLine: Schema.NullOr(Schema.Number),
  originalLine: Schema.NullOr(Schema.Number),
  originalStartLine: Schema.NullOr(Schema.Number),
  diffSide: Schema.String,
  startDiffSide: Schema.NullOr(Schema.String),
  isResolved: Schema.Boolean,
  isOutdated: Schema.Boolean,
  comments: Schema.Struct({
    totalCount: Schema.Number,
    nodes: Schema.Array(Schema.NullOr(ThreadCommentSchema)),
  }),
});

const ConversationAnswerSchema = Schema.Struct({
  repository: Schema.NullOr(
    Schema.Struct({
      pullRequest: Schema.NullOr(
        Schema.Struct({
          id: Schema.optionalKey(Schema.String),
          lastEditedAt: Schema.optionalKey(Schema.NullOr(Schema.String)),
          reactionGroups: ReactionGroupsSchema,
          comments: GraphCommentsSchema,
          reviews: GraphReviewsSchema,
          reviewThreads: Schema.Struct({
            totalCount: Schema.Number,
            nodes: Schema.Array(Schema.NullOr(ThreadSchema)),
          }),
        }),
      ),
    }),
  ),
});

type ReactionsById = ReadonlyMap<number, readonly GitHubReaction[]>;

interface ReadGraph {
  readonly threads: readonly GitHubReviewThread[];
  readonly left: number;
  readonly descriptionReactions: readonly GitHubReaction[];
  readonly descriptionSubject: string | undefined;
  readonly descriptionEditedAt: number | null;
  readonly commentReactions: ReactionsById;
  readonly reviewReactions: ReactionsById;
}

const NO_GRAPH: ReadGraph = {
  threads: [],
  left: 0,
  descriptionReactions: [],
  descriptionSubject: undefined,
  descriptionEditedAt: null,
  commentReactions: new Map(),
  reviewReactions: new Map(),
};

function threadAccountOf(author: typeof GraphActorSchema.Type | null): GitHubAccount {
  if (author === null) return GHOST;
  const bot = author.__typename === GRAPHQL_BOT;

  return {
    id: author.databaseId ?? 0,
    login:
      bot && !author.login.endsWith(BOT_LOGIN_SUFFIX)
        ? `${author.login}${BOT_LOGIN_SUFFIX}`
        : author.login,
    bot,
    avatarUrl: githubAvatarUrl(author.avatarUrl),
  };
}

function reactionsOf(
  groups: readonly (typeof ReactionGroupSchema.Type)[] | null | undefined,
): readonly GitHubReaction[] {
  const given = (groups ?? []).flatMap((group): GitHubReaction[] => {
    const content = GRAPHQL_REACTION.get(group.content);
    const { totalCount, nodes } = group.reactors;

    if (content === undefined || totalCount === 0) return [];
    const accounts = nodes?.flatMap((node) => (node === null ? [] : [threadAccountOf(node)]));

    return [{ content, count: totalCount, accounts, mine: undefined }];
  });

  return given.sort(
    (a, b) => REACTION_ORDER.indexOf(a.content) - REACTION_ORDER.indexOf(b.content),
  );
}

function reactionsById(
  list: { readonly nodes: readonly (typeof ReactedSchema.Type | null)[] } | undefined,
): ReactionsById {
  const byId = new Map<number, readonly GitHubReaction[]>();

  for (const node of list?.nodes ?? []) {
    if (node?.databaseId != null) byId.set(node.databaseId, reactionsOf(node.reactionGroups));
  }

  return byId;
}

function reactionsAt(byId: ReactionsById, id: number | undefined): readonly GitHubReaction[] {
  return (id === undefined ? undefined : byId.get(id)) ?? [];
}

function rolledUpReactions(rollup: ReactionRollup | undefined): readonly GitHubReaction[] {
  if (rollup === undefined) return [];

  return REACTION_ORDER.flatMap((content): GitHubReaction[] => {
    const count = rollup[ROLLUP_KEY[content]] ?? 0;

    return count === 0 ? [] : [{ content, count, accounts: undefined, mine: undefined }];
  });
}

function sideOf(side: string): DiffSide {
  return side === GRAPHQL_LEFT ? DIFF_SIDE.LEFT : DIFF_SIDE.RIGHT;
}

function threadOf(node: typeof ThreadSchema.Type): GitHubReviewThread | undefined {
  const read = node.comments.nodes.flatMap((comment) => (comment === null ? [] : [comment]));
  const published = read.filter((comment) => comment.pullRequestReview?.state !== GRAPHQL_PENDING);
  const [first] = published;

  if (first === undefined) return undefined;

  return {
    reviewId: first.pullRequestReview?.databaseId ?? null,
    id: node.id,
    path: node.path,
    line: node.line,
    startLine: node.startLine,
    originalLine: node.originalLine,
    originalStartLine: node.originalStartLine,
    side: sideOf(node.diffSide),
    startSide: node.startDiffSide === null ? null : sideOf(node.startDiffSide),
    diffHunk: first.diffHunk ?? "",
    resolved: node.isResolved,
    outdated: node.isOutdated,
    comments: published.map((comment) => {
      const { said: _said, ...words } = wordsOf(comment.body, comment.bodyHTML);

      return {
        account: threadAccountOf(comment.author),
        ...words,
        at: timeOf(comment.createdAt) ?? 0,
        url: comment.url,
        reactions: reactionsOf(comment.reactionGroups),
        subject: comment.id,
        ...editedAtOf(comment.lastEditedAt),
      };
    }),
    more: Math.max(0, node.comments.totalCount - read.length),
  };
}

interface ConversationRead {
  readonly comments: typeof IssueCommentsSchema.Type;
  readonly reviews: typeof ReviewsSchema.Type;
  readonly graph: ReadGraph;
}

const NOTHING_SAID: ConversationRead = { comments: [], reviews: [], graph: NO_GRAPH };

function restAccountOf(
  author: typeof GraphActorSchema.Type | null,
): typeof GitHubAccountSchema.Type {
  const account = threadAccountOf(author);
  const type = account.bot ? GITHUB_BOT_TYPE : GITHUB_USER_TYPE;

  return author?.avatarUrl === undefined
    ? { login: account.login, id: account.id, type }
    : { login: account.login, id: account.id, type, avatar_url: author.avatarUrl };
}

function rollupOf(
  groups: (typeof GraphCommentSchema.Type)["reactionGroups"],
): ReactionRollup | undefined {
  if (groups == null) return undefined;

  return Object.fromEntries(
    groups.flatMap((group) => {
      const reaction = GRAPHQL_REACTION.get(group.content);

      return reaction === undefined ? [] : [[ROLLUP_KEY[reaction], group.reactors.totalCount]];
    }),
  );
}

function restCommentOf(
  node: typeof GraphCommentSchema.Type,
): (typeof IssueCommentsSchema.Type)[number] {
  const reactions = rollupOf(node.reactionGroups);

  return {
    ...(node.databaseId === null ? undefined : { id: node.databaseId }),
    user: restAccountOf(node.author),
    body: node.body,
    ...(node.bodyHTML === undefined ? undefined : { body_html: node.bodyHTML }),
    created_at: node.createdAt,
    html_url: node.url,
    ...(node.id === undefined ? undefined : { node_id: node.id }),
    ...(node.lastEditedAt == null ? undefined : { last_edited_at: node.lastEditedAt }),
    ...(reactions === undefined ? undefined : { reactions }),
  };
}

function restReviewOf(node: typeof GraphReviewSchema.Type): (typeof ReviewsSchema.Type)[number] {
  return {
    ...(node.databaseId === null ? undefined : { id: node.databaseId }),
    user: restAccountOf(node.author),
    state: node.state,
    body: node.body,
    submitted_at: node.submittedAt,
    html_url: node.url,
    ...(node.bodyHTML === undefined ? undefined : { body_html: node.bodyHTML }),
    ...(node.id === undefined ? undefined : { node_id: node.id }),
    ...(node.lastEditedAt == null ? undefined : { last_edited_at: node.lastEditedAt }),
  };
}

interface BackPage<Node> {
  readonly pageInfo: typeof PageInfoSchema.Type;
  readonly nodes: readonly (Node | null)[];
}

function pagedBack<Node>(
  newest: BackPage<Node>,
  older: (before: string) => Read<BackPage<Node> | undefined>,
  maxPages: number,
): Read<readonly Node[]> {
  const back = (
    page: BackPage<Node>,
    held: readonly Node[],
    pages: number,
  ): Read<readonly Node[]> => {
    const read = [...page.nodes.flatMap((node) => (node === null ? [] : [node])), ...held];
    const { hasPreviousPage, startCursor } = page.pageInfo;

    if (!hasPreviousPage || startCursor === null || pages >= maxPages) return Effect.succeed(read);

    return Effect.flatMap(older(startCursor), (before) =>
      before === undefined ? Effect.succeed(read) : back(before, read, pages + 1),
    );
  };

  return back(newest, [], 1);
}

function conversationReadOf(
  bearer: GitHubBearer,
  fullName: string,
  number: number,
): Read<ConversationRead> {
  const [owner = "", name = ""] = fullName.split("/");
  const asked = { owner, name, number };

  const olderComments = (before: string) =>
    Effect.map(
      bearer.client.graphql(OLDER_COMMENTS_QUERY, { ...asked, before }, OlderCommentsAnswerSchema),
      (answer) => answer.repository?.pullRequest?.comments,
    );

  const olderReviews = (before: string) =>
    Effect.map(
      bearer.client.graphql(OLDER_REVIEWS_QUERY, { ...asked, before }, OlderReviewsAnswerSchema),
      (answer) => answer.repository?.pullRequest?.reviews,
    );

  return Effect.flatMap(
    bearer.client.graphql(CONVERSATION_QUERY, asked, ConversationAnswerSchema),
    (answer) => {
      const pullRequest = answer.repository?.pullRequest;

      if (pullRequest == null) return Effect.succeed(NOTHING_SAID);
      const listed = pullRequest.reviewThreads;
      const nodes = listed.nodes.flatMap((node) => (node === null ? [] : [node]));

      const graph: ReadGraph = {
        threads: nodes.flatMap((node) => threadOf(node) ?? []),
        left: Math.max(0, listed.totalCount - listed.nodes.length),
        descriptionReactions: reactionsOf(pullRequest.reactionGroups),
        descriptionSubject: pullRequest.id,
        descriptionEditedAt: timeOf(pullRequest.lastEditedAt),
        commentReactions: reactionsById(pullRequest.comments),
        reviewReactions: reactionsById(pullRequest.reviews),
      };

      return Effect.map(
        Effect.all(
          [
            pagedBack(pullRequest.comments, olderComments, COMMENTS_MAX_PAGES),
            pagedBack(pullRequest.reviews, olderReviews, PEOPLE_MAX_PAGES.REVIEWS),
          ],
          { concurrency: "unbounded" },
        ),
        ([comments, reviews]): ConversationRead => ({
          comments: comments.map(restCommentOf),
          reviews: reviews.map(restReviewOf),
          graph,
        }),
      );
    },
  );
}

function threadAt(thread: GitHubReviewThread): number {
  return thread.comments[0]?.at ?? 0;
}

function threadEntryOf(thread: GitHubReviewThread, pageUrl: string): GitHubConversationEntry {
  const first = thread.comments[0];

  return {
    kind: CONVERSATION_ENTRY.REVIEW,
    account: first?.account ?? GHOST,
    state: REVIEW_STATE.COMMENTED,
    html: null,
    body: "",
    at: threadAt(thread),
    url: first?.url ?? pageUrl,
    threads: [thread],
    reactions: [],
    subject: undefined,
  };
}

interface ReadConversation {
  readonly entries: readonly GitHubConversationEntry[];
  readonly left: number;
}

function conversationOf(
  comments: typeof IssueCommentsSchema.Type,
  reviews: typeof ReviewsSchema.Type,
  read: ReadGraph,
  pageUrl: string,
): ReadConversation {
  const byReview = new Map<number, GitHubReviewThread[]>();

  for (const thread of [...read.threads].sort((a, b) => threadAt(a) - threadAt(b))) {
    if (thread.reviewId === null) continue;
    byReview.set(thread.reviewId, [...(byReview.get(thread.reviewId) ?? []), thread]);
  }

  const placed = new Set<number>();

  const said = comments.flatMap((comment): GitHubConversationEntry[] => {
    const { said, ...words } = wordsOf(comment.body, comment.body_html);

    if (comment.user === null || !said) return [];

    return [
      {
        kind: CONVERSATION_ENTRY.COMMENT,
        account: accountOf(comment.user),
        state: undefined,
        ...words,
        at: timeOf(comment.created_at) ?? 0,
        url: comment.html_url,
        threads: [],
        reactions:
          comment.id !== undefined && read.commentReactions.has(comment.id)
            ? reactionsAt(read.commentReactions, comment.id)
            : rolledUpReactions(comment.reactions),
        subject: comment.node_id,
        ...editedAtOf(comment.last_edited_at),
      },
    ];
  });

  const reviewed = reviews.flatMap((review): GitHubConversationEntry[] => {
    const state = GITHUB_REVIEW_STATE.get(review.state);
    const { said, ...words } = wordsOf(review.body, review.body_html);

    if (review.user === null || state === undefined) return [];
    const threads = review.id === undefined ? [] : (byReview.get(review.id) ?? []);

    if (state === REVIEW_STATE.COMMENTED && !said && threads.length === 0) return [];

    if (review.id !== undefined) placed.add(review.id);

    return [
      {
        kind: CONVERSATION_ENTRY.REVIEW,
        account: accountOf(review.user),
        state,
        ...words,
        at: timeOf(review.submitted_at) ?? 0,
        url: review.html_url ?? pageUrl,
        threads,
        reactions: reactionsAt(read.reviewReactions, review.id),
        subject: review.node_id,
        ...editedAtOf(review.last_edited_at),
      },
    ];
  });

  const unplaced = read.threads
    .filter((thread) => thread.reviewId === null || !placed.has(thread.reviewId))
    .map((thread) => threadEntryOf(thread, pageUrl));

  return {
    entries: [...said, ...reviewed, ...unplaced].sort((a, b) => a.at - b.at),
    left: read.left,
  };
}

const OPEN_PULL_REQUESTS_QUERY = `query OpenPullRequests($owner: String!, $name: String!, $number: Int!, $after: String, $merging: Boolean!) {
  repository(owner: $owner, name: $name) {
    pullRequests(states: OPEN, first: ${STACK_CANDIDATES}, after: $after) {
      nodes { number title url isDraft headRefName baseRefName isCrossRepository mergeQueueEntry { position } }
      pageInfo { hasNextPage endCursor }
    }
    ... @include(if: $merging) {
      ${MERGING_FIELDS}
    }
  }
}`;

const OpenPullRequestsSchema = Schema.Struct({
  nodes: Schema.Array(
    Schema.NullOr(
      Schema.Struct({
        number: Schema.Number,
        title: Schema.String,
        url: Schema.String,
        isDraft: Schema.Boolean,
        headRefName: Schema.String,
        baseRefName: Schema.String,
        isCrossRepository: Schema.Boolean,
        mergeQueueEntry: Schema.optional(Schema.NullOr(Schema.Struct({ position: Schema.Number }))),
      }),
    ),
  ),
  pageInfo: Schema.Struct({
    hasNextPage: Schema.Boolean,
    endCursor: Schema.NullOr(Schema.String),
  }),
});

const OpenPullRequestsAnswerSchema = Schema.Struct({
  repository: Schema.NullOr(Schema.Struct({ pullRequests: OpenPullRequestsSchema })),
});

const FirstOpenPageAnswerSchema = Schema.Struct({
  repository: Schema.NullOr(
    Schema.Struct({ pullRequests: OpenPullRequestsSchema, ...MergingFieldsSchema.fields }),
  ),
});

type OpenPullRequestNodes = (typeof OpenPullRequestsSchema.Type)["nodes"];

function candidatesOf(nodes: OpenPullRequestNodes): readonly StackCandidate[] {
  return nodes.flatMap((node) =>
    node === null
      ? []
      : [
          {
            number: node.number,
            title: node.title,
            url: node.url,
            draft: node.isDraft,
            head: node.headRefName,
            base: node.baseRefName,
            crossRepository: node.isCrossRepository,
            ...(node.mergeQueueEntry == null || node.isDraft ? undefined : { queued: true }),
          },
        ],
  );
}

interface OpenListing {
  readonly open: readonly StackCandidate[] | undefined;
  readonly merging: Option.Option<PullRequestMerging> | undefined;
}

function openPullRequestsOf(
  bearer: GitHubBearer,
  fullName: string,
  number: number,
): Effect.Effect<OpenListing> {
  const [owner = "", name = ""] = fullName.split("/");

  const ask = (after: string | null, merging: boolean) => ({ owner, name, number, after, merging });

  const listed = (
    listing: typeof OpenPullRequestsSchema.Type | undefined,
    held: readonly StackCandidate[],
    pages: number,
  ): Effect.Effect<readonly StackCandidate[] | undefined, PullRequestReadFailure> => {
    if (listing === undefined) {
      return Effect.as(
        Effect.logWarning(`GitHub answered no open pull requests of the repository`),
        undefined,
      );
    }

    const read = [...held, ...candidatesOf(listing.nodes)];
    const { hasNextPage, endCursor } = listing.pageInfo;

    if (!hasNextPage || endCursor === null) return Effect.succeed(read);

    if (pages + 1 >= STACK_PAGES) {
      return Effect.as(
        Effect.logWarning(`the repository holds more open pull requests than a stack reads`),
        undefined,
      );
    }

    return bearer.client
      .graphql(OPEN_PULL_REQUESTS_QUERY, ask(endCursor, false), OpenPullRequestsAnswerSchema)
      .pipe(Effect.flatMap((answer) => listed(answer.repository?.pullRequests, read, pages + 1)));
  };

  const unread = (failure: PullRequestReadFailure, what: string) =>
    Effect.as(Effect.logWarning(`${what} were not read: ${failure._tag}`), undefined);

  return bearer.client
    .graphql(OPEN_PULL_REQUESTS_QUERY, ask(null, true), FirstOpenPageAnswerSchema)
    .pipe(
      Effect.flatMap((answer) =>
        Effect.map(
          listed(answer.repository?.pullRequests, [], 0).pipe(
            Effect.catch((failure) => unread(failure, "the repository's open pull requests")),
          ),
          (open): OpenListing => ({ open, merging: mergingOf(answer.repository) }),
        ),
      ),
      Effect.catch((failure) =>
        Effect.as(unread(failure, "the repository's open pull requests"), {
          open: undefined,
          merging: undefined,
        }),
      ),
    );
}

export type OverviewPull = typeof OverviewPullSchema.Type;

export function overviewPullOf(
  bearer: GitHubBearer,
  fullName: string,
  number: number,
): Read<Option.Option<OverviewPull>> {
  return readOptional(
    githubRead(
      bearer.client.request("GET /repos/{owner}/{repo}/pulls/{pull_number}", {
        ...repositoryParts(fullName),
        pull_number: number,
        headers: WITH_RENDERING,
      }),
      OverviewPullSchema,
    ),
  );
}

export function overviewPullSubject(
  pull: OverviewPull,
): Pick<GitHubPullRequest, "number" | "state" | "url"> {
  const { number, state, url } = pullRequestOf(pull);

  return { number, state, url };
}

export const pullRequestOverview = /* @__PURE__ */ Effect.fn("web/pullRequestOverview")(function* (
  bearer: GitHubBearer,
  fullName: string,
  number: number,
  stacked: boolean,
  reached?: OverviewPull,
): Effect.fn.Return<Option.Option<GitHubOverviewRead>, PullRequestReadFailure> {
  const [read, listing] = yield* Effect.all(
    [
      reached === undefined
        ? overviewPullOf(bearer, fullName, number)
        : Effect.succeed(Option.some(reached)),
      stacked ? openPullRequestsOf(bearer, fullName, number) : Effect.succeed(undefined),
    ],
    { concurrency: "unbounded" },
  );

  if (Option.isNone(read)) return Option.none();
  const open = listing?.open;
  const pull = read.value;
  const pullRequest = pullRequestOf(pull);

  const current: StackCandidate = {
    number: pullRequest.number,
    title: pullRequest.title,
    url: pullRequest.url,
    draft: pullRequest.state === PULL_REQUEST_STATE.DRAFT,
    head: pull.head.ref,
    base: pull.base.ref,
    crossRepository: pull.head.repo?.id !== pull.base.repo?.id,
    ...(open?.some((each) => each.number === pullRequest.number && each.queued === true)
      ? { queued: true }
      : undefined),
  };

  const stands =
    pullRequest.state === PULL_REQUEST_STATE.OPEN || pullRequest.state === PULL_REQUEST_STATE.DRAFT;

  const forkOwner = current.crossRepository ? pull.head.repo?.owner?.login : undefined;

  const overview: GitHubOverviewPullRequest = {
    pullRequest,
    body: pull.body ?? "",
    html: pull.body_html?.trim() ?? "",
    base: nameOf(pull.base.ref),
    head: nameOf(pull.head.ref),
    ...(forkOwner === undefined ? undefined : { headOwner: nameOf(forkOwner) }),
    createdAt: timeOf(pull.created_at) ?? 0,
    mergedAt: timeOf(pull.merged_at),
    merge: GITHUB_MERGE_STATE.get(pull.mergeable_state ?? "") ?? MERGE_STATE.UNKNOWN,
    author: pull.user === null ? undefined : accountOf(pull.user),
    requested: distinctAccounts((pull.requested_reviewers ?? []).map(accountOf)),
    requestedTeams: (pull.requested_teams ?? [])
      .map(({ slug, name }) => ({ slug: nameOf(slug), name }))
      .slice(0, CHANGES_BOUNDS.MAX_PEOPLE),
    labels: (pull.labels ?? []).slice(0, OVERVIEW_BOUNDS.MAX_LABELS),
    stack: stands && open !== undefined ? stackOf(current, open) : [],
  };

  return Option.some({ overview, merging: listing?.merging });
});

function conversationListedOf(
  bearer: GitHubBearer,
  fullName: string,
  number: number,
): Read<ConversationRead> {
  const listing = {
    ...repositoryParts(fullName),
    per_page: PEOPLE_PER_PAGE,
    headers: WITH_RENDERING,
  };

  return Effect.map(
    Effect.all(
      [
        everyPage(
          bearer.client.paginate(
            "GET /repos/{owner}/{repo}/issues/{issue_number}/comments",
            { ...listing, issue_number: number },
            cutAt(COMMENTS_MAX_PAGES),
          ),
          IssueCommentsSchema,
        ),
        everyPage(
          bearer.client.paginate(
            "GET /repos/{owner}/{repo}/pulls/{pull_number}/reviews",
            { ...listing, pull_number: number },
            cutAt(PEOPLE_MAX_PAGES.REVIEWS),
          ),
          ReviewsSchema,
        ),
      ],
      { concurrency: "unbounded" },
    ),
    ([comments, reviews]): ConversationRead => ({ comments, reviews, graph: NO_GRAPH }),
  );
}

export const pullRequestConversation = /* @__PURE__ */ Effect.fn("web/pullRequestConversation")(
  function* <R = never>(
    bearer: GitHubBearer,
    fullName: string,
    pullRequest: { readonly number: number; readonly url: string },
    viewer: Effect.Effect<ViewerReads | undefined, never, R> = Effect.succeed(undefined),
    paging?: ConversationPaging,
  ): Effect.fn.Return<GitHubOverviewConversation, PullRequestReadFailure, R> {
    const { number } = pullRequest;

    const viewing = yield* Effect.forkChild(viewer);

    const { comments, reviews, graph } = yield* conversationReadOf(bearer, fullName, number).pipe(
      Effect.catch((failure) =>
        Effect.andThen(
          Effect.logWarning(
            `the conversation of pull request ${number} was not read over GraphQL: ${failure._tag}`,
          ),
          conversationListedOf(bearer, fullName, number),
        ),
      ),
    );

    const viewed = yield* Fiber.join(viewing).pipe(
      Effect.timeoutOption(VIEWER_GRACE),
      Effect.map(Option.getOrUndefined),
    );

    const read = conversationOf(comments, reviews, graph, pullRequest.url);
    const mark = viewerMarks(viewed?.given);
    const editable = editableOf(viewed?.editable);

    const page = conversationPage(
      read.entries.map(({ threads, reactions, subject, ...entry }) => ({
        ...entry,
        subject,
        reactions: mark(subject, reactions),
        ...editable(subject),
        threads: threads.map((thread) => ({
          ...thread,
          comments: thread.comments.map((comment) => ({
            ...comment,
            reactions: mark(comment.subject, comment.reactions),
            ...editable(comment.subject),
          })),
        })),
      })),
      read.left,
      paging,
    );

    return {
      reviewers: reviewersOf(reviews, []),
      ...page,
      descriptionReactions: mark(graph.descriptionSubject, graph.descriptionReactions),
      descriptionSubject: graph.descriptionSubject,
      ...(graph.descriptionEditedAt === null
        ? undefined
        : { descriptionEditedAt: graph.descriptionEditedAt }),
    };
  },
);

const VIEWER_GRACE = Duration.millis(750);

function editableOf(
  editable: ViewerReads["editable"] | undefined,
): (subject: string | undefined) => { readonly editable?: boolean } {
  return (subject) => {
    const may = subject === undefined ? undefined : editable?.get(subject);

    return may === undefined ? {} : { editable: may };
  };
}

function viewerMarks(
  viewer: ViewerReads["given"] | undefined,
): (
  subject: string | undefined,
  reactions: readonly GitHubReaction[],
) => readonly GitHubReaction[] {
  return (subject, reactions) => {
    const given = subject === undefined ? undefined : viewer?.get(subject);

    if (given === undefined) return reactions;

    return reactions.map((reaction) => ({ ...reaction, mine: given.has(reaction.content) }));
  };
}

const ViewerGroupsSchema = Schema.optionalKey(
  Schema.NullOr(
    Schema.Array(Schema.Struct({ content: Schema.String, viewerHasReacted: Schema.Boolean })),
  ),
);

const ViewedSchema = Schema.Struct({
  id: Schema.String,
  reactionGroups: ViewerGroupsSchema,
  viewerCanUpdate: Schema.optionalKey(Schema.Boolean),
});

const ViewedListSchema = Schema.optionalKey(
  Schema.Struct({ nodes: Schema.Array(Schema.NullOr(ViewedSchema)) }),
);

const VIEWER_REACTIONS_QUERY = `query ViewerReactions($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      id
      reactionGroups { content viewerHasReacted }
      comments(last: ${OVERVIEW_BOUNDS.MAX_ENTRIES}) {
        nodes { id viewerCanUpdate reactionGroups { content viewerHasReacted } }
      }
      reviews(last: ${OVERVIEW_BOUNDS.MAX_ENTRIES}) {
        nodes { id viewerCanUpdate reactionGroups { content viewerHasReacted } }
      }
      reviewThreads(last: ${OVERVIEW_BOUNDS.MAX_THREADS}) {
        nodes {
          comments(first: ${OVERVIEW_BOUNDS.MAX_THREAD_COMMENTS}) {
            nodes { id viewerCanUpdate reactionGroups { content viewerHasReacted } }
          }
        }
      }
    }
  }
}`;

const ViewerAnswerSchema = Schema.Struct({
  repository: Schema.NullOr(
    Schema.Struct({
      pullRequest: Schema.NullOr(
        Schema.Struct({
          id: Schema.String,
          reactionGroups: ViewerGroupsSchema,
          comments: ViewedListSchema,
          reviews: ViewedListSchema,
          reviewThreads: Schema.optionalKey(
            Schema.Struct({
              nodes: Schema.Array(Schema.NullOr(Schema.Struct({ comments: ViewedListSchema }))),
            }),
          ),
        }),
      ),
    }),
  ),
});

function givenOf(groups: (typeof ViewedSchema.Type)["reactionGroups"]): ReadonlySet<Reaction> {
  return new Set(
    (groups ?? []).flatMap((group) => {
      const content = GRAPHQL_REACTION.get(group.content);

      return group.viewerHasReacted && content !== undefined ? [content] : [];
    }),
  );
}

export function viewerReactionsOf(
  bearer: GitHubBearer,
  fullName: string,
  number: number,
): Effect.Effect<ViewerReads | undefined> {
  const [owner = "", name = ""] = fullName.split("/");

  return bearer.client
    .graphql(VIEWER_REACTIONS_QUERY, { owner, name, number }, ViewerAnswerSchema)
    .pipe(
      Effect.map((answer) => {
        const pullRequest = answer.repository?.pullRequest;

        if (pullRequest == null) return undefined;

        const viewed = [
          ...(pullRequest.comments?.nodes ?? []),
          ...(pullRequest.reviews?.nodes ?? []),
          ...(pullRequest.reviewThreads?.nodes ?? []).flatMap(
            (thread) => thread?.comments?.nodes ?? [],
          ),
        ];

        const given = new Map<string, ReadonlySet<Reaction>>([
          [pullRequest.id, givenOf(pullRequest.reactionGroups)],
        ]);

        const editable = new Map<string, boolean>();

        for (const node of viewed) {
          if (node === null) continue;
          given.set(node.id, givenOf(node.reactionGroups));

          if (node.viewerCanUpdate !== undefined) editable.set(node.id, node.viewerCanUpdate);
        }

        return { given, editable };
      }),
      Effect.catch((failure) =>
        Effect.as(
          Effect.logWarning(
            `the member's own reactions on pull request ${number} were not read: ${failure._tag}`,
          ),
          undefined,
        ),
      ),
    );
}

const DEPLOYMENTS_ASKED = 100;

const DEPLOYMENTS_QUERY = `query Deployments($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      commits(last: 1) {
        nodes {
          commit {
            deployments(first: ${DEPLOYMENTS_ASKED}, orderBy: { field: CREATED_AT, direction: DESC }) {
              nodes {
                environment
                state
                creator { avatarUrl }
                latestStatus { state environmentUrl }
              }
            }
          }
        }
      }
    }
  }
}`;

const DeploymentSchema = Schema.Struct({
  environment: Schema.NullOr(Schema.String),
  state: Schema.NullOr(Schema.String),
  creator: Schema.NullOr(Schema.Struct({ avatarUrl: Schema.String })),
  latestStatus: Schema.NullOr(
    Schema.Struct({ state: Schema.String, environmentUrl: Schema.NullOr(Schema.String) }),
  ),
});

const DeploymentsAnswerSchema = Schema.Struct({
  repository: Schema.NullOr(
    Schema.Struct({
      pullRequest: Schema.NullOr(
        Schema.Struct({
          commits: Schema.Struct({
            nodes: Schema.Array(
              Schema.NullOr(
                Schema.Struct({
                  commit: Schema.Struct({
                    deployments: Schema.NullOr(
                      Schema.Struct({ nodes: Schema.Array(Schema.NullOr(DeploymentSchema)) }),
                    ),
                  }),
                }),
              ),
            ),
          }),
        }),
      ),
    }),
  ),
});

const GITHUB_DEPLOYMENT_STATE = new Map<string, DeploymentState>([
  ["SUCCESS", DEPLOYMENT_STATE.READY],
  ["ACTIVE", DEPLOYMENT_STATE.READY],
  ["FAILURE", DEPLOYMENT_STATE.FAILED],
  ["ERROR", DEPLOYMENT_STATE.FAILED],
  ["INACTIVE", DEPLOYMENT_STATE.INACTIVE],
  ["DESTROYED", DEPLOYMENT_STATE.INACTIVE],
  ["ABANDONED", DEPLOYMENT_STATE.INACTIVE],
]);

function deploymentUrlOf(spelled: string | null | undefined): string | null {
  if (spelled === null || spelled === undefined) return null;

  try {
    return new URL(spelled).protocol === "https:" ? spelled : null;
  } catch {
    return null;
  }
}

function deploymentOf(node: typeof DeploymentSchema.Type): PullRequestDeployment | undefined {
  if (node.environment === null || node.environment === "") return undefined;
  const spelled = node.latestStatus?.state ?? node.state ?? "";

  const deployment: PullRequestDeployment = {
    environment: nameOf(node.environment),
    state: GITHUB_DEPLOYMENT_STATE.get(spelled) ?? DEPLOYMENT_STATE.PENDING,
    url: deploymentUrlOf(node.latestStatus?.environmentUrl),
  };

  const avatarUrl = githubAvatarUrl(node.creator?.avatarUrl);

  return avatarUrl === undefined ? deployment : { ...deployment, avatarUrl };
}

function newestOfEach(
  deployments: readonly PullRequestDeployment[],
): readonly PullRequestDeployment[] {
  const seen = new Set<string>();

  return deployments
    .filter((deployment) => {
      if (seen.has(deployment.environment)) return false;
      seen.add(deployment.environment);

      return true;
    })
    .slice(0, OVERVIEW_BOUNDS.MAX_DEPLOYMENTS);
}

export function pullRequestDeployments(
  bearer: GitHubBearer,
  fullName: string,
  number: number,
): Effect.Effect<readonly PullRequestDeployment[]> {
  const [owner = "", name = ""] = fullName.split("/");

  return bearer.client
    .graphql(DEPLOYMENTS_QUERY, { owner, name, number }, DeploymentsAnswerSchema)
    .pipe(
      Effect.flatMap((answer) => {
        const head = answer.repository?.pullRequest?.commits.nodes.at(-1);
        const listed = head?.commit.deployments;

        if (listed === undefined || listed === null) {
          return Effect.as(
            Effect.logWarning(`GitHub answered no deployments of pull request ${number}`),
            [],
          );
        }

        const deployments = listed.nodes.flatMap((node) =>
          node === null ? [] : (deploymentOf(node) ?? []),
        );

        return Effect.succeed(newestOfEach(deployments));
      }),
      Effect.catch((failure) =>
        Effect.as(
          Effect.logWarning(
            `the deployments of pull request ${number} were not read: ${failure._tag}`,
          ),
          [],
        ),
      ),
    );
}

interface GitHubPendingComment {
  readonly id: string;
  readonly threadId: string | undefined;
  readonly account: GitHubAccount;
  readonly path: string;
  readonly line: number | null;
  readonly startLine: number | null;
  readonly side: DiffSide;
  readonly startSide: DiffSide | null;
  readonly html: string | null;
  readonly body: string;
  readonly at: number;
}

export interface ViewerPendingReview {
  readonly comments: number;
  readonly drafts: readonly GitHubPendingComment[];
}

const VIEWER_PENDING_READ = 10;

const VIEWER_PENDING_QUERY = `query ViewerPendingReview($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      reviews(states: PENDING, first: ${VIEWER_PENDING_READ}) {
        nodes { id viewerDidAuthor comments { totalCount } }
      }
      reviewThreads(last: ${OVERVIEW_BOUNDS.MAX_THREADS}) {
        nodes {
          id path line startLine diffSide startDiffSide
          opening: comments(first: 1) { nodes { state } }
          comments(last: ${OVERVIEW_BOUNDS.MAX_THREAD_COMMENTS}) {
            nodes {
              id state body bodyHTML createdAt
              author { __typename login avatarUrl ... on User { databaseId } ... on Bot { databaseId } }
              pullRequestReview { id }
            }
          }
        }
      }
    }
  }
}`;

const GraphQLSideSchema = Schema.Literals(["LEFT", "RIGHT"]);

const ViewerPendingAnswerSchema = Schema.Struct({
  repository: Schema.NullOr(
    Schema.Struct({
      pullRequest: Schema.NullOr(
        Schema.Struct({
          reviews: Schema.Struct({
            nodes: Schema.Array(
              Schema.NullOr(
                Schema.Struct({
                  id: Schema.String,
                  viewerDidAuthor: Schema.Boolean,
                  comments: Schema.Struct({ totalCount: Schema.Number }),
                }),
              ),
            ),
          }),
          reviewThreads: Schema.optionalKey(
            Schema.Struct({
              nodes: Schema.Array(
                Schema.NullOr(
                  Schema.Struct({
                    id: Schema.String,
                    path: Schema.String,
                    line: Schema.NullOr(Schema.Number),
                    startLine: Schema.NullOr(Schema.Number),
                    diffSide: GraphQLSideSchema,
                    startDiffSide: Schema.NullOr(GraphQLSideSchema),
                    opening: Schema.optionalKey(
                      Schema.Struct({
                        nodes: Schema.Array(Schema.NullOr(Schema.Struct({ state: Schema.String }))),
                      }),
                    ),
                    comments: Schema.Struct({
                      nodes: Schema.Array(
                        Schema.NullOr(
                          Schema.Struct({
                            id: Schema.String,
                            state: Schema.String,
                            body: Schema.String,
                            bodyHTML: Schema.optionalKey(Schema.NullOr(Schema.String)),
                            createdAt: Schema.String,
                            author: Schema.NullOr(
                              Schema.Struct({
                                __typename: Schema.String,
                                login: Schema.String,
                                avatarUrl: Schema.optionalKey(Schema.String),
                                databaseId: Schema.optionalKey(Schema.NullOr(Schema.Number)),
                              }),
                            ),
                            pullRequestReview: Schema.NullOr(Schema.Struct({ id: Schema.String })),
                          }),
                        ),
                      ),
                    }),
                  }),
                ),
              ),
            }),
          ),
        }),
      ),
    }),
  ),
});

type PendingAnswerPull = NonNullable<
  NonNullable<typeof ViewerPendingAnswerSchema.Type.repository>["pullRequest"]
>;

const SIDE_OF_GRAPHQL = { LEFT: DIFF_SIDE.LEFT, RIGHT: DIFF_SIDE.RIGHT } as const satisfies Record<
  "LEFT" | "RIGHT",
  DiffSide
>;

const PENDING_STATE = "PENDING";

function pendingCommentsOf(pull: PendingAnswerPull, reviewId: string): GitHubPendingComment[] {
  const drafts = (pull.reviewThreads?.nodes ?? []).flatMap((thread) => {
    if (thread === null) return [];
    const side = SIDE_OF_GRAPHQL[thread.diffSide];
    const startSide = thread.startDiffSide === null ? null : SIDE_OF_GRAPHQL[thread.startDiffSide];
    const oneLine = thread.startLine === thread.line && (startSide === null || startSide === side);

    const published = [...(thread.opening?.nodes ?? []), ...thread.comments.nodes].some(
      (each) => each !== null && each.state !== PENDING_STATE,
    );

    return thread.comments.nodes.flatMap((comment) => {
      if (comment?.state !== PENDING_STATE || comment.pullRequestReview?.id !== reviewId) return [];
      const author = comment.author;

      const account: GitHubAccount = {
        id: author?.databaseId ?? 0,
        login: author?.login ?? "",
        bot: author?.__typename === GITHUB_BOT_TYPE,
        avatarUrl: githubAvatarUrl(author?.avatarUrl),
      };

      return [
        {
          id: comment.id,
          threadId: published ? thread.id : undefined,
          account,
          path: thread.path,
          line: thread.line,
          startLine: oneLine ? null : thread.startLine,
          side,
          startSide: oneLine ? null : startSide,
          html: comment.bodyHTML ?? null,
          body: comment.body,
          at: timeOf(comment.createdAt) ?? 0,
        },
      ];
    });
  });

  return drafts.toSorted((a, b) => a.at - b.at).slice(0, OVERVIEW_BOUNDS.MAX_PENDING_COMMENTS);
}

export function viewerPendingReviewOf(
  bearer: GitHubBearer,
  fullName: string,
  number: number,
): Effect.Effect<ViewerPendingReview | null> {
  const [owner = "", name = ""] = fullName.split("/");

  return bearer.client
    .graphql(VIEWER_PENDING_QUERY, { owner, name, number }, ViewerPendingAnswerSchema)
    .pipe(
      Effect.map((answer) => {
        const pull = answer.repository?.pullRequest;
        const own = pull?.reviews.nodes.find((node) => node?.viewerDidAuthor === true);

        if (pull == null || own == null) return null;

        return { comments: own.comments.totalCount, drafts: pendingCommentsOf(pull, own.id) };
      }),
      Effect.catch((failure) =>
        Effect.as(
          Effect.logWarning(
            `the member's own pending review on pull request ${number} was not read: ${failure._tag}`,
          ),
          null,
        ),
      ),
    );
}

const VIEWER_RIGHTS_QUERY = `query ViewerRights($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      viewerCanUpdate
      viewerCanMergeAsAdmin
      baseRefName
      reviewDecision
      commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
    }
  }
}`;

const ViewerRightsAnswerSchema = Schema.Struct({
  repository: Schema.NullOr(
    Schema.Struct({
      pullRequest: Schema.NullOr(
        Schema.Struct({
          viewerCanUpdate: Schema.Boolean,
          viewerCanMergeAsAdmin: Schema.Boolean,
          baseRefName: Schema.String,
          reviewDecision: Schema.NullOr(Schema.String),
          commits: Schema.Struct({
            nodes: Schema.Array(
              Schema.Struct({
                commit: Schema.Struct({
                  statusCheckRollup: Schema.NullOr(Schema.Struct({ state: Schema.String })),
                }),
              }),
            ),
          }),
        }),
      ),
    }),
  ),
});

type ViewerRightsPull = NonNullable<
  NonNullable<(typeof ViewerRightsAnswerSchema.Type)["repository"]>["pullRequest"]
>;

const RepositoryRoleSchema = Schema.Struct({
  permissions: Schema.optionalKey(Schema.Struct({ admin: Schema.Boolean })),
});

const BranchRulesSchema = Schema.Array(
  Schema.Struct({ type: Schema.String, ruleset_id: Schema.Number }),
);

const RulesetBypassSchema = Schema.Struct({
  current_user_can_bypass: Schema.optionalKey(Schema.String),
});

const HOLDING_RULE = {
  PULL_REQUEST: "pull_request",
  REQUIRED_STATUS_CHECKS: "required_status_checks",
} as const;

const NEVER_BYPASSES = "never";

const REVIEW_HELD: ReadonlySet<string> = new Set(["REVIEW_REQUIRED", "CHANGES_REQUESTED"]);

export interface ViewerRights {
  readonly canEditDescription: boolean;
  readonly canBypassRules: boolean;
}

export const NO_VIEWER_RIGHTS: ViewerRights = { canEditDescription: false, canBypassRules: false };

function heldRuleTypes(pull: ViewerRightsPull): ReadonlySet<string> {
  const rollup = pull.commits.nodes[0]?.commit.statusCheckRollup?.state;

  return new Set([
    ...(REVIEW_HELD.has(pull.reviewDecision ?? "") ? [HOLDING_RULE.PULL_REQUEST] : []),
    ...(rollup === "SUCCESS" ? [] : [HOLDING_RULE.REQUIRED_STATUS_CHECKS]),
  ]);
}

function rulesetHolds(
  bearer: GitHubBearer,
  fullName: string,
  pull: ViewerRightsPull,
): Effect.Effect<boolean, GitHubFailure> {
  const held = heldRuleTypes(pull);
  const parts = repositoryParts(fullName);

  if (held.size === 0) return Effect.succeed(false);

  return Effect.flatMap(
    githubRead(
      bearer.client.request("GET /repos/{owner}/{repo}/rules/branches/{branch}", {
        ...parts,
        branch: pull.baseRefName,
      }),
      BranchRulesSchema,
    ),
    (rules) => {
      const rulesets = new Set(
        rules.filter((rule) => held.has(rule.type)).map((rule) => rule.ruleset_id),
      );

      return Effect.map(
        Effect.forEach(
          [...rulesets],
          (rulesetId) =>
            githubRead(
              bearer.client.request("GET /repos/{owner}/{repo}/rulesets/{ruleset_id}", {
                ...parts,
                ruleset_id: rulesetId,
              }),
              RulesetBypassSchema,
            ),
          { concurrency: "unbounded" },
        ),
        (answers) => answers.some((answer) => answer.current_user_can_bypass === NEVER_BYPASSES),
      );
    },
  );
}

function adminMayBypass(
  bearer: GitHubBearer,
  fullName: string,
  pull: ViewerRightsPull,
): Effect.Effect<boolean> {
  return githubRead(
    bearer.client.request("GET /repos/{owner}/{repo}", repositoryParts(fullName)),
    RepositoryRoleSchema,
  ).pipe(
    Effect.flatMap((repository) =>
      repository.permissions?.admin === true
        ? Effect.map(rulesetHolds(bearer, fullName, pull), (holds) => !holds)
        : Effect.succeed(false),
    ),
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(
          `whether the member may bypass ${fullName}'s rules was not read: ${failure._tag}`,
        ),
        false,
      ),
    ),
  );
}

export function viewerRightsOf(
  bearer: GitHubBearer,
  fullName: string,
  number: number,
): Effect.Effect<ViewerRights> {
  const [owner = "", name = ""] = fullName.split("/");

  return bearer.client
    .graphql(VIEWER_RIGHTS_QUERY, { owner, name, number }, ViewerRightsAnswerSchema)
    .pipe(
      Effect.catch((failure) =>
        Effect.as(
          Effect.logWarning(
            `what the member may do to pull request ${number} was not read: ${failure._tag}`,
          ),
          { repository: null },
        ),
      ),
      Effect.flatMap((answer) => {
        const pull = answer.repository?.pullRequest;

        if (pull === null || pull === undefined) return Effect.succeed(NO_VIEWER_RIGHTS);
        const canEditDescription = pull.viewerCanUpdate;

        if (pull.viewerCanMergeAsAdmin)
          return Effect.succeed({ canEditDescription, canBypassRules: true });

        return Effect.map(adminMayBypass(bearer, fullName, pull), (canBypassRules) => ({
          canEditDescription,
          canBypassRules,
        }));
      }),
    );
}

const LabelsSchema = Schema.Array(Schema.Struct({ name: Schema.String, color: Schema.String }));

const AssigneesSchema = Schema.Array(GitHubAccountSchema);

const TeamsSchema = Schema.Array(TeamSchema);

const OPTIONS_MAX_PAGES = Math.ceil(OVERVIEW_BOUNDS.MAX_OPTIONS / PEOPLE_PER_PAGE);

export interface GitHubReviewOptions {
  readonly labels: readonly GitHubLabel[];
  readonly users: readonly GitHubAccount[];
  readonly teams: readonly GitHubTeam[];
}

function optionsListing<A, I>(
  listing: Effect.Effect<ReadonlyArray<I>, GitHubFailure>,
  schema: Schema.Decoder<readonly A[]>,
  what: string,
): Read<readonly A[]> {
  const none: readonly A[] = [];

  return everyPage(listing, schema).pipe(
    Effect.map((read) => read.slice(0, OVERVIEW_BOUNDS.MAX_OPTIONS)),
    Effect.catchTag("GitHubForbidden", () =>
      Effect.as(Effect.logWarning(`the App may not read the repository's ${what}`), none),
    ),
  );
}

export const pullRequestReviewOptions = /* @__PURE__ */ Effect.fn("web/pullRequestReviewOptions")(
  function* (
    bearer: GitHubBearer,
    fullName: string,
  ): Effect.fn.Return<GitHubReviewOptions, PullRequestReadFailure> {
    const repository = { ...repositoryParts(fullName), per_page: PEOPLE_PER_PAGE };
    const paging = cutAt(OPTIONS_MAX_PAGES);

    const [labels, users, teams] = yield* Effect.all(
      [
        optionsListing(
          bearer.client.paginate("GET /repos/{owner}/{repo}/labels", repository, paging),
          LabelsSchema,
          "labels",
        ),
        optionsListing(
          bearer.client.paginate("GET /repos/{owner}/{repo}/assignees", repository, paging),
          AssigneesSchema,
          "assignees",
        ),
        optionsListing(
          bearer.client.paginate("GET /repos/{owner}/{repo}/teams", repository, paging),
          TeamsSchema,
          "teams",
        ),
      ],
      { concurrency: "unbounded" },
    );

    return {
      labels,
      users: users.map(accountOf),
      teams: teams.map(({ slug, name }) => ({ slug: nameOf(slug), name })),
    };
  },
);

const EDIT_HISTORY_QUERY = `query EditHistory($id: ID!) {
  node(id: $id) {
    __typename
    ... on RepositoryNode { repository { nameWithOwner } }
    ... on PullRequest { number }
    ... on IssueComment { issue { number } }
    ... on PullRequestReview { pullRequest { number } }
    ... on PullRequestReviewComment { pullRequest { number } }
    ... on UserContentEditable {
      userContentEdits(first: ${EDIT_HISTORY_BOUNDS.MAX_EDITS}) {
        nodes { editedAt diff deletedAt editor { login } deletedBy { login } }
      }
    }
  }
}`;

const EditLoginSchema = Schema.optionalKey(Schema.NullOr(Schema.Struct({ login: Schema.String })));

const NumberedSchema = Schema.optionalKey(Schema.NullOr(Schema.Struct({ number: Schema.Number })));

const EditHistoryAnswerSchema = Schema.Struct({
  node: Schema.NullOr(
    Schema.Struct({
      repository: Schema.optionalKey(Schema.Struct({ nameWithOwner: Schema.String })),
      number: Schema.optionalKey(Schema.Number),
      issue: NumberedSchema,
      pullRequest: NumberedSchema,
      userContentEdits: Schema.optionalKey(
        Schema.NullOr(
          Schema.Struct({
            nodes: Schema.Array(
              Schema.NullOr(
                Schema.Struct({
                  editedAt: Schema.String,
                  diff: Schema.NullOr(Schema.String),
                  deletedAt: Schema.NullOr(Schema.String),
                  editor: EditLoginSchema,
                  deletedBy: EditLoginSchema,
                }),
              ),
            ),
          }),
        ),
      ),
    }),
  ),
});

type EditedNode = NonNullable<(typeof EditHistoryAnswerSchema.Type)["node"]>;

const NO_EDITS: PullRequestEditHistory = { edits: [] };

function editedNumberOf(node: EditedNode): number | undefined {
  return node.number ?? node.issue?.number ?? node.pullRequest?.number;
}

function editOf(
  node: NonNullable<NonNullable<EditedNode["userContentEdits"]>["nodes"][number]>,
): ContentEdit | undefined {
  const at = timeOf(node.editedAt);

  if (at === null) return undefined;
  const deleted = node.deletedAt !== null;
  const text = deleted ? null : (node.diff ?? "").slice(0, EDIT_HISTORY_BOUNDS.MAX_TEXT_CHARS);

  return {
    text,
    at,
    ...(node.editor == null ? undefined : { by: nameOf(node.editor.login) }),
    ...(node.deletedBy == null ? undefined : { deletedBy: nameOf(node.deletedBy.login) }),
  };
}

function sameEdit(a: ContentEdit, b: ContentEdit): boolean {
  return a.at === b.at && a.by === b.by && a.text === b.text;
}

function editsOf(node: EditedNode): readonly ContentEdit[] {
  const read = (node.userContentEdits?.nodes ?? []).flatMap((edit) =>
    edit === null ? [] : (editOf(edit) ?? []),
  );

  return [...read]
    .sort((a, b) => b.at - a.at)
    .filter((edit, at, sorted) => !sorted.slice(0, at).some((kept) => sameEdit(kept, edit)));
}

export function pullRequestEditHistory(
  bearer: GitHubBearer,
  fullName: string,
  number: number,
  subject: string,
): Read<PullRequestEditHistory> {
  return Effect.map(
    bearer.client.graphql(EDIT_HISTORY_QUERY, { id: subject }, EditHistoryAnswerSchema),
    (answer) => {
      const node = answer.node;

      if (node === null) return NO_EDITS;
      const named = node.repository?.nameWithOwner.toLowerCase();

      if (named !== fullName.toLowerCase() || editedNumberOf(node) !== number) return NO_EDITS;

      return { edits: editsOf(node) };
    },
  );
}
