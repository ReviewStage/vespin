/**
 * fixture-pull-requests.ts -- the pull requests the Inbox fixture's invitations agent opened, as the host holds their parts for a Pull request surface: one ready to merge with its checks green, one whose checks failed, the two standing in one stack, and one second in its merge queue, each with the repository's reviewers and labels to pick from; and how a change made to one moves it.
 *
 * The Inbox fixture lays them on the document where the host holds a pull
 * request's parts by its repository (`LIVE_READ.REPOSITORY_PULL_REQUEST`,
 * its checks, its conversation), each under the fixture's workspace, the
 * agent's repository, and its number, so the iPhone's pull request screen
 * reads them as it reads a live run's. A fixture run asks GitHub nothing, so
 * a change a screen makes is answered as made (`fixture-inbox.ts`'s act
 * door) and handed back here as a move (`pullRequestMovedBy`), which the run
 * keeps and lays over the parts: merged, out of the merge queue, into it,
 * closed, reopened, or turned to a draft and back, and its title as it was
 * last edited. The ready one's files changed are answered too
 * (`fixtureChanges`), one of them marked viewed, a long generated file among
 * them, so a flow opens Files changed and times its longest diff. Every
 * person, repository, and line here is invented.
 */

import {
  type AgentChangedFile,
  type AgentOverviewPullRequest,
  CHANGED_FILE_STATUS,
  CHECK_STATE,
  CHECK_SUMMARY,
  type CheckState,
  CONVERSATION_ENTRY,
  DIFF_SIDE,
  type GitHubPerson,
  MERGE_STATE,
  PATCH_OMITTED,
  PULL_REQUEST_STATE,
  type PullRequestCheck,
  REVIEW_DECISION,
  REVIEW_STATE,
  type ReviewState,
  type ReviewThread,
} from "@repo/features/agent-wire";
import { CHAPTERS_MODEL } from "@repo/features/chapters-model-choice";
import { LIVE_READ } from "@repo/features/live-wire";
import {
  CHAPTER_KIND,
  CHAPTER_RISK,
  type Chapter,
  HEADER_ONLY_OLD_START,
  LINE_REF_SIDE,
} from "@repo/features/pull-request-chapters";
import type { PullRequestChaptersAnswerView } from "@repo/features/pull-request-chapters-view";
import {
  PULL_REQUEST_CHAPTERS_STATE,
  type PullRequestChaptersAnswer,
  type PullRequestChaptersState,
} from "@repo/features/pull-request-chapters-wire";
import type {
  RepositoryChangesAnswerView,
  RepositoryOverviewChecksAnswerView,
  RepositoryOverviewConversationAnswerView,
  RepositoryOverviewPullRequestAnswerView,
  RepositoryPullRequestViewedAnswerView,
  RepositoryReviewOptionsAnswerView,
} from "@repo/features/pull-request-view";
import {
  FILE_VIEWED_STATE,
  MERGE_METHOD,
  PULL_REQUEST_ACTION,
  PULL_REQUEST_WRITE_OUTCOME,
  type PullRequestActionRequest,
  REACTION,
} from "@repo/features/pull-request-write-wire";
import type { AppRepositoryPullRequestHeld, AppStateSnapshot } from "./app-state.js";
import { FIXTURE_IDS } from "./fixture-stage.js";

/** The repository the invitations agent the Inbox fixture stages works in (`fixture-inbox.ts`), in the fixture's workspace. */
const REPOSITORY = "acme/relay";

const REPOSITORY_URL = `https://github.com/${REPOSITORY}`;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** When the fixture's chunk landed, which every instant here is counted back from. */
const LANDED = Date.now();

const ADA: GitHubPerson = { login: "dastratakos", bot: false };
const GRACE: GitHubPerson = { login: "danamoreno", bot: false };
const LINUS: GitHubPerson = { login: "linus", bot: false };
const REVIEW_BOT: GitHubPerson = { login: "relay-review[bot]", bot: true };

/** The member reading, whose pending review the queued pull request holds. */
const MEMBER: GitHubPerson = { login: "dana", bot: false };

/** The pull requests, by their numbers. */
export const FIXTURE_PULL_REQUEST = {
  /** Open, its checks green and approved, ready to merge at once. */
  READY: 128,
  /** Open, a check failed and another still running, changes asked for. */
  FAILING: 127,
  /** Open, its checks green and approved, second in the merge queue. */
  QUEUED: 126,
} as const;

/** How a change a screen made moved a pull request. */
export const PULL_REQUEST_MOVE = {
  MERGED: "merged",
  DEQUEUED: "dequeued",
  QUEUED: "queued",
  CLOSED: "closed",
  REOPENED: "reopened",
  READY: "ready",
  DRAFTED: "drafted",
} as const;

export type PullRequestMove = (typeof PULL_REQUEST_MOVE)[keyof typeof PULL_REQUEST_MOVE];

/** What a fixture run's changes left of one pull request: the last move of where it stands, and the title it was last given. */
export interface PullRequestMoved {
  readonly move?: PullRequestMove | undefined;
  readonly title?: string | undefined;
}

/** What a fixture run's changes left, by the pull request's number. */
export type PullRequestMoves = ReadonlyMap<number, PullRequestMoved>;

