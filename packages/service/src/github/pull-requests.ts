/**
 * pull-requests.ts -- what a coding agent published, as GitHub holds it: a pull request by number or by its branch, a branch, the checks on a head, and a pull request's changed files.
 *
 * Every read runs on an installation token the App minted for the agent's
 * one repository on its workspace's installation (`github-app.ts`'s
 * `repositoryPullRequestToken`), the same reach that admits the agent's
 * checkout: the installation's own permissions bound it. A link to a pull
 * request reads it by number on the same mint, for a repository its
 * workspace's installation reaches (`github-procedures.ts`). The requests
 * compose over the App module's own kit (`githubRead`, `send`, `readBody`)
 * so a token leaves this module no more than it leaves that one. The checks are read as one word for a dot: GitHub's
 * check runs and its older commit statuses together, since a workflow
 * reports as the one and a deployment may report as the other, and a
 * repository where the App may read neither reads as having none, with a
 * warning, rather than failing the whole answer. A pull request's files
 * are read a hundred to a page up to the changes bound, each with its
 * patch where GitHub sends one; GitHub sends none for a file that is not
 * text, which it counts as changing no line, or for one whose patch is too
 * large to send, and the file says which rather than reading as unchanged.
 * Who a pull request names is read beside its files: who opened it, its
 * reviewers and where each stands, and its reviews that said something. And a
 * review's inline comments are read, by file and line, for the message
 * that tells the agent on the pull request of that review (`agent-wakes.ts`).
 * A pull request's overview, which its Pull request tab draws, is read in
 * three reads that each land on their own, so the tab draws each part as it
 * lands rather than waiting on the slowest: the pull request whole, its
 * description and its mergeability among it; every check on its head, one
 * by one, read by the pull request's own head ref so it waits on no read of
 * the head's commit, and beside them its head's deployments in one GraphQL
 * read; and its comments, its reviews, and its review threads, made one
 * conversation in time order. The pull request's read carries its labels
 * as GitHub answers them, and, for one still open, the stack it stands in
 * (`pull-request-stack.ts`), worked out from GraphQL reads of the
 * repository's open pull requests asked beside it, so the stack costs no
 * wait.
 */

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
  DEPLOYMENT_STATE,
  type DeploymentState,
  DIFF_SIDE,
  type DiffSide,
  MERGE_STATE,
  type MergeState,
  OVERVIEW_BOUNDS,
  PATCH_OMITTED,
  PULL_REQUEST_STATE,
  type PullRequestCheck,
  type PullRequestDeployment,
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
} from "@repo/wire";
import { Duration, Effect, Fiber, Option, Schema } from "effect";
import { type ConversationPaging, conversationPage } from "./conversation-pages.js";
import {
  type GitHubBearer,
  githubRead,
  PAGING,
  readOptional,
  repositoryParts,
} from "./github-app.js";
import { MERGING_FIELDS, MergingFieldsSchema, mergingOf } from "./pull-request-merging.js";
import { type StackCandidate, type StackEntry, stackOf } from "./pull-request-stack.js";

/** A pull request as much as the agent's pill and its summary row draw: where it stands, its head, and its size. */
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
  /** The login of who opened it, where GitHub named one, their avatar where GitHub's avatar host serves it, and whether they are an App's bot. */
  readonly author?: string;
  readonly authorAvatarUrl?: string;
  readonly authorBot?: boolean;
  /** When it was opened, and when it was merged or closed where it was, as epoch milliseconds, where GitHub named them. */
  readonly openedAt?: number;
  readonly mergedAt?: number;
  readonly closedAt?: number;
  /** The branch it merges into, and that branch's head as GitHub last counted it, where GitHub named them. */
  readonly baseRef?: string;
  readonly baseSha?: string;
  /** Its labels, each by its name and its color as GitHub's six hex digits. */
  readonly labels?: readonly GitHubLabel[];
  /** How many comments it holds, on its conversation and its diff together, where GitHub counted them. */
  readonly comments?: number;
  /** How many commits it holds, where GitHub counted them. */
  readonly commits?: number;
  /** Its description as its author wrote it, in Markdown, where it has one. */
  readonly body?: string;
}

/** A label as GitHub names it: its name and its color, six hex digits with no `#`. */
interface GitHubLabel {
  readonly name: string;
  readonly color: string;
}

/** What a read fails with: GitHub's failure, as `@repo/github` says it. */
export type PullRequestReadFailure = GitHubFailure;

type Read<A> = Effect.Effect<A, PullRequestReadFailure>;

/** GitHub's own two words for an open or closed pull request. */
const GITHUB_PULL_STATE = { OPEN: "open", CLOSED: "closed" } as const;

/** How many pull requests of a branch are asked for: the newest alone, since a branch has at most one open and the newest is the one that stands for it. */
const NEWEST_ONE = 1;
const SORT = { CREATED: "created", DESCENDING: "desc" } as const;
const ANY_STATE = "all";

/** GitHub pages check runs and statuses a hundred to a page; a head with more is read as its first hundred. */
const CHECKS_PER_PAGE = 100;

/** A commit status's state that reads as failing. */
const FAILING_STATUS_STATES: ReadonlySet<string> = new Set(["failure", "error"]);

/** The one check-run status that has ended; the others are queued or in progress. */
const COMPLETED = "completed";
const PENDING_STATUS_STATE = "pending";

/** A check run's conclusion as a head's check names it, by GitHub's own word (`GITHUB_CHECK_CONCLUSION`). */
const RUN_CONCLUSION: ReadonlyMap<string, GitHubCheckConclusion> = new Map(
  Object.values(GITHUB_CHECK_CONCLUSION).map((conclusion) => [conclusion, conclusion]),
);

/** How a commit status that has ended reads as a check run's conclusion; one still pending has none. */
const STATUS_CONCLUSION: ReadonlyMap<string, GitHubCheckConclusion> = new Map([
  ["success", GITHUB_CHECK_CONCLUSION.SUCCESS],
  ["failure", GITHUB_CHECK_CONCLUSION.FAILURE],
  ["error", GITHUB_CHECK_CONCLUSION.FAILURE],
]);

/** What GitHub names a commit status set with no context (https://docs.github.com/en/rest/commits/statuses#create-a-commit-status). */
const DEFAULT_STATUS_CONTEXT = "default";

/** Who opened a pull request or an issue, as GitHub names them on it: their login, and, where it sends them, their kind and their avatar. */
export const GitHubOpenerSchema = Schema.Struct({
  login: Schema.String,
  type: Schema.optional(Schema.String),
  avatar_url: Schema.optional(Schema.String),
});

/** Who opened a pull request or an issue, as its read names them: their login, their avatar where GitHub's avatar host serves it, and whether they are an App's bot; none of them where GitHub named no one. */
interface OpenerFields {
  readonly author?: string;
  readonly authorAvatarUrl?: string;
  readonly authorBot?: boolean;
}

/** Who opened a pull request or an issue, as its link's card names them; nothing where GitHub named no one. */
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
  /** Who opened it; null where their account is gone. */
  user: Schema.optional(Schema.NullOr(GitHubOpenerSchema)),
  // Note that what follows is read where GitHub sends it, which its one pull request's read always does, and left out where it does not.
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

/** A pull request as a listing spells it, read for its number alone: the listing carries no sizes. */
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

/** GitHub pages a pull request's files a hundred to a page. */
const FILES_PER_PAGE = 100;

/** A git object's name, as GitHub spells one: forty lowercase hex digits. */
const GIT_OBJECT = /^[0-9a-f]{40}$/u;

/** GitHub's own words for what became of a file; any it adds reads as changed in place. */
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

/** A GitHub account as a pull request, a review, or a commit names it. */
const GitHubAccountSchema = Schema.Struct({
  login: Schema.String,
  id: Schema.Number,
  type: Schema.String,
  avatar_url: Schema.optionalKey(Schema.String),
});