/** How a change moves where its pull request stands, as GitHub would take it; none for a change that moves no state. */
function pullRequestMoveOf(request: PullRequestActionRequest): PullRequestMove | undefined {
  switch (request.action) {
    case PULL_REQUEST_ACTION.MERGE:
      return PULL_REQUEST_MOVE.MERGED;
    case PULL_REQUEST_ACTION.DEQUEUE:
      return PULL_REQUEST_MOVE.DEQUEUED;
    case PULL_REQUEST_ACTION.ENABLE_AUTO_MERGE:
      return PULL_REQUEST_MOVE.QUEUED;
    case PULL_REQUEST_ACTION.CLOSE:
      return PULL_REQUEST_MOVE.CLOSED;
    case PULL_REQUEST_ACTION.REOPEN:
      return PULL_REQUEST_MOVE.REOPENED;
    case PULL_REQUEST_ACTION.READY_FOR_REVIEW:
      return PULL_REQUEST_MOVE.READY;
    case PULL_REQUEST_ACTION.CONVERT_TO_DRAFT:
      return PULL_REQUEST_MOVE.DRAFTED;
    default:
      return undefined;
  }
}

/** What `moved` becomes once `request` lands, as GitHub would take it: a new title kept, or where it stands moved; none for a change that moves nothing a screen draws. */
export function pullRequestMovedBy(
  moved: PullRequestMoved | undefined,
  request: PullRequestActionRequest,
): PullRequestMoved | undefined {
  if (request.action === PULL_REQUEST_ACTION.EDIT_TITLE) return { ...moved, title: request.title };
  const move = pullRequestMoveOf(request);

  return move === undefined ? undefined : { ...moved, move };
}

/** The review threads a fixture run resolved, true, or opened again, false, by GitHub's id for each. */
export type ThreadResolves = ReadonlyMap<string, boolean>;

/** The thread a change resolves or opens again, and which; none for a change to anything else. */
export function threadResolveOf(
  request: PullRequestActionRequest,
): { readonly threadId: string; readonly resolved: boolean } | undefined {
  switch (request.action) {
    case PULL_REQUEST_ACTION.RESOLVE_THREAD:
      return { threadId: request.threadId, resolved: true };
    case PULL_REQUEST_ACTION.UNRESOLVE_THREAD:
      return { threadId: request.threadId, resolved: false };
    default:
      return undefined;
  }
}

/** One check, begun `ago` before the fixture landed and run for `ran`; one still running has run for none. */
function check(name: string, state: CheckState, ago: number, ran: number): PullRequestCheck {
  const startedAt = LANDED - ago;

  return {
    name,
    app: "GitHub Actions",
    state,
    url: `${REPOSITORY_URL}/actions/runs/${name}`,
    startedAt,
    completedAt: state === CHECK_STATE.PENDING ? null : startedAt + ran,
  };
}

/** A pull request with no description, as GitHub answers one: both forms empty. */
const NO_DESCRIPTION = { body: "", html: "" } as const;

/** A pull request as its own read answers it, open, before any move. */
function pullRequestOf(
  number: number,
  title: string,
  head: string,
  standing: Pick<AgentOverviewPullRequest, "merge" | "merging" | "requested"> &
    Partial<Pick<AgentOverviewPullRequest, "labels" | "stack">>,
  description: Pick<AgentOverviewPullRequest, "body" | "html"> = NO_DESCRIPTION,
): AgentOverviewPullRequest {
  return {
    number,
    title,
    url: `${REPOSITORY_URL}/pull/${number}`,
    state: PULL_REQUEST_STATE.OPEN,
    ...description,
    base: "main",
    head,
    createdAt: LANDED - 3 * HOUR,
    mergedAt: null,
    author: ADA,
    labels: [],
    ...standing,
  };
}

/** The ready pull request's description, as its agent wrote it and as GitHub renders it, so its page draws one. */
const READY_DESCRIPTION = {
  body: [
    "Adds **Invite by email** to Settings › Members, which sends the invitation through Resend.",
    "",
    "- Checks the address before it sends",
    "- Shows the invitation as pending until it's accepted",
  ].join("\n"),
  html: [
    "<p>Adds <strong>Invite by email</strong> to Settings › Members, which sends the invitation through Resend.</p>",
    "<ul><li>Checks the address before it sends</li><li>Shows the invitation as pending until it's accepted</li></ul>",
  ].join("\n"),
} as const;