/** A pull request read for who it names: who opened it, and who it still asks for a review. */
const PullRequestPeopleSchema = Schema.Struct({
  user: Schema.NullOr(GitHubAccountSchema),
  requested_reviewers: Schema.optionalKey(Schema.Array(GitHubAccountSchema)),
});

/** A pull request's reviews, oldest first, as GitHub lists them. */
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
  }),
);

/** GitHub's own words for a review's standing; a pending review is its author's draft, which nobody else sees. */
const GITHUB_REVIEW_STATE = new Map<string, ReviewState>([
  ["APPROVED", REVIEW_STATE.APPROVED],
  ["CHANGES_REQUESTED", REVIEW_STATE.CHANGES_REQUESTED],
  ["DISMISSED", REVIEW_STATE.DISMISSED],
  ["COMMENTED", REVIEW_STATE.COMMENTED],
]);

/** The kind GitHub gives an App's own bot account. */
const GITHUB_BOT_TYPE = "Bot";

/** The kind GitHub gives a person's account. */
const GITHUB_USER_TYPE = "User";

/** The suffix GitHub gives an App's bot's login. */
const BOT_LOGIN_SUFFIX = "[bot]";

/** How many entries a page of a listing asks for: GitHub's most. */
const PEOPLE_PER_PAGE = 100;

/**
 * The most pages of a pull request's reviews read. Note that they are read
 * to the end, because GitHub lists them oldest first and a reviewer stands by
 * their newest; three thousand reviews is a bound no pull request reaches.
 */
const PEOPLE_MAX_PAGES = { REVIEWS: 30 } as const;

/** A listing's every item as one answer, for its schema to read whole. */
function listed<A>(
  listing: Effect.Effect<ReadonlyArray<A>, GitHubFailure>,
): Effect.Effect<{ readonly data: ReadonlyArray<A> }, GitHubFailure> {
  return Effect.map(listing, (items) => ({ data: items }));
}

/** A listing read up to `maxPages` pages and cut there, rather than failed where it runs on: what a bounded listing of people or comments reads. */
function cutAt(maxPages: number) {
  return {
    maxPages,
    enough: (items: ReadonlyArray<unknown>) => items.length >= maxPages * PAGING.PER_PAGE,
  };
}

/** A moment GitHub spells as ISO 8601, as epoch milliseconds; none where it spells none or one that does not parse. */
function momentOf(spelled: string | null | undefined): number | undefined {
  if (spelled == null) return undefined;
  const at = Date.parse(spelled);

  return Number.isNaN(at) ? undefined : at;
}

/** How many comments a pull request holds, on its conversation and its diff together; none where GitHub counted neither. */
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

/** One pull request of the repository by number, whole; none where the repository has no such one. */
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

/**
 * The newest pull request whose head is the branch, open or not, read
 * whole; none where the branch has had none. The listing names the number
 * and the number names the rest, since the sizes travel only on the one.
 */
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

/** Whether the repository holds the branch now. */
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

/**
 * What a head's check is: a check run, which only an App makes
 * (https://docs.github.com/en/rest/checks/runs#create-a-check-run), or a
 * commit status, which anyone who may push to the repository may set with
 * any context and page, and whose combined read does not say who set it.
 */
export const HEAD_CHECK_KIND = {
  RUN: "run",
  STATUS: "status",
} as const;

type HeadCheckKind = (typeof HEAD_CHECK_KIND)[keyof typeof HEAD_CHECK_KIND];

/**
 * One check on a head: what it is, its check run's name or its status's
 * context, how it ended, none while it is still to finish, and its page,
 * where GitHub names one. Note that it carries no output the check wrote,
 * because a check's title, summary, and annotations are words its line never
 * carries.
 */
export interface HeadCheck {
  readonly kind: HeadCheckKind;
  readonly name: string;
  readonly conclusion: GitHubCheckConclusion | null;
  readonly url: string | null;
}

/**
 * The checks on one head, read together: whether any failed, whether any is
 * still to finish, whether there are any at all, each one's outcome as it
 * stands, by GitHub's id of the check run (a run again is a run of its own
 * id) or the status's context and when it was set, sorted so the same checks
 * always read the same, and each check, its check runs first, as GitHub
 * lists them.
 */
export interface HeadChecks {
  readonly failing: boolean;
  readonly pending: boolean;
  readonly any: boolean;
  readonly outcomes: readonly string[];
  readonly checks: readonly HeadCheck[];
}

/** Whether a head's check failed: it ended with a conclusion that reads as failing, as a commit status that failed or errored does. */
export function headCheckFailed(check: HeadCheck): boolean {
  return check.conclusion !== null && isFailingConclusion(check.conclusion);
}

/** What one set of outcomes says: failing beats pending beats passing, and nothing at all is none. */
function summaryOf(checks: HeadChecks): CheckSummary {
  if (checks.failing) return CHECK_SUMMARY.FAILING;

  if (checks.pending) return CHECK_SUMMARY.PENDING;

  return checks.any ? CHECK_SUMMARY.PASSING : CHECK_SUMMARY.NONE;
}

/** How a check run ended, where it has; none while it runs, or for a conclusion GitHub adds that the wire does not name. */
function runConclusionOf(status: string, conclusion: string | null): GitHubCheckConclusion | null {
  if (status !== COMPLETED || conclusion === null) return null;

  return RUN_CONCLUSION.get(conclusion) ?? null;
}

/**
 * A head's checks read as one answer, or as none where the App may not read
 * them (`GitHubForbidden`, which a rate limit never is), said once in the
 * log; a rate limit is a read GitHub did not answer, never a head with no checks.
 */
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

/**
 * The checks on one head: its check runs, the latest of each as GitHub lists
 * them by default
 * (https://docs.github.com/en/rest/checks/runs#list-check-runs-for-a-git-reference),
 * and its commit statuses, the latest of each context
 * (https://docs.github.com/en/rest/commits/statuses#get-the-combined-status-for-a-specific-reference),
 * together: the set the pull request's checks count.
 */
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

  return Effect.map(Effect.all([runs, statuses]), ([a, b]) => ({
    failing: a.failing || b.failing,
    pending: a.pending || b.pending,
    any: a.any || b.any,
    outcomes: [...a.outcomes, ...b.outcomes].toSorted(),
    checks: [...a.checks, ...b.checks],
  }));
}

/** The checks on one head as one word: its check runs and its commit statuses together. */
export function checkSummaryOf(
  bearer: GitHubBearer,
  fullName: string,
  sha: string,
): Read<CheckSummary> {
  return Effect.map(headChecksOf(bearer, fullName, sha), summaryOf);
}

/**
 * One file as GitHub lists it, as the wire carries it, with the git object
 * its contents after are. A file GitHub sent
 * no patch for changed no line where it is not text, and was too large to
 * send otherwise; a patch past the bound is left out on the same terms. A
 * file moved and left as it was has no patch either, and changed no line,
 * so it carries an empty one rather than reading as binary.
 */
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
    // Note that a removed file names no contents after, and a value not shaped as an object's name is left out.
    ...(status === CHANGED_FILE_STATUS.DELETED || file.sha == null || !GIT_OBJECT.test(file.sha)
      ? undefined
      : { blobSha: file.sha }),
  };
}

/** A pull request's files as GitHub lists them, up to the changes bound, and whether there were more. */
export interface PullRequestFiles {
  readonly files: readonly AgentChangedFile[];
  readonly truncated: boolean;
}

/**
 * The pull request's changed files, page after page as GitHub's `link`
 * header leads until the bound is reached, cut short where the pull request
 * counts more files than were read; none where the repository has no such
 * pull request. `changedFiles` is the count the pull request's own read
 * answered.
 */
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

/** A pull request's commits as GitHub lists them, read for their messages alone. */
const PullRequestCommitsSchema = Schema.Array(
  Schema.Struct({ commit: Schema.Struct({ message: Schema.String }) }),
);

/** The most commits a pull request's messages are read for: GitHub's one page. */
const MAX_COMMIT_MESSAGES = 100;