/** The queued pull request's description, long enough that a phone folds it behind Show more. */
const QUEUED_DESCRIPTION = {
  body: [
    "Sends the invitation from the workspace's own address rather than the app's, so a teammate sees who invited them before they open it.",
    "",
    "## Why",
    "",
    "Invitations from a no-reply address were landing in spam for two of the three pilot workspaces, and nobody could tell whose invite it was.",
    "",
    "## What changes",
    "",
    "- The sender is the workspace's verified domain, falling back to the app's address",
    "- The subject names the workspace and the member who invited",
    "- A reply goes to the inviting member",
    "- The plain-text part matches the HTML one",
    "",
    "## How it was checked",
    "",
    "- Sent to Gmail, Outlook and Fastmail inboxes from a verified and an unverified domain",
    "- Ran the invite flow end to end on staging",
    "- Checked the fallback when the domain's verification lapses",
    "",
    "## Follow-ups",
    "",
    "- Let an owner choose the sender name",
    "- Show the sender in Settings › Members before it sends",
  ].join("\n"),
  html: "<p>Sends the invitation from the workspace's own address rather than the app's, so a teammate sees who invited them before they open it.</p><h2>Why</h2><p>Invitations from a no-reply address were landing in spam for two of the three pilot workspaces, and nobody could tell whose invite it was.</p><h2>What changes</h2><ul><li>The sender is the workspace's verified domain, falling back to the app's address</li><li>The subject names the workspace and the member who invited</li><li>A reply goes to the inviting member</li><li>The plain-text part matches the HTML one</li></ul><h2>How it was checked</h2><ul><li>Sent to Gmail, Outlook and Fastmail inboxes from a verified and an unverified domain</li><li>Ran the invite flow end to end on staging</li><li>Checked the fallback when the domain's verification lapses</li></ul><h2>Follow-ups</h2><ul><li>Let an owner choose the sender name</li><li>Show the sender in Settings › Members before it sends</li></ul>",
} as const;

/** The stack the ready and the failing ones stand in, base first as the service lists it, so the failing one's heading says Stack 2/2 and the ready one's Stack 1/2. */
const INVITE_STACK = [
  {
    number: FIXTURE_PULL_REQUEST.READY,
    title: "Invite a teammate by email",
    url: `${REPOSITORY_URL}/pull/${FIXTURE_PULL_REQUEST.READY}`,
    draft: false,
  },
  {
    number: FIXTURE_PULL_REQUEST.FAILING,
    title: "Expire an invite after seven days",
    url: `${REPOSITORY_URL}/pull/${FIXTURE_PULL_REQUEST.FAILING}`,
    draft: false,
  },
];

/** The ready pull request's head commit, which its files are read at too. */
const READY_HEAD_SHA = "4f1c2d9e8b7a6f5e4d3c2b1a0f9e8d7c6b5a4f3e";

const READY = pullRequestOf(
  FIXTURE_PULL_REQUEST.READY,
  "Invite a teammate by email",
  "agent/invites",
  {
    merge: MERGE_STATE.CLEAN,
    requested: [],
    stack: INVITE_STACK,
    // Note that its labels run from a light fill to a dark one, so a shot shows each kind of words, dark and white.
    labels: [
      { name: "enhancement", color: "a2eeef" },
      { name: "invites", color: "1d76db" },
      { name: "needs design", color: "1d1d1f" },
    ],
    merging: {
      methods: [MERGE_METHOD.SQUASH, MERGE_METHOD.MERGE],
      autoMergeAllowed: true,
      queue: false,
      queued: null,
      autoMerge: null,
      headSha: READY_HEAD_SHA,
      review: REVIEW_DECISION.APPROVED,
      checks: CHECK_SUMMARY.PASSING,
    },
  },
  READY_DESCRIPTION,
);

const FAILING = pullRequestOf(
  FIXTURE_PULL_REQUEST.FAILING,
  "Expire an invite after seven days",
  "agent/invite-expiry",
  {
    merge: MERGE_STATE.BLOCKED,
    requested: [LINUS],
    stack: INVITE_STACK,
    merging: {
      methods: [MERGE_METHOD.SQUASH, MERGE_METHOD.MERGE],
      autoMergeAllowed: true,
      queue: false,
      queued: null,
      autoMerge: null,
      headSha: "9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b",
      review: REVIEW_DECISION.CHANGES_REQUESTED,
      checks: CHECK_SUMMARY.FAILING,
    },
  },
);

const QUEUED = pullRequestOf(
  FIXTURE_PULL_REQUEST.QUEUED,
  "Send the invite email from the workspace",
  "agent/invite-email",
  {
    merge: MERGE_STATE.CLEAN,
    requested: [],
    merging: {
      methods: [MERGE_METHOD.SQUASH],
      autoMergeAllowed: true,
      queue: true,
      queued: { position: 2 },
      autoMerge: null,
      headSha: "1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c",
      review: REVIEW_DECISION.APPROVED,
      checks: CHECK_SUMMARY.PASSING,
    },
  },
  QUEUED_DESCRIPTION,
);

/** What the repository offers each pull request's reviewer and label pickers: its labels, the people it may assign, the author among them, and a team. */
const REVIEW_OPTIONS: RepositoryReviewOptionsAnswerView = {
  labels: [
    { name: "bug", color: "d73a4a" },
    { name: "enhancement", color: "a2eeef" },
    { name: "invites", color: "1d76db" },
    { name: "needs design", color: "1d1d1f" },
  ],
  users: [ADA, GRACE, LINUS],
  teams: [{ slug: "web", name: "web-team" }],
};

/** The checks each ran, failed first and then running, as the service lists them. */
const CHECKS: ReadonlyMap<number, readonly PullRequestCheck[]> = new Map([
  [
    FIXTURE_PULL_REQUEST.READY,
    [
      check("build", CHECK_STATE.PASSED, 40 * MINUTE, 2 * MINUTE),
      check("lint", CHECK_STATE.PASSED, 40 * MINUTE, MINUTE),
      check("typecheck", CHECK_STATE.PASSED, 40 * MINUTE, 3 * MINUTE),
      check("test", CHECK_STATE.PASSED, 40 * MINUTE, 5 * MINUTE),
      check("bench", CHECK_STATE.SKIPPED, 40 * MINUTE, 0),
    ],
  ],
  [
    FIXTURE_PULL_REQUEST.FAILING,
    [
      check("test", CHECK_STATE.FAILED, 25 * MINUTE, 4 * MINUTE),
      check("e2e", CHECK_STATE.PENDING, 6 * MINUTE, 0),
      check("build", CHECK_STATE.PASSED, 25 * MINUTE, 2 * MINUTE),
      check("lint", CHECK_STATE.PASSED, 25 * MINUTE, MINUTE),
      check("typecheck", CHECK_STATE.PASSED, 25 * MINUTE, 3 * MINUTE),
    ],
  ],
  [
    FIXTURE_PULL_REQUEST.QUEUED,
    [
      check("build", CHECK_STATE.PASSED, 2 * HOUR, 2 * MINUTE),
      check("lint", CHECK_STATE.PASSED, 2 * HOUR, MINUTE),
      check("typecheck", CHECK_STATE.PASSED, 2 * HOUR, 3 * MINUTE),
      check("test", CHECK_STATE.PASSED, 2 * HOUR, 6 * MINUTE),
    ],
  ],
]);

/** A comment or a review on one of them, `ago` before the fixture landed. */
function entry(number: number, by: GitHubPerson, body: string, ago: number, state?: ReviewState) {
  const url = `${REPOSITORY_URL}/pull/${number}#${state === undefined ? "issuecomment" : "pullrequestreview"}-${ago}`;
  const at = LANDED - ago;

  return state === undefined
    ? { kind: CONVERSATION_ENTRY.COMMENT, by, html: `<p>${body}</p>`, body, at, url }
    : { kind: CONVERSATION_ENTRY.REVIEW, by, state, html: `<p>${body}</p>`, body, at, url };
}

/** The thread the failing pull request's review started on its expiry check, answered by its author, each comment by GitHub's id, as the service's read names it, so it offers Add reaction (`reactionMenu`). */
const EXPIRY_THREAD = {
  path: "src/invites/expiry.ts",
  line: 20,
  startLine: 18,
  originalLine: 20,
  originalStartLine: 18,
  side: DIFF_SIDE.RIGHT,
  startSide: DIFF_SIDE.RIGHT,
  diffHunk: "@@ -15,3 +15,6 @@ export function expired(invite: Invite): boolean {",
  resolved: false,
  outdated: false,
  id: "PRRT_expiry",
  comments: [
    {
      by: GRACE,
      html: "<p>This reads <code>Date.now()</code> twice.</p>",
      body: "This reads `Date.now()` twice.",
      at: LANDED - 15 * MINUTE,
      url: `${REPOSITORY_URL}/pull/127#discussion_r18`,
      subject: "PRRC_expiry_18",
    },
    {
      by: ADA,
      html: "<p>Good catch, it takes the request's time now.</p>",
      body: "Good catch, it takes the request's time now.",
      at: LANDED - 5 * MINUTE,
      url: `${REPOSITORY_URL}/pull/127#discussion_r19`,
      subject: "PRRC_expiry_19",
    },
  ],
  more: 0,
} as const;

/** A comment of the member's pending review on the queued pull request, starting a thread of its own on `line` of `path`, `ago` before the fixture landed. */
function pendingDraft(id: string, path: string, line: number, body: string, ago: number) {
  return {
    id,
    by: MEMBER,
    path,
    line,
    startLine: null,
    side: DIFF_SIDE.RIGHT,
    startSide: null,
    html: `<p>${body}</p>`,
    body,
    at: LANDED - ago,
  };
}

/** The review bot's thread on the ready pull request's resend, on the line that renews an expired invitation, so a file's diff stands a thread under its line; resolved, so the ready pull request still reads Ready to merge with nothing unresolved, as the failing one alone stands a thread open. */
const RESEND_THREAD = {
  path: "src/invites/resend.ts",
  line: 16,
  startLine: null,
  originalLine: 16,
  originalStartLine: null,
  side: DIFF_SIDE.RIGHT,
  startSide: null,
  diffHunk: "",
  resolved: true,
  outdated: false,
  comments: [
    {
      by: REVIEW_BOT,
      html: "<p>Should a renewed invite keep its original sender?</p>",
      body: "Should a renewed invite keep its original sender?",
      at: LANDED - 30 * MINUTE,
      url: `${REPOSITORY_URL}/pull/128#discussion_r1701`,
    },
    {
      by: ADA,
      html: "<p>Yes, kept as is.</p>",
      body: "Yes, kept as is.",
      at: LANDED - 25 * MINUTE,
      url: `${REPOSITORY_URL}/pull/128#discussion_r1702`,
    },
  ],
  more: 0,
  id: "PRRT_resend",
} satisfies ReviewThread;