/**
 * The messages of a pull request's commits, oldest first, as far as its
 * first page of them; none where the repository has no such pull request.
 * Note that one page is read and no more, because a pull request's own
 * words and its diff tell most of its story, and the messages only help.
 */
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

/** Two commits compared, as far as where they part. */
const CompareSchema = Schema.Struct({ merge_base_commit: Schema.Struct({ sha: Schema.String }) });

/** The commits a pull request's changed files are read whole at: its head, and where it parts from its base branch, each where it was read. */
export interface ReadCommits {
  readonly headSha?: string;
  readonly baseSha?: string;
}

/**
 * Whether a changed file is read whole at the base: one that stood before
 * the pull request, changed in place, moved, or removed, and is an image,
 * drawn as its pictures, or text whose patch was too large to send, drawn
 * from its texts on both sides once asked.
 */
function readAtBase(file: AgentChangedFile): boolean {
  if (file.status === CHANGED_FILE_STATUS.ADDED) return false;

  return (
    imageTypeOfPath(file.previousPath ?? file.path) !== undefined ||
    file.omitted === PATCH_OMITTED.TOO_LARGE
  );
}

/**
 * The commits the files are read whole at: the pull request's head, and,
 * only where a file is read at the base (`readAtBase`), where its head and
 * its base branch part, the merge base GitHub counts the files' changes
 * from, read off one compare of the two asking for a single commit and
 * file, since GitHub pages the rest. Note that the base branch's head is
 * never answered in the merge base's place, because a base branch that
 * changed the same file since would draw a before the pull request never
 * had; a compare that does not land answers no merge base, and the window
 * draws the after alone.
 */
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

/** A GitHub account as the people a pull request names hold it: GitHub's id, its login, whether it is an App's bot, and its avatar where GitHub's avatar host serves it. */
export interface GitHubAccount {
  readonly id: number;
  readonly login: string;
  readonly bot: boolean;
  readonly avatarUrl: string | undefined;
}

/** A reviewer and where they stand. */
export interface GitHubReviewer {
  readonly account: GitHubAccount;
  readonly state: ReviewState;
}

/** A review that said something: who, where it left them, the start of its words, and when. */
export interface GitHubReviewComment {
  readonly account: GitHubAccount;
  readonly state: ReviewState;
  readonly excerpt: string;
  readonly at: number;
}

/** Who a pull request names: who opened it, its reviewers, and its reviews that said something, each up to the bound. */
export interface PullRequestPeople {
  readonly author: GitHubAccount | undefined;
  readonly reviewers: readonly GitHubReviewer[];
  readonly comments: readonly GitHubReviewComment[];
}

/** An account as GitHub records it, as the people hold it: a bot by its kind or its login's suffix. */
function accountOf(record: typeof GitHubAccountSchema.Type): GitHubAccount {
  return {
    id: record.id,
    login: record.login,
    bot: record.type === GITHUB_BOT_TYPE || record.login.endsWith(BOT_LOGIN_SUFFIX),
    avatarUrl: githubAvatarUrl(record.avatar_url),
  };
}

/** Each account once, the first time it stands, up to the bound. */
function distinctAccounts(accounts: readonly GitHubAccount[]): readonly GitHubAccount[] {
  const seen = new Map<number, GitHubAccount>();

  for (const account of accounts) if (!seen.has(account.id)) seen.set(account.id, account);

  return [...seen.values()].slice(0, CHANGES_BOUNDS.MAX_PEOPLE);
}

/** The start of a review's words, its runs of space one space, cut at the bound; the window fades what it cuts. */
function excerptOf(body: string): string {
  return body.replace(/\s+/gu, " ").trim().slice(0, CHANGES_BOUNDS.MAX_EXCERPT_CHARS).trimEnd();
}

/**
 * Where each reviewer stands, by their newest review that decides, else as
 * having commented; one the pull request still asks for a review stands
 * asked, as GitHub shows a re-requested reviewer, whatever they said before.
 */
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

    // Note that a comment after a decision leaves the decision standing, as GitHub reads it.
    if (state === REVIEW_STATE.COMMENTED && held !== undefined) continue;
    standing.set(account.id, { account, state });
  }

  for (const account of requested)
    standing.set(account.id, { account, state: REVIEW_STATE.REQUESTED });

  return [...standing.values()].slice(0, CHANGES_BOUNDS.MAX_PEOPLE);
}

/** The newest reviews that said something, up to the bound, oldest first; a draft review and one by nobody GitHub names are left out. */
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

/** No one: what a pull request the repository no longer holds names. */
const NOBODY: PullRequestPeople = {
  author: undefined,
  reviewers: [],
  comments: [],
};

/** Every page of a listing, in GitHub's order, as its schema reads it; none where GitHub finds no such listing. */
function everyPage<A, I>(
  listing: Effect.Effect<ReadonlyArray<I>, GitHubFailure>,
  schema: Schema.Decoder<readonly A[]>,
): Read<readonly A[]> {
  return Effect.map(readOptional(githubRead(listed(listing), schema)), (read) =>
    Option.getOrElse(read, () => []),
  );
}

/**
 * Who the pull request names, read on the token in two asks at once: the
 * pull request itself, for who opened it and who it still asks for a
 * review; and every page of its reviews, since a reviewer stands by their
 * newest. Each list is cut at the bound only once read whole. Nobody where
 * the repository holds no such pull request.
 */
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

/** One inline comment of a review: the file and the line it is on, where GitHub still places it, its words, GitHub's rendering of them where it answered one, and its page. */
export interface GitHubReviewLineComment {
  readonly path: string;
  readonly line: number | undefined;
  readonly body: string;
  readonly html: string | undefined;
  readonly url: string;
}

/** A review's inline comments, as GitHub lists them; a comment on a line since changed away keeps the line it was made on. */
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

/**
 * The most pages of a review's inline comments read, a hundred to a page:
 * three hundred comments outrun any message they are told in, so a review
 * longer still is cut there with the note that sends the agent to `gh`.
 */
const REVIEW_COMMENTS_MAX_PAGES = 3;

/**
 * The inline comments of one review of a pull request, in the order GitHub
 * lists them, each by its file and line, read page by page up to the bound;
 * none where the repository holds no such review.
 */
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

/** A comment or a review as read for GitHub's rendering of its words alone. */
const RenderedBodySchema = Schema.Struct({
  body_html: Schema.optionalKey(Schema.NullOr(Schema.String)),
});