/** Each one's conversation: where its reviewers stand, and its comments and reviews, oldest first; the queued one's with the member's pending review of two comments, which nobody else sees until they submit it. */
const CONVERSATIONS: ReadonlyMap<number, RepositoryOverviewConversationAnswerView> = new Map([
  [
    FIXTURE_PULL_REQUEST.READY,
    {
      pullRequest: {
        reviewers: [
          { by: GRACE, state: REVIEW_STATE.APPROVED },
          { by: REVIEW_BOT, state: REVIEW_STATE.COMMENTED },
        ],
        conversation: [
          {
            ...entry(
              128,
              REVIEW_BOT,
              "One note on the expiry check; the rest reads well.",
              30 * MINUTE,
              REVIEW_STATE.COMMENTED,
            ),
            threads: [RESEND_THREAD],
          },
          entry(
            128,
            GRACE,
            "Reusing memberships keeps removal simple. Ship it.",
            20 * MINUTE,
            REVIEW_STATE.APPROVED,
          ),
          entry(128, ADA, "Thanks, merging once CI is green.", 10 * MINUTE),
        ],
        earlier: 0,
      },
    },
  ],
  [
    FIXTURE_PULL_REQUEST.FAILING,
    {
      pullRequest: {
        reviewers: [{ by: GRACE, state: REVIEW_STATE.CHANGES_REQUESTED }],
        conversation: [
          {
            ...entry(
              127,
              GRACE,
              [
                "An invite made just under seven days ago expires mid-accept: the check reads the clock once when the page loads and again when the invite is taken.",
                "",
                "- Read the clock once per request",
                "- Treat the seventh day as still open",
              ].join("\n"),
              15 * MINUTE,
              REVIEW_STATE.CHANGES_REQUESTED,
            ),
            threads: [EXPIRY_THREAD],
            subject: "PRR_expiry",
            reactions: [{ content: REACTION.THUMBS_UP, count: 1 }],
          },
        ],
        earlier: 0,
      },
    },
  ],
  [
    FIXTURE_PULL_REQUEST.QUEUED,
    {
      pullRequest: {
        reviewers: [
          { by: GRACE, state: REVIEW_STATE.APPROVED },
          { by: LINUS, state: REVIEW_STATE.APPROVED },
        ],
        conversation: [
          entry(126, LINUS, "Looks good.", 90 * MINUTE, REVIEW_STATE.APPROVED),
          entry(126, GRACE, "Approved.", 80 * MINUTE, REVIEW_STATE.APPROVED),
          entry(126, ADA, "Queued.", 70 * MINUTE),
        ],
        earlier: 2,
        pendingReview: {
          comments: 2,
          drafts: [
            pendingDraft(
              "PRRC_pending_sender",
              "src/invites/sender.ts",
              12,
              "Should the sender fall back to the workspace's name?",
              8 * MINUTE,
            ),
            pendingDraft(
              "PRRC_pending_settings",
              "src/settings/invites.tsx",
              40,
              "Worth a test for an empty sender.",
              6 * MINUTE,
            ),
          ],
        },
      },
    },
  ],
]);

/** A pull request under the title it was last given, where it was given one, as `movedState` leaves where it stands. */
function moved(
  pullRequest: AgentOverviewPullRequest,
  changes: PullRequestMoved | undefined,
): AgentOverviewPullRequest {
  const stands = movedState(pullRequest, changes?.move);

  return changes?.title === undefined ? stands : { ...stands, title: changes.title };
}

/** A pull request as a move left it: merged, out of the queue and ready to queue again, into the queue last, closed and out of the queue, open again and still out of it, since GitHub never queues a reopened one again, or a draft and open again. */
function movedState(
  pullRequest: AgentOverviewPullRequest,
  move: PullRequestMove | undefined,
): AgentOverviewPullRequest {
  const { merging } = pullRequest;

  if (move === undefined || merging === undefined) return pullRequest;

  switch (move) {
    case PULL_REQUEST_MOVE.MERGED:
      return { ...pullRequest, state: PULL_REQUEST_STATE.MERGED, mergedAt: LANDED };
    case PULL_REQUEST_MOVE.DEQUEUED:
      return { ...pullRequest, merging: { ...merging, queued: null } };
    case PULL_REQUEST_MOVE.QUEUED:
      return { ...pullRequest, merging: { ...merging, queued: { position: 3 } } };
    case PULL_REQUEST_MOVE.CLOSED:
      return {
        ...pullRequest,
        state: PULL_REQUEST_STATE.CLOSED,
        merging: { ...merging, queued: null },
      };
    case PULL_REQUEST_MOVE.REOPENED:
    case PULL_REQUEST_MOVE.READY:
      return {
        ...pullRequest,
        state: PULL_REQUEST_STATE.OPEN,
        merging: { ...merging, queued: null },
      };
    case PULL_REQUEST_MOVE.DRAFTED:
      return { ...pullRequest, state: PULL_REQUEST_STATE.DRAFT };
  }
}

/** No thread resolved or opened again yet. */
const NO_RESOLVES: ThreadResolves = new Map();

/** Each conversation with its threads standing as `resolves` left them, those it names none of as staged. */
function resolvedConversations(
  resolves: ThreadResolves,
): ReadonlyMap<number, RepositoryOverviewConversationAnswerView> {
  if (resolves.size === 0) return CONVERSATIONS;

  return new Map(
    [...CONVERSATIONS].map(([number, answer]) => [
      number,
      "failure" in answer || answer.pullRequest === null
        ? answer
        : {
            pullRequest: {
              ...answer.pullRequest,
              conversation: answer.pullRequest.conversation.map((entry) =>
                entry.threads === undefined
                  ? entry
                  : {
                      ...entry,
                      threads: entry.threads.map((thread) => ({
                        ...thread,
                        resolved:
                          (thread.id === undefined ? undefined : resolves.get(thread.id)) ??
                          thread.resolved,
                      })),
                    },
              ),
            },
          },
    ]),
  );
}

/** One slice's reads as last laid, by the read the host held, with the moves and the threads' resolves laid over it. */
type LaidReads = WeakMap<
  object,
  { readonly moves: PullRequestMoves; readonly resolves: ThreadResolves; readonly staged: object }
>;

/**
 * Each slice's reads as last laid, so laying the same again hands the store
 * the very object it holds. Note that each slice keeps its own, because a
 * launch holds every part on one shared empty slice (`NO_KEYS_HELD`), which
 * one cache would answer with the first part laid over it for all three.
 */
const LAID = {
  [LIVE_READ.REPOSITORY_PULL_REQUEST]: new WeakMap(),
  [LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS]: new WeakMap(),
  [LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION]: new WeakMap(),
  [LIVE_READ.REPOSITORY_PULL_REQUEST_CHAPTERS]: new WeakMap(),
  [LIVE_READ.REPOSITORY_REVIEW_OPTIONS]: new WeakMap(),
  [LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED]: new WeakMap(),
} as const satisfies Record<string, LaidReads>;

/** Every part held of one read, its staged pull requests laid over the repository's in the fixture's workspace. */
function laid<Part>(
  cache: LaidReads,
  held: AppRepositoryPullRequestHeld<Part>,
  moves: PullRequestMoves,
  resolves: ThreadResolves,
  parts: () => ReadonlyMap<number, Part>,
): AppRepositoryPullRequestHeld<Part> {
  const kept = cache.get(held);

  if (kept?.moves === moves && kept.resolves === resolves) {
    // SAFETY: a read's entry is only ever written below, from that same read.
    return kept.staged as AppRepositoryPullRequestHeld<Part>;
  }

  const rows = Object.fromEntries(
    [...parts()].map(([number, each]) => [String(number), { rows: each }]),
  );

  const workspace = held[FIXTURE_IDS.WORKSPACE];

  const staged = {
    ...held,
    [FIXTURE_IDS.WORKSPACE]: {
      ...workspace,
      [REPOSITORY]: { ...workspace?.[REPOSITORY], ...rows },
    },
  };

  cache.set(held, { moves, resolves, staged });

  return staged;
}

/**
 * The document with the invitations agent's pull requests' parts, by their repository, laid over
 * the host's, each as `moves` left it, so a fixture run's screen reads them
 * as the host would hold them read.
 */
export function pullRequestPartsAppState(
  state: AppStateSnapshot,
  moves: PullRequestMoves,
  resolves: ThreadResolves = NO_RESOLVES,
): AppStateSnapshot {
  const pullRequests = () =>
    new Map<number, RepositoryOverviewPullRequestAnswerView>(
      [READY, FAILING, QUEUED].map((each) => [
        each.number,
        { pullRequest: moved(each, moves.get(each.number)) },
      ]),
    );

  const checks = () =>
    new Map<number, RepositoryOverviewChecksAnswerView>(
      [...CHECKS].map(([number, each]) => [number, { pullRequest: { checks: each } }]),
    );

  return {
    ...state,
    [LIVE_READ.REPOSITORY_PULL_REQUEST]: laid(
      LAID[LIVE_READ.REPOSITORY_PULL_REQUEST],
      state[LIVE_READ.REPOSITORY_PULL_REQUEST],
      moves,
      resolves,
      pullRequests,
    ),
    [LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS]: laid(
      LAID[LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS],
      state[LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS],
      moves,
      resolves,
      checks,
    ),
    [LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION]: laid(
      LAID[LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION],
      state[LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION],
      moves,
      resolves,
      () => resolvedConversations(resolves),
    ),
    [LIVE_READ.REPOSITORY_PULL_REQUEST_CHAPTERS]: laid(
      LAID[LIVE_READ.REPOSITORY_PULL_REQUEST_CHAPTERS],
      state[LIVE_READ.REPOSITORY_PULL_REQUEST_CHAPTERS],
      moves,
      resolves,
      () => CHAPTERS,
    ),
    [LIVE_READ.REPOSITORY_REVIEW_OPTIONS]: laid(
      LAID[LIVE_READ.REPOSITORY_REVIEW_OPTIONS],
      state[LIVE_READ.REPOSITORY_REVIEW_OPTIONS],
      moves,
      resolves,
      () => new Map([READY, FAILING, QUEUED].map((each) => [each.number, REVIEW_OPTIONS])),
    ),
    [LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED]: laid(
      LAID[LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED],
      state[LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED],
      moves,
      resolves,
      viewedMarks,
    ),
  };
}

/** How many lines the ready pull request's generated file adds, so a flow times a diff that long. */
const GENERATED_LINES = 5_000;

/** A file the ready pull request changes, a one-line change unless `fields` say otherwise. */
function changedFile(path: string, fields: Partial<AgentChangedFile>): AgentChangedFile {
  return {
    path,
    previousPath: null,
    status: CHANGED_FILE_STATUS.MODIFIED,
    additions: 1,
    deletions: 1,
    patch: "@@ -1 +1 @@\n-old\n+new",
    omitted: null,
    ...fields,
  };
}