/** A private upload's address as GitHub's rendering spells it, its path apart from the query that signs it. */
const SIGNED_UPLOAD =
  /(https:\/\/private-user-images\.githubusercontent\.com\/[^"'\s?#<>]*)\?[^"'\s#<>]*/gu;

/**
 * GitHub's rendering of a body, trimmed, for a line that keeps it; none
 * where it answered none, or an empty one. Note that a private upload's
 * address loses the query that signs it, because the line outlives the
 * signature by far and the window reads an upload by its asset's id alone
 * (`githubImageOf`), so a token GitHub minted is never kept.
 */
function renderingOf(html: string | null | undefined): string | undefined {
  const rendered = html?.trim().replace(SIGNED_UPLOAD, "$1") ?? "";

  return rendered === "" ? undefined : rendered;
}

/** Where GitHub answers one comment or review whose rendering a wake reads. */
export const RENDERED_BODY = {
  /** A comment on a pull request's conversation, by its id. */
  ISSUE_COMMENT: "issue-comment",
  /** A review of a pull request, by the pull request's number and the review's id. */
  REVIEW: "review",
} as const;

/** One comment or review whose rendering a wake reads. */
export type RenderedBody =
  | { readonly kind: typeof RENDERED_BODY.ISSUE_COMMENT; readonly commentId: number }
  | {
      readonly kind: typeof RENDERED_BODY.REVIEW;
      readonly number: number;
      readonly reviewId: number;
    };

/** A comment or a review read with GitHub's rendering of its words, under its repository. */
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

/**
 * GitHub's own rendering of one comment's or review's words (`body_html`),
 * as github.com draws them, read on the token; none where the repository
 * holds no such comment or review, or GitHub rendered nothing.
 */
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

/**
 * GitHub's media type that answers a body beside its own rendering of it
 * (`body_html`): the markdown rendered as github.com renders it, mentions,
 * references, and emoji included, its uploads named by their assets.
 */
const FULL_MEDIA_TYPE = "application/vnd.github.full+json";

/** The headers of a read asking for GitHub's rendering of every body it answers, beside the body. */
const WITH_RENDERING = { accept: FULL_MEDIA_TYPE } as const;

/** A team as GitHub names one: its slug, which a review request names it by, and its name. */
const TeamSchema = Schema.Struct({ slug: Schema.String, name: Schema.String });

/** A team as the overview and the pickers hold one. */
type GitHubTeam = typeof TeamSchema.Type;

/** A pull request read whole for its overview: what its pill says, and its description, branches, times, mergeability, and people. */
const OverviewPullSchema = Schema.Struct({
  ...PullRequestSchema.fields,
  body: Schema.NullOr(Schema.String),
  body_html: Schema.optionalKey(Schema.NullOr(Schema.String)),
  // Note that a head's repository is null where its fork was deleted, which no pull request here stands on.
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

/** A head's check runs, each read for its row. */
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

/** A head's commit statuses, the newest of each context, each read for its row. */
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

/**
 * How many gave each reaction, as a REST listing of an issue's comments
 * rolls them up beside each comment, by the key it counts each under.
 */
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

/** The key a REST rollup counts each reaction under. */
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

/** A pull request's comments, oldest first, as GitHub lists an issue's. */
const IssueCommentsSchema = Schema.Array(
  Schema.Struct({
    id: Schema.optionalKey(Schema.Number),
    user: Schema.NullOr(GitHubAccountSchema),
    body: Schema.optionalKey(Schema.NullOr(Schema.String)),
    body_html: Schema.optionalKey(Schema.NullOr(Schema.String)),
    created_at: Schema.String,
    html_url: Schema.String,
    node_id: Schema.optionalKey(Schema.String),
    reactions: Schema.optionalKey(ReactionRollupSchema),
  }),
);

/**
 * The most pages of a pull request's comments read. GitHub lists them
 * oldest first, so the newest are read by reading to the end, bounded where
 * no pull request goes, a thousand comments.
 */
const COMMENTS_MAX_PAGES = 10;

/** GitHub's own words for whether a pull request would merge; any it adds, and `unknown` itself, read as not yet worked out. */
const GITHUB_MERGE_STATE = new Map<string, MergeState>([
  ["clean", MERGE_STATE.CLEAN],
  ["has_hooks", MERGE_STATE.CLEAN],
  ["unstable", MERGE_STATE.UNSTABLE],
  ["blocked", MERGE_STATE.BLOCKED],
  ["behind", MERGE_STATE.BEHIND],
  ["dirty", MERGE_STATE.CONFLICTS],
  ["draft", MERGE_STATE.DRAFT],
]);

/** A check run's conclusions that pass nothing and fail nothing. */
const SKIPPED_CONCLUSIONS: ReadonlySet<string> = new Set(["skipped", "neutral", "stale"]);

const SUCCESS = "success";

/** A pull request itself as its overview holds it, every account as GitHub names it. */
export interface GitHubOverviewPullRequest {
  readonly pullRequest: GitHubPullRequest;
  /** Its description as written, Markdown, empty where it has none. */
  readonly body: string;
  readonly html: string;
  readonly base: string;
  readonly head: string;
  /** The account whose fork its head stands on; absent where it is the repository's own. */
  readonly headOwner?: string;
  readonly createdAt: number;
  readonly mergedAt: number | null;
  readonly merge: MergeState;
  readonly author: GitHubAccount | undefined;
  /** Who it still asks for a review, up to the bound. */
  readonly requested: readonly GitHubAccount[];
  /** The teams it still asks for a review, up to the bound. */
  readonly requestedTeams: readonly GitHubTeam[];
  /** Its labels, up to the bound. */
  readonly labels: readonly GitHubLabel[];
  /** The stack it stands in, base first and itself among it; empty where it stands in none, or is not open. */
  readonly stack: readonly StackEntry[];
}

/** The pull request itself as its overview reads it, and the merge box the stack's listing read beside it. */
export interface GitHubOverviewRead {
  readonly overview: GitHubOverviewPullRequest;
  /** None where GitHub would not say; undefined where the listing never read it, one not asked as of a pull request no longer open or one whose first page GitHub refused, which leaves the merge box to its own read. */
  readonly merging: Option.Option<PullRequestMerging> | undefined;
}

/** A pull request's conversation as its overview holds it, every account as GitHub names it. */
export interface GitHubOverviewConversation {
  /** Where each reviewer stands by their reviews alone; who the pull request still asks is its own read's. */
  readonly reviewers: readonly GitHubReviewer[];
  readonly conversation: readonly (GitHubConversationEntry & { readonly id?: string })[];
  /** How many earlier entries the bounds left on GitHub. */
  readonly earlier: number;
  /** Where the next newest page is read past, to a client that reads in pages (`conversation-pages.ts`). */
  readonly cursor?: string;
  /** The entry the conversation follows, where it carries only those after it. */
  readonly after?: string;
  /** The reactions the pull request's description wears. */
  readonly descriptionReactions: readonly GitHubReaction[];
  /** GitHub's GraphQL id of the pull request, which a reaction on its description is added to; none where the read named none. */
  readonly descriptionSubject: string | undefined;
}

/**
 * One reaction a comment wears: which, how many gave it, the first of them
 * up to the bound where the read names them, and whether the member reading
 * gave it, where their own token was read.
 */
export interface GitHubReaction {
  readonly content: Reaction;
  readonly count: number;
  readonly accounts: readonly GitHubAccount[] | undefined;
  readonly mine: boolean | undefined;
}

/**
 * What the member reading's own token reads of the conversation, each by
 * GitHub's GraphQL id of what it is on: the reactions they gave, and
 * whether they may edit each comment, review, and review comment's words,
 * which a task item's box is ticked by.
 */
export interface ViewerReads {
  readonly given: ReadonlyMap<string, ReadonlySet<Reaction>>;
  readonly editable: ReadonlyMap<string, boolean>;
}

/** One entry of a pull request's conversation, its author as GitHub names them. */
interface GitHubConversationEntry {
  readonly kind: (typeof CONVERSATION_ENTRY)[keyof typeof CONVERSATION_ENTRY];
  readonly account: GitHubAccount;
  readonly state: ReviewState | undefined;
  readonly html: string | null;
  readonly body: string;
  /** The markdown GitHub rendered `html` from, beside a rendering; none where `body` holds the words or none were written. */
  readonly markdown?: string;
  readonly at: number;
  readonly url: string;
  /** The review threads a review started, oldest first; none on a comment. */
  readonly threads: readonly GitHubReviewThread[];
  readonly reactions: readonly GitHubReaction[];
  /** GitHub's GraphQL id of the entry, which a reaction is added to; none where GitHub named none. */
  readonly subject: string | undefined;
  /** Whether the member reading may edit its words, as their own token reads it; absent where it was not read. */
  readonly editable?: boolean;
}

/** One comment of a review thread, its author as GitHub names them. */
interface GitHubThreadComment {
  readonly account: GitHubAccount;
  readonly html: string | null;
  readonly body: string;
  /** The markdown GitHub rendered `html` from, beside a rendering; none where `body` holds the words or none were written. */
  readonly markdown?: string;
  readonly at: number;
  readonly url: string;
  readonly reactions: readonly GitHubReaction[];
  /** GitHub's GraphQL id of the entry, which a reaction is added to; none where GitHub named none. */
  readonly subject: string | undefined;
  /** Whether the member reading may edit its words, as their own token reads it; absent where it was not read. */
  readonly editable?: boolean;
}

/** One review thread as GitHub holds it: where it is, the hunk it was made on, where it stands, and its comments. */
interface GitHubReviewThread {
  /** GitHub's id for the review its first comment was made in; none where GitHub names none. */
  readonly reviewId: number | null;
  /** GitHub's GraphQL id for the thread, which a reply or a resolve names it by. */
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

/** A time GitHub spells, in epoch milliseconds; none where it spells none or nothing a date reads. */
function timeOf(spelled: string | null | undefined): number | null {
  const at = Date.parse(spelled ?? "");

  return Number.isNaN(at) ? null : at;
}

/** A name cut to the bound a read carries. */
function nameOf(name: string): string {
  return name.slice(0, OVERVIEW_BOUNDS.MAX_NAME_CHARS);
}

/** Where a check run stands: running until it completes, then by its conclusion, a conclusion GitHub adds reading as failed. */
function runStateOf(status: string, conclusion: string | null): CheckState {
  if (status !== COMPLETED || conclusion === null) return CHECK_STATE.PENDING;

  if (conclusion === SUCCESS) return CHECK_STATE.PASSED;

  return SKIPPED_CONCLUSIONS.has(conclusion) ? CHECK_STATE.SKIPPED : CHECK_STATE.FAILED;
}

function statusStateOf(state: string): CheckState {
  if (state === SUCCESS) return CHECK_STATE.PASSED;

  return FAILING_STATUS_STATES.has(state) ? CHECK_STATE.FAILED : CHECK_STATE.PENDING;
}

/**
 * A check's avatar as the wire carries it: an address on GitHub's own
 * avatar host, drawn as it is, or one the window reads through the
 * service's image proxy (`githubImageOf`); absent for anything else.
 */
function checkAvatarOf(spelled: string | null | undefined): string | undefined {
  if (spelled === null || spelled === undefined) return undefined;

  return githubAvatarUrl(spelled) ?? (githubImageOf(spelled) === undefined ? undefined : spelled);
}

function withAvatar(check: PullRequestCheck, avatarUrl: string | undefined): PullRequestCheck {
  return avatarUrl === undefined ? check : { ...check, avatarUrl };
}

/** Where a check stands in the order the bound keeps them by: what asks for a look first. */
const CHECK_RANK = {
  [CHECK_STATE.FAILED]: 0,
  [CHECK_STATE.PENDING]: 1,
  [CHECK_STATE.PASSED]: 2,
  [CHECK_STATE.SKIPPED]: 3,
} as const satisfies Record<CheckState, number>;

/** The ref GitHub keeps on a pull request's head, which names its head commit wherever the head branch lives. */
function pullHeadRef(number: number): string {
  return `refs/pull/${number}/head`;
}

/**
 * A pull request's checks one by one: its head's check runs and its commit
 * statuses, those that failed first, then those still running, up to the
 * bound. The head is named by the ref GitHub keeps on the pull request, so
 * the checks wait on no read of the pull request for its head's commit; a
 * pull request the repository does not hold lists none. Note that they are
 * ordered before they are cut, because a head with a hundred passing runs
 * would otherwise leave out the one status that failed. Each wears its
 * avatar: a check run its App's logo, by the App's id its run names, and a
 * status the picture GitHub names on it, so the avatars cost no request of
 * their own.
 */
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

/** A head's checks of one kind, or none where the App may not read them, said once in the log. */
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

/** An entry's words as a read carries them, whole: GitHub's rendering, or the markdown where GitHub sent none; and beside a rendering, the markdown it was rendered from, which a client that draws markdown alone, such as the iOS app, draws. */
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

/** What the conversation reads of every comment and review: GitHub's ids for it, who wrote it, its words, when, and its page. */
const ENTRY_FIELDS = `databaseId id author { __typename login avatarUrl ... on User { databaseId } ... on Bot { databaseId } } body createdAt url`;

/**
 * The pull request's older comments, a page before `$before`, with their
 * words as GitHub renders them and how many of each reaction they wear,
 * since an older one is still drawn where the newest hundred are mostly
 * empty, which the conversation leaves out.
 */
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

/** The pull request's older reviews, a page before `$before`, which a reviewer's standing and the conversation's count read, with their words as GitHub renders them, since an older one is still drawn where the newest hundred are mostly reply wrappers. */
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

/**
 * A pull request's conversation in one GraphQL read: its newest comments
 * and reviews up to the bound on the conversation's entries, each with its
 * words as GitHub renders them, as alike as its REST listing renders them,
 * and where an older page is left; the review threads, newest kept up to
 * the bound, each with its first comments up to the bound and how many
 * GitHub holds, since the REST listing names neither whether a thread was
 * resolved nor whether a push outdated it; and the reactions its
 * description, its comments, its reviews, and its thread comments wear,
 * which no REST listing of a review carries. Each reaction names the first
 * who gave it up to the bound, but a thread comment's only counts them:
 * GitHub prices a read by the lists it may answer, and naming them under
 * every thread comment costs fifty times the rest of the read. A bot's
 * GraphQL login lacks the suffix its REST login wears, so the suffix is put
 * back.
 */
const CONVERSATION_QUERY = `query Conversation($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      id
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

/** How many of the repository's open pull requests one page of a stack's read lists: GitHub's most. */
const STACK_CANDIDATES = 100;

/** The most pages of open pull requests a stack is read to; a repository holding more stands in no stack. */
const STACK_PAGES = 5;

/** GitHub's GraphQL word for an App's bot, and for the left side of a diff. */
const GRAPHQL_BOT = "Bot";
const GRAPHQL_LEFT = "LEFT";

/** The review state of an author's draft, which nobody else sees. */
const GRAPHQL_PENDING = "PENDING";

/** The account GitHub names a deleted account's comments by. */
const GHOST: GitHubAccount = { id: 10_137, login: "ghost", bot: false, avatarUrl: undefined };

/** GitHub's GraphQL words for each reaction (`ReactionContent`). */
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

/** Each reaction in GitHub's GraphQL words, which a mutation names it by. */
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

/** The order GitHub draws reactions in. */
const REACTION_ORDER: readonly Reaction[] = Object.values(REACTION);

/** An account as GitHub's GraphQL names one: an author, or someone who reacted. */
const GraphActorSchema = Schema.Struct({
  __typename: Schema.String,
  login: Schema.String,
  avatarUrl: Schema.optionalKey(Schema.String),
  databaseId: Schema.optionalKey(Schema.NullOr(Schema.Number)),
});

/** One reaction as GitHub's GraphQL answers it: which, how many, and, where asked, the first who gave it. */
const ReactionGroupSchema = Schema.Struct({
  content: Schema.String,
  reactors: Schema.Struct({
    totalCount: Schema.Number,
    nodes: Schema.optionalKey(Schema.Array(Schema.NullOr(GraphActorSchema))),
  }),
});

const ReactionGroupsSchema = Schema.optionalKey(Schema.NullOr(Schema.Array(ReactionGroupSchema)));

/** A comment or a review read for the reactions it wears, by GitHub's id for it. */
const ReactedSchema = Schema.Struct({
  databaseId: Schema.NullOr(Schema.Number),
  reactionGroups: ReactionGroupsSchema,
});

/** Where a page of a list read newest first stands: whether an older page is left, and where it ends. */
const PageInfoSchema = Schema.Struct({
  hasPreviousPage: Schema.Boolean,
  startCursor: Schema.NullOr(Schema.String),
});

/** A comment as the conversation reads it over GraphQL; its rendering and reactions on the newest page alone. */
const GraphCommentSchema = Schema.Struct({
  databaseId: Schema.NullOr(Schema.Number),
  id: Schema.optionalKey(Schema.String),
  author: Schema.NullOr(GraphActorSchema),
  body: Schema.String,
  createdAt: Schema.String,
  url: Schema.String,
  bodyHTML: Schema.optionalKey(Schema.String),
  reactionGroups: ReactionGroupsSchema,
});

/** A review as the conversation reads it over GraphQL; its rendering and reactions on the newest page alone. */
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

/** GitHub's GraphQL answer's data to the conversation read. */
const ConversationAnswerSchema = Schema.Struct({
  repository: Schema.NullOr(
    Schema.Struct({
      pullRequest: Schema.NullOr(
        Schema.Struct({
          id: Schema.optionalKey(Schema.String),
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

/** The reactions a read names, by GitHub's id for what wears them. */
type ReactionsById = ReadonlyMap<number, readonly GitHubReaction[]>;

/**
 * What the GraphQL read says of a conversation: its review threads, and how
 * many past the bound were left on GitHub; and the reactions its
 * description, comments, and reviews wear, the comments and reviews by
 * GitHub's id for them.
 */
interface ReadGraph {
  readonly threads: readonly GitHubReviewThread[];
  readonly left: number;
  readonly descriptionReactions: readonly GitHubReaction[];
  readonly descriptionSubject: string | undefined;
  readonly commentReactions: ReactionsById;
  readonly reviewReactions: ReactionsById;
}

const NO_GRAPH: ReadGraph = {
  threads: [],
  left: 0,
  descriptionReactions: [],
  descriptionSubject: undefined,
  commentReactions: new Map(),
  reviewReactions: new Map(),
};

/** An account as GitHub's GraphQL names one, as the people hold them; a deleted account as GitHub's ghost. */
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

/**
 * The reactions something wears, in GitHub's order: those given, each with
 * who GitHub named of those who gave it where the read asked; a reaction
 * this service does not know of is left out.
 */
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

/** The reactions each of a list wears, by GitHub's id for it. */
function reactionsById(
  list: { readonly nodes: readonly (typeof ReactedSchema.Type | null)[] } | undefined,
): ReactionsById {
  const byId = new Map<number, readonly GitHubReaction[]>();

  for (const node of list?.nodes ?? []) {
    if (node?.databaseId != null) byId.set(node.databaseId, reactionsOf(node.reactionGroups));
  }

  return byId;
}

/** The reactions GitHub's id names, none where it names nothing the read reached. */
function reactionsAt(byId: ReactionsById, id: number | undefined): readonly GitHubReaction[] {
  return (id === undefined ? undefined : byId.get(id)) ?? [];
}

/** The reactions a REST rollup counts, in GitHub's order, those given, naming nobody. */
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

/** One thread as the overview holds it, a draft's comments left out; none where nothing but a draft is left. */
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
      };
    }),
    more: Math.max(0, node.comments.totalCount - read.length),
  };
}

/** What the conversation reads of a pull request: its comments and its reviews, oldest first, as REST names them, and the rest of the GraphQL read. */
interface ConversationRead {
  readonly comments: typeof IssueCommentsSchema.Type;
  readonly reviews: typeof ReviewsSchema.Type;
  readonly graph: ReadGraph;
}

/** Nothing said: what a pull request the repository no longer holds reads as. */
const NOTHING_SAID: ConversationRead = { comments: [], reviews: [], graph: NO_GRAPH };

/** An account as GitHub's GraphQL names one, in REST's record of it, so the conversation reads both alike: a bot by its kind and its login's suffix, a deleted account as GitHub's ghost. */
function restAccountOf(
  author: typeof GraphActorSchema.Type | null,
): typeof GitHubAccountSchema.Type {
  const account = threadAccountOf(author);
  const type = account.bot ? GITHUB_BOT_TYPE : GITHUB_USER_TYPE;

  return author?.avatarUrl === undefined
    ? { login: account.login, id: account.id, type }
    : { login: account.login, id: account.id, type, avatar_url: author.avatarUrl };
}

/** The reactions a comment wears as REST rolls them up, from GraphQL's counts of them; none where the read asked none. */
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

/** A comment GraphQL read, in REST's record of it, with the reactions it wears rolled up as REST rolls them, which a comment past the newest page is counted by. */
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
    ...(reactions === undefined ? undefined : { reactions }),
  };
}

/** A review GraphQL read, in REST's record of it. */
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
  };
}

/** A page of a list read newest first: its nodes, and where the page before it ends. */
interface BackPage<Node> {
  readonly pageInfo: typeof PageInfoSchema.Type;
  readonly nodes: readonly (Node | null)[];
}

/**
 * Every node of a list read newest first, oldest first, from its newest
 * page back, each older page asked by where the page after it starts, up
 * to `maxPages` pages; none past a page GitHub names nothing on.
 */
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

/**
 * The conversation of a pull request in one GraphQL read on the token, and
 * its older pages only where it holds more: its newest comments and reviews
 * with their words as GitHub renders them, the review threads, newest kept
 * up to the bound, each with its first comments up to the bound and how
 * many GitHub holds, since the REST listings name neither whether a thread
 * was resolved nor whether a push outdated it, and the reactions its
 * description, comments, reviews, and thread comments wear; then every
 * older page of its comments and its reviews, read back to the bounds the
 * REST listings were read to, since a reviewer stands by their newest
 * review and the conversation counts the entries it leaves on GitHub.
 * Note that the comments and reviews are read here rather than through
 * their REST listings, because each request waits its turn on the token's
 * one queue, which every part of the overview shares, and GitHub renders
 * a body alike through both. Nothing said where the repository holds no
 * such pull request.
 */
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

/** When a thread was started: its first comment's time. */
function threadAt(thread: GitHubReviewThread): number {
  return thread.comments[0]?.at ?? 0;
}

/**
 * A thread whose review is no entry, a deleted account's or one the review
 * listing never reached, standing at its own time as the review GitHub
 * would draw around it.
 */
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

/** The conversation as a read carries it: every entry it read, oldest first, and how many more the read left on GitHub. */
interface ReadConversation {
  readonly entries: readonly GitHubConversationEntry[];
  readonly left: number;
}

/**
 * The conversation: every comment that says something and every review
 * that decides, says something, or started a review thread, each thread
 * under the review its first comment was made in, in time order, and the
 * threads left on GitHub counted. A review that only commented, said nothing, and started no
 * thread is GitHub's wrapper for a reply in a thread drawn under its own
 * review, and a draft review is its author's alone, so neither is an
 * entry; a thread whose review is no entry stands at its own time.
 */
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
        // Note that a comment past the GraphQL read's newest page is counted by its rollup instead, as is every comment read from its REST listing where GitHub refused that read.
        reactions:
          comment.id !== undefined && read.commentReactions.has(comment.id)
            ? reactionsAt(read.commentReactions, comment.id)
            : rolledUpReactions(comment.reactions),
        subject: comment.node_id,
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

/**
 * The repository's open pull requests a stack is worked out from, a page
 * at a time in GraphQL reads: each by its number, words, and branches, and
 * whether its head is a fork's, and where the next page starts. Its first
 * page asks the merge box's fields of the pull request beside them
 * (`$merging`), so the overview spends one GraphQL request, and one turn of
 * the token's throttle, on both.
 */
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

/** A later page of the listing, which asks no merge fields. */
const OpenPullRequestsAnswerSchema = Schema.Struct({
  repository: Schema.NullOr(Schema.Struct({ pullRequests: OpenPullRequestsSchema })),
});

/** The listing's first page, with the merge box's fields beside it. */
const FirstOpenPageAnswerSchema = Schema.Struct({
  repository: Schema.NullOr(
    Schema.Struct({ pullRequests: OpenPullRequestsSchema, ...MergingFieldsSchema.fields }),
  ),
});

type OpenPullRequestNodes = (typeof OpenPullRequestsSchema.Type)["nodes"];

/** The open pull requests a page lists, as a stack is worked out from them. */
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

/** What the stack's listing read: the repository's open pull requests, none where they could not all be read, and the merge box its first page asked beside them, none where GitHub would not say and undefined where it refused that page. */
interface OpenListing {
  readonly open: readonly StackCandidate[] | undefined;
  readonly merging: Option.Option<PullRequestMerging> | undefined;
}

/**
 * The repository's every open pull request, page after page up to the
 * bound, as a stack is worked out from them, with the merge box of pull
 * request `number` its first page asked beside them. Note that a listing
 * cut short is none rather than what it got to, because a pull request it
 * left out could be the second on a branch, which unmakes an edge the rest
 * would make, while the merge box its first page read still stands; and
 * that a read that fails, or that GitHub answers only with errors, is none
 * too, said once in the log, because the header stands without its stack,
 * with no merge box read where its first page failed, which the caller
 * then asks on its own.
 */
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

/** A pull request read whole, with GitHub's rendering of its description, as its overview reads it. */
export type OverviewPull = typeof OverviewPullSchema.Type;

/** One pull request of the repository by number, whole and rendered, as its overview reads it; none where the repository has no such one. */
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

/** What a pull request read whole says of it to the overview's parts: its number, where it stands, and its page. */
export function overviewPullSubject(
  pull: OverviewPull,
): Pick<GitHubPullRequest, "number" | "state" | "url"> {
  const { number, state, url } = pullRequestOf(pull);

  return { number, state, url };
}

/**
 * A pull request itself as its overview draws it, read on the token in one
 * ask with GitHub's rendering of its description: its branches, its times,
 * its mergeability, who opened it, who it still asks for a review, and its
 * labels. Where `stacked` says it was open as last read, the repository's
 * open pull requests are read beside it for the stack it stands in, which
 * one no longer open stands in none of, and its merge box in the same
 * GraphQL request. The pull request is read whole where it was not already,
 * as `reached`. None where the repository holds no such pull request.
 */
export const pullRequestOverview = /* @__PURE__ */ Effect.fn("web/pullRequestOverview")(function* (
  bearer: GitHubBearer,
  fullName: string,
  number: number,
  stacked: boolean,
  reached?: OverviewPull,
): Effect.fn.Return<Option.Option<GitHubOverviewRead>, PullRequestReadFailure> {
  const [read, listing] = yield* Effect.all(
    [
      // Note that a pull request already read whole, as the read that reached it, is not asked again, since each request waits its turn on the token's one queue.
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
    // Note that the REST read says nothing of the merge queue, so the pull request's own place in it is the listing's.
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

/**
 * The conversation's comments and reviews from their REST listings, every
 * page, with none of what only GraphQL says, as the conversation is read
 * where GitHub refuses its GraphQL read.
 */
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

/**
 * A pull request's conversation, read on the token in one GraphQL read
 * (`conversationReadOf`): its comments, its reviews, which both name where
 * each reviewer stands and join its comments as its conversation, and its
 * review threads, each under its review, with the reactions its
 * description and every entry wear; read from the REST listings instead
 * where GitHub refuses that read. `pullRequest.url` is the pull request's own page, which an entry
 * GitHub names no page of opens. A pull request the repository does not hold
 * reads as nobody having said anything.
 */
export const pullRequestConversation = /* @__PURE__ */ Effect.fn("web/pullRequestConversation")(
  function* <R = never>(
    bearer: GitHubBearer,
    fullName: string,
    pullRequest: { readonly number: number; readonly url: string },
    viewer: Effect.Effect<ViewerReads | undefined, never, R> = Effect.succeed(undefined),
    paging?: ConversationPaging,
  ): Effect.fn.Return<GitHubOverviewConversation, PullRequestReadFailure, R> {
    const { number } = pullRequest;

    // The member's own read runs beside the App's and is waited on only briefly once they land, so it never holds the conversation.
    const viewing = yield* Effect.forkChild(viewer);

    // Note that where GitHub refuses the GraphQL read, the conversation is read from the REST listings instead, without its threads or reactions, so it still stands; the cost of the second read falls on that failure alone.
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

    // Note that the entries are paged as the member reads them, their own reactions and rights among them, so a cursor's digest moves where those do.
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
    };
  },
);

/**
 * How long the conversation waits, once the App's reads land, on the
 * member's own read of which reactions they gave; past it the conversation
 * is answered without them.
 */
const VIEWER_GRACE = Duration.millis(750);

/** Whether the member may edit what `subject` names, as their own read says, as a key to spread; none where it was not read. */
function editableOf(
  editable: ViewerReads["editable"] | undefined,
): (subject: string | undefined) => { readonly editable?: boolean } {
  return (subject) => {
    const may = subject === undefined ? undefined : editable?.get(subject);

    return may === undefined ? {} : { editable: may };
  };
}

/**
 * The reactions marked with whether the member gave each, by what their own
 * read says of the subject wearing them; left unmarked where their read was
 * not made or did not reach that subject.
 */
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

/** GitHub's word, on the member's own token, for whether they gave each reaction something wears. */
const ViewerGroupsSchema = Schema.optionalKey(
  Schema.NullOr(
    Schema.Array(Schema.Struct({ content: Schema.String, viewerHasReacted: Schema.Boolean })),
  ),
);

/** Something read for which reactions the member gave it, and whether they may edit it, by its GraphQL id. */
const ViewedSchema = Schema.Struct({
  id: Schema.String,
  reactionGroups: ViewerGroupsSchema,
  viewerCanUpdate: Schema.optionalKey(Schema.Boolean),
});

const ViewedListSchema = Schema.optionalKey(
  Schema.Struct({ nodes: Schema.Array(Schema.NullOr(ViewedSchema)) }),
);

/**
 * Which reactions the member reading gave, and which words they may edit,
 * read on their own GitHub token, since a read on the App's token answers
 * for the App's bot: the description's reactions, and the newest comments
 * and reviews and every thread comment, each by its GraphQL id, as the
 * conversation's own read bounds them.
 */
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

/** The reactions GitHub says the viewer gave, among those this service knows. */
function givenOf(groups: (typeof ViewedSchema.Type)["reactionGroups"]): ReadonlySet<Reaction> {
  return new Set(
    (groups ?? []).flatMap((group) => {
      const content = GRAPHQL_REACTION.get(group.content);

      return group.viewerHasReacted && content !== undefined ? [content] : [];
    }),
  );
}

/**
 * Which reactions the member gave, and which words they may edit, read on
 * their own token; none where GitHub would not answer them, which leaves
 * the conversation unmarked rather than failing it, said once in the log.
 */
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

/**
 * How many deployments of the head one read asks for, newest first: GitHub's
 * most, so a redeployed environment leaves room for the others. Note that it
 * is one page and never more, because paging would make the read's requests
 * grow with how often one environment redeployed.
 */
const DEPLOYMENTS_ASKED = 100;

/**
 * The deployments of a pull request's head, in one GraphQL read whatever
 * their number: the head is the pull request's last commit, so no read of
 * its commit comes first, and each deployment carries its newest status,
 * where REST would ask once for the list and once more for each status.
 */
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

/** GitHub's GraphQL answer's data to the deployments read. */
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

/** GitHub's words for where a deployment or its newest status stands, as the wire says each; any it adds reads as still deploying. */
const GITHUB_DEPLOYMENT_STATE = new Map<string, DeploymentState>([
  ["SUCCESS", DEPLOYMENT_STATE.READY],
  ["ACTIVE", DEPLOYMENT_STATE.READY],
  ["FAILURE", DEPLOYMENT_STATE.FAILED],
  ["ERROR", DEPLOYMENT_STATE.FAILED],
  ["INACTIVE", DEPLOYMENT_STATE.INACTIVE],
  ["DESTROYED", DEPLOYMENT_STATE.INACTIVE],
  ["ABANDONED", DEPLOYMENT_STATE.INACTIVE],
]);

/** The address a deployment serves, only where it is https, since the window opens it in the browser. */
function deploymentUrlOf(spelled: string | null | undefined): string | null {
  if (spelled === null || spelled === undefined) return null;

  try {
    return new URL(spelled).protocol === "https:" ? spelled : null;
  } catch {
    return null;
  }
}

/** One deployment as the wire carries it; none for one GitHub names no environment of. */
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

/** The newest deployment of each environment, newest first, up to the bound. */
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

/**
 * A pull request's head's deployments, such as its Vercel Previews: the
 * newest of each environment, newest first, up to the bound, each with
 * where its newest status left it and the https address it serves. A pull
 * request the repository does not hold, or a repository where the App may
 * not read deployments, lists none, said once in the log, rather than
 * failing the checks read it stands beside.
 */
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

/** One comment of the member's own pending review, as GitHub holds it: where it stands, the published thread it replies on where it does, its words, and who, as an account. */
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

/** The member's own pending review on a pull request, as the conversation's read carries it: how many comments it holds, and those comments, up to the bound. */
export interface ViewerPendingReview {
  readonly comments: number;
  readonly drafts: readonly GitHubPendingComment[];
}

/** At most this many pending reviews are read to find the member's own; GitHub shows a member only theirs, so one is the most ever answered. */
const VIEWER_PENDING_READ = 10;

/**
 * Note that a pending comment's lines are read off its thread, because GitHub
 * keeps the side a comment counts on on the thread alone, and its REST reads
 * of a pending comment answer no line at all. The member's own pending threads
 * stand among the pull request's threads on their own token, the newest last.
 */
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

/** A side as GitHub's GraphQL spells it. */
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

/** GitHub's GraphQL word for a side, as the wire spells it. */
const SIDE_OF_GRAPHQL = { LEFT: DIFF_SIDE.LEFT, RIGHT: DIFF_SIDE.RIGHT } as const satisfies Record<
  "LEFT" | "RIGHT",
  DiffSide
>;

/** The pending review's state, as GitHub's GraphQL spells a comment's. */
const PENDING_STATE = "PENDING";

/**
 * The comments of the review `reviewId` on the pull request's threads that
 * are still pending, oldest first, up to the bound, each placed by its
 * thread; a range of one line is named by its line alone, as a thread made
 * on one line is. One on a thread a comment already published on is a reply
 * there, and names that thread, which the window draws it in.
 */
function pendingCommentsOf(pull: PendingAnswerPull, reviewId: string): GitHubPendingComment[] {
  const drafts = (pull.reviewThreads?.nodes ?? []).flatMap((thread) => {
    if (thread === null) return [];
    const side = SIDE_OF_GRAPHQL[thread.diffSide];
    const startSide = thread.startDiffSide === null ? null : SIDE_OF_GRAPHQL[thread.startDiffSide];
    const oneLine = thread.startLine === thread.line && (startSide === null || startSide === side);

    // Note that the thread's first comment is read beside its last ones, since a long run of pending replies can push every published one out of that window.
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

/**
 * The review the member holds pending on the pull request, read on their
 * own token, since nobody else sees it: how many comments it holds, and
 * those comments where its threads name them; none where they hold none,
 * and none where GitHub would not answer them, which leaves the
 * conversation without it rather than failing it, said once in the log.
 */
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

/** What the member reading may do to the pull request, as GitHub answers on their own token: edit it, and merge it past its base's rules; and what holds its merge up, which the rules are weighed against. */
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

/** Whether the member reading administers the repository, as REST's own `permissions` answers on their token. */
const RepositoryRoleSchema = Schema.Struct({
  permissions: Schema.optionalKey(Schema.Struct({ admin: Schema.Boolean })),
});

/** The rules standing on a branch, each by the ruleset it comes from. */
const BranchRulesSchema = Schema.Array(
  Schema.Struct({ type: Schema.String, ruleset_id: Schema.Number }),
);

/** Whether the member reading may bypass a ruleset, as GitHub answers on their token. */
const RulesetBypassSchema = Schema.Struct({
  current_user_can_bypass: Schema.optionalKey(Schema.String),
});

/** The kinds of ruleset rule whose hold on a merge the pull request's own read can tell. */
const HOLDING_RULE = {
  PULL_REQUEST: "pull_request",
  REQUIRED_STATUS_CHECKS: "required_status_checks",
} as const;

/** What a ruleset answers for a member it never lets past. */
const NEVER_BYPASSES = "never";

/** The reviews' sums that hold a merge up. */
const REVIEW_HELD: ReadonlySet<string> = new Set(["REVIEW_REQUIRED", "CHANGES_REQUESTED"]);

/** What the member reading may do to a pull request: edit its description, and merge it without waiting for its base's rules. */
export interface ViewerRights {
  readonly canEditDescription: boolean;
  readonly canBypassRules: boolean;
}

/** What a member may do where GitHub would not say: nothing. */
export const NO_VIEWER_RIGHTS: ViewerRights = { canEditDescription: false, canBypassRules: false };

/** The kinds of rule the pull request still falls short of, as its own read says: its reviews, and its head's checks. */
function heldRuleTypes(pull: ViewerRightsPull): ReadonlySet<string> {
  const rollup = pull.commits.nodes[0]?.commit.statusCheckRollup?.state;

  return new Set([
    ...(REVIEW_HELD.has(pull.reviewDecision ?? "") ? [HOLDING_RULE.PULL_REQUEST] : []),
    ...(rollup === "SUCCESS" ? [] : [HOLDING_RULE.REQUIRED_STATUS_CHECKS]),
  ]);
}

/**
 * Whether a ruleset on the base that holds the merge up never lets the
 * member past, each read on their token: the branch's rules of a kind the
 * pull request falls short of, then each of their rulesets. Note that an
 * admin's role passes classic branch protection but no ruleset that leaves
 * them off its bypass list, as GitHub's own bypass does.
 */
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

/**
 * Whether an admin of the repository may merge the pull request past its
 * base's rules where `viewerCanMergeAsAdmin` said not: their REST role says
 * admin, and no ruleset holding the merge up leaves them off its bypass
 * list. Note that we read the role, because a GitHub App's user token
 * answers `viewerCanMergeAsAdmin` false for a real admin where the App holds
 * no Administration permission, though GitHub takes the admin's merge on
 * that same token. False where GitHub would not answer, said in the log.
 */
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

/**
 * What the member may do to the pull request, read on their own token,
 * since a read on the App's token answers for the App's bot: edit its
 * description, and merge it past its base's rules, as GitHub's own bypass
 * offers an admin, by GitHub's word or by their role (`adminMayBypass`).
 * Nothing where GitHub would not answer them, which leaves the description
 * unedited and the rules standing rather than failing the read, said once
 * in the log.
 */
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

/** The repository's labels, as its pickers list them. */
const LabelsSchema = Schema.Array(Schema.Struct({ name: Schema.String, color: Schema.String }));

/**
 * The users who may be assigned in the repository, each an account: who the
 * reviewer picker offers. Note that they are read rather than its
 * collaborators, because GitHub lists an installation token no collaborator
 * whose access comes through the organization, which leaves an
 * organization's repository with nobody to ask.
 */
const AssigneesSchema = Schema.Array(GitHubAccountSchema);

/** The teams that reach the repository. */
const TeamsSchema = Schema.Array(TeamSchema);

/** The most pages of each of the pickers' listings read: their bound, a hundred to a page. */
const OPTIONS_MAX_PAGES = Math.ceil(OVERVIEW_BOUNDS.MAX_OPTIONS / PEOPLE_PER_PAGE);

/** What the reviewer and label pickers offer, read of the repository: its labels, its assignable users, and its teams, each up to the bound. */
export interface GitHubReviewOptions {
  readonly labels: readonly GitHubLabel[];
  readonly users: readonly GitHubAccount[];
  readonly teams: readonly GitHubTeam[];
}

/**
 * One of the pickers' listings, every page up to the bound. Note that one
 * the App may not read, as the teams of a repository a person owns or of an
 * installation that never granted the read, lists none, said once in the
 * log, because the others stand without it; and that any other failure, a
 * GitHub that did not answer, fails the read, so the pickers read it again
 * rather than hold an empty list that is no answer at all.
 */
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

/**
 * What the reviewer and label pickers offer, read on the token of the
 * agent's repository in three asks at once: its labels, its assignable
 * users, who may be asked for a review, and the teams that reach it.
 */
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