/** A patch adding `lines`, from its first line. */
function addedPatch(lines: readonly string[]): string {
  return [`@@ -0,0 +1,${lines.length} @@`, ...lines.map((line) => `+${line}`)].join("\n");
}

/** The generated table of invite messages the ready pull request adds, one line per key. */
const GENERATED = [
  "// Generated by scripts/invite-messages.ts. Do not edit.",
  "export const INVITE_MESSAGES = {",
  ...Array.from(
    { length: GENERATED_LINES - 3 },
    (_, at) => `  invite${at}: "Invitation ${at} is waiting for you",`,
  ),
  "} as const;",
];

/**
 * The invitation flow's tests the ready pull request touches, one line each,
 * so its Files list runs well past a phone's window, as a real pull
 * request's 40 files do, and a flow scrolls a row mid-list under the bar's
 * search field. Note that they stand under `test/`, which the tree lists
 * after `src/`, so the rows a flow finds at rest keep their places.
 */
const TEST_FILES: readonly AgentChangedFile[] = [
  "accept",
  "audit-log",
  "bounce",
  "cancel",
  "copy",
  "decline",
  "digest",
  "domain-allowlist",
  "duplicate",
  "email-preview",
  "guest",
  "join-link",
  "limits",
  "locale",
  "magic-link",
  "notify-admins",
  "owner-transfer",
  "pending-list",
  "permissions",
  "rate-limit",
  "reminder",
  "revoke",
  "role-picker",
  "seat-count",
  "sso",
  "team-picker",
  "templates",
  "throttle",
  "token",
  "webhook",
].map((name) => changedFile(`test/invites/${name}.test.ts`, {}));

/** The files the ready pull request changes, as GitHub lists them: a change in place, files added, one deleted, one moved, a picture GitHub sends no patch for, a lockfile, a long generated table, and the tests it touches. */
const READY_FILES: readonly AgentChangedFile[] = [
  changedFile("src/invites/resend.ts", {
    additions: 9,
    deletions: 2,
    patch: [
      "@@ -12,5 +12,12 @@ const WEEK_DAYS = 7;",
      " ",
      " export async function resend(invite: Invite): Promise<void> {",
      '-  if (invite.expired) throw new Error("expired");',
      "-  await mailer.send(invite.to, invite.body);",
      "+  if (invite.expired) {",
      "+    // An expired invitation is sent again with a fresh expiry.",
      "+    const renewed = { ...invite, expiresAt: Date.now() + WEEK };",
      "+",
      "+    await store.save(renewed);",
      "+    return mailer.send(renewed.to, renewed.body);",
      "+  }",
      "+",
      "+  await mailer.send(invite.to, invite.body);",
      " }",
    ].join("\n"),
  }),
  changedFile("src/invites/expiry.ts", {
    status: CHANGED_FILE_STATUS.ADDED,
    additions: 4,
    deletions: 0,
    patch: addedPatch([
      "export const WEEK = 7 * 24 * 60 * 60 * 1000;",
      "",
      "/** Whether an invitation has passed its expiry. */",
      "export const expired = (at: number) => at < Date.now();",
    ]),
  }),
  changedFile("src/invites/legacy-mailer.ts", {
    status: CHANGED_FILE_STATUS.DELETED,
    additions: 0,
    deletions: 2,
    patch: "@@ -1,2 +0,0 @@\n-export const legacy = true;\n-export default legacy;",
  }),
  changedFile("docs/invitations.md", {
    status: CHANGED_FILE_STATUS.RENAMED,
    previousPath: "docs/invites.md",
    additions: 1,
    deletions: 1,
    patch: "@@ -1 +1 @@\n-# Invites\n+# Invitations",
  }),
  changedFile("assets/invite-banner.png", {
    status: CHANGED_FILE_STATUS.ADDED,
    additions: 0,
    deletions: 0,
    patch: null,
    omitted: PATCH_OMITTED.BINARY,
  }),
  changedFile("test/invites/resend.test.ts", {
    status: CHANGED_FILE_STATUS.ADDED,
    additions: 3,
    deletions: 0,
    patch: addedPatch([
      'it("sends an expired invitation again", async () => {',
      "  await resend(expiredInvite);",
      "});",
    ]),
  }),
  changedFile("pnpm-lock.yaml", { additions: 2, deletions: 2 }),
  changedFile("src/generated/invite-messages.ts", {
    status: CHANGED_FILE_STATUS.ADDED,
    additions: GENERATED.length,
    deletions: 0,
    patch: addedPatch(GENERATED),
  }),
  ...TEST_FILES,
];

/**
 * The files a pull request of the fixture changes, as the service answers
 * a read of them: the ready one's, and none for the others, which read as
 * changing nothing.
 */
export function fixtureChanges(number: number): RepositoryChangesAnswerView {
  if (number !== FIXTURE_PULL_REQUEST.READY) return { pullRequest: null };

  return {
    pullRequest: {
      url: `${REPOSITORY_URL}/pull/${number}`,
      // Note that the files are read at the pull request's own head, so a comment on one of their lines names a commit it has, and its threads stand on them.
      headSha: READY_HEAD_SHA,
      files: READY_FILES,
      truncated: false,
    },
  };
}

/** The commit each pull request's base stood on as its chapters were told. */
const CHAPTERS_BASE = "0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c";

/** The ready pull request's chapters, as a model would tell them over its files: the story first, "Other changes" last. */
const READY_CHAPTERS: readonly Chapter[] = [
  {
    kind: CHAPTER_KIND.STORY,
    title: "Resend an expired invitation",
    summary:
      "An expired invitation is no longer refused: `resend` renews it for a **week**, saves it, and sends it again. The week is a constant of its own in `expiry.ts`.",
    hunkRefs: [
      { path: "src/invites/resend.ts", oldStart: 12 },
      { path: "src/invites/expiry.ts", oldStart: HEADER_ONLY_OLD_START },
    ],
    keyChanges: [
      {
        content:
          "The renewed invitation is saved before it is sent, so a failed send leaves it renewed.",
        lineRefs: [
          {
            path: "src/invites/resend.ts",
            side: LINE_REF_SIDE.ADDITIONS,
            startLine: 15,
            endLine: 19,
          },
        ],
      },
    ],
    risk: CHAPTER_RISK.MEDIUM,
    riskReasons: ["Every expired invitation that was refused is now sent again."],
  },
  {
    kind: CHAPTER_KIND.STORY,
    title: "Test and document it",
    summary: "A test sends an expired invitation again, and the docs page takes its new name.",
    hunkRefs: [
      { path: "test/invites/resend.test.ts", oldStart: HEADER_ONLY_OLD_START },
      { path: "docs/invitations.md", oldStart: 1 },
    ],
    keyChanges: [],
    risk: CHAPTER_RISK.LOW,
    riskReasons: [],
  },
  {
    kind: CHAPTER_KIND.OTHER,
    title: "Other changes",
    summary: "Changes no chapter told.",
    hunkRefs: [
      { path: "src/invites/legacy-mailer.ts", oldStart: 1 },
      { path: "assets/invite-banner.png", oldStart: HEADER_ONLY_OLD_START },
      { path: "pnpm-lock.yaml", oldStart: 1 },
      { path: "src/generated/invite-messages.ts", oldStart: HEADER_ONLY_OLD_START },
    ],
    keyChanges: [],
    risk: null,
    riskReasons: [],
  },
];

/** The ready pull request's chapters, told for `headSha`. */
function toldFor(headSha: string): PullRequestChaptersState {
  return {
    status: PULL_REQUEST_CHAPTERS_STATE.READY,
    headSha,
    baseSha: CHAPTERS_BASE,
    model: CHAPTERS_MODEL.HAIKU,
    chapters: READY_CHAPTERS,
  };
}

/** The ready pull request's chapters told for its head now. */
const READY_TOLD = toldFor(READY.merging?.headSha ?? "");

/** A pull request's chapters answer, by its number, generatable on the fixture's run. */
function chaptersOf(number: number, chapters: PullRequestChaptersState): PullRequestChaptersAnswer {
  return { pullRequest: { number, generatable: true, chapters } };
}

/**
 * Each pull request's chapters as the host holds them: the ready one's told
 * for its head, none yet for the one whose checks failed, which offers
 * Generate, and the queued one's being made.
 */
const CHAPTERS: ReadonlyMap<number, PullRequestChaptersAnswer> = new Map([
  [READY.number, chaptersOf(READY.number, READY_TOLD)],
  [FAILING.number, chaptersOf(FAILING.number, { status: PULL_REQUEST_CHAPTERS_STATE.NONE })],
  [
    QUEUED.number,
    chaptersOf(QUEUED.number, {
      status: PULL_REQUEST_CHAPTERS_STATE.GENERATING,
      headSha: QUEUED.merging?.headSha ?? "",
      baseSha: CHAPTERS_BASE,
      startedAt: LANDED - 2 * MINUTE,
    }),
  ],
]);

/**
 * What a Generate of a pull request's chapters answers on the fixture's run:
 * the ready pull request's chapters, told again for the head of the one
 * asked, as the service answers once a model told them, so they never read
 * as stale; nothing for a number the fixture holds none of.
 */
export function fixtureGeneratedChapters(number: number): PullRequestChaptersAnswerView {
  const asked = [READY, FAILING, QUEUED].find((each) => each.number === number);

  if (asked?.merging === undefined) return { pullRequest: null };

  return chaptersOf(number, toldFor(asked.merging.headSha));
}

/** The files of the ready pull request the member marked viewed, so Files changed draws them ticked, and the chapter they make up, "Test and document it", counts viewed on the page's Chapters row. */
const VIEWED_PATHS: ReadonlySet<string> = new Set([
  "docs/invitations.md",
  "test/invites/resend.test.ts",
]);

/** The member's viewed marks on the fixture's pull requests, as GitHub answers a read of them: two of the ready one's files viewed. */
function viewedMarks(): ReadonlyMap<number, RepositoryPullRequestViewedAnswerView> {
  return new Map([
    [
      FIXTURE_PULL_REQUEST.READY,
      {
        outcome: PULL_REQUEST_WRITE_OUTCOME.DONE,
        files: READY_FILES.map((file) => ({
          path: file.path,
          state: VIEWED_PATHS.has(file.path)
            ? FILE_VIEWED_STATE.VIEWED
            : FILE_VIEWED_STATE.UNVIEWED,
        })),
      },
    ],
  ]);
}
