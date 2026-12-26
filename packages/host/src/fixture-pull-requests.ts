import { LIVED_IN_PEOPLE } from "@repo/demo/people";
import {
  type AgentChangedFile,
  type AgentOverviewPullRequest,
  type AgentPullRequest,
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
import type { ListedTasksView } from "@repo/features/tasks-view";
import type { AppRepositoryPullRequestHeld, AppStateSnapshot } from "./app-state.js";
import { FIXTURE_IDS } from "./fixture-stage.js";

const REPOSITORY = "ReviewStage/vespin";

const REPOSITORY_URL = `https://github.com/${REPOSITORY}`;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const LANDED = Date.now();

const DEAN: GitHubPerson = { login: LIVED_IN_PEOPLE.DEAN.githubLogin, bot: false };
const CHARLES: GitHubPerson = { login: LIVED_IN_PEOPLE.CHARLES.githubLogin, bot: false };
const LINUS: GitHubPerson = { login: "linus", bot: false };
const REVIEW_BOT: GitHubPerson = { login: "relay-review[bot]", bot: true };

const MEMBER: GitHubPerson = { login: "dana", bot: false };

export const FIXTURE_PULL_REQUEST = {
  READY: 128,
  FAILING: 127,
  QUEUED: 126,
} as const;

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

export interface PullRequestMoved {
  readonly move?: PullRequestMove | undefined;
  readonly title?: string | undefined;
}

export type PullRequestMoves = ReadonlyMap<number, PullRequestMoved>;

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

export function pullRequestMovedBy(
  moved: PullRequestMoved | undefined,
  request: PullRequestActionRequest,
): PullRequestMoved | undefined {
  if (request.action === PULL_REQUEST_ACTION.EDIT_TITLE) return { ...moved, title: request.title };
  const move = pullRequestMoveOf(request);

  return move === undefined ? undefined : { ...moved, move };
}

export type ThreadResolves = ReadonlyMap<string, boolean>;

export interface PostedComment {
  readonly body: string;
  readonly at: number;
}

export type PostedComments = ReadonlyMap<number, readonly PostedComment[]>;

export function postedCommentOf(
  request: PullRequestActionRequest,
  at: number,
): PostedComment | undefined {
  return request.action === PULL_REQUEST_ACTION.COMMENT ? { body: request.body, at } : undefined;
}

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

const NO_DESCRIPTION = { body: "", html: "" } as const;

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
    author: DEAN,
    labels: [],
    ...standing,
  };
}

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

const READY_HEAD_SHA = "4f1c2d9e8b7a6f5e4d3c2b1a0f9e8d7c6b5a4f3e";

const READY = pullRequestOf(
  FIXTURE_PULL_REQUEST.READY,
  "Invite a teammate by email",
  "agent/invites",
  {
    merge: MERGE_STATE.CLEAN,
    requested: [],
    stack: INVITE_STACK,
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

const REVIEW_OPTIONS: RepositoryReviewOptionsAnswerView = {
  labels: [
    { name: "bug", color: "d73a4a" },
    { name: "enhancement", color: "a2eeef" },
    { name: "invites", color: "1d76db" },
    { name: "needs design", color: "1d1d1f" },
  ],
  users: [DEAN, CHARLES, LINUS],
  teams: [{ slug: "web", name: "web-team" }],
};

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

function entry(number: number, by: GitHubPerson, body: string, ago: number, state?: ReviewState) {
  const url = `${REPOSITORY_URL}/pull/${number}#${state === undefined ? "issuecomment" : "pullrequestreview"}-${ago}`;
  const at = LANDED - ago;

  return state === undefined
    ? { kind: CONVERSATION_ENTRY.COMMENT, by, html: `<p>${body}</p>`, body, at, url }
    : { kind: CONVERSATION_ENTRY.REVIEW, by, state, html: `<p>${body}</p>`, body, at, url };
}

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
      by: CHARLES,
      html: "<p>This reads <code>Date.now()</code> twice.</p>",
      body: "This reads `Date.now()` twice.",
      at: LANDED - 15 * MINUTE,
      url: `${REPOSITORY_URL}/pull/127#discussion_r18`,
      subject: "PRRC_expiry_18",
    },
    {
      by: DEAN,
      html: "<p>Good catch, it takes the request's time now.</p>",
      body: "Good catch, it takes the request's time now.",
      at: LANDED - 5 * MINUTE,
      url: `${REPOSITORY_URL}/pull/127#discussion_r19`,
      subject: "PRRC_expiry_19",
    },
  ],
  more: 0,
} as const;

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

const RESEND_THREAD = {
  path: "src/invites/resend.ts",
  line: 16,
  startLine: null,
  originalLine: 16,
  originalStartLine: null,
  side: DIFF_SIDE.RIGHT,
  startSide: null,
  diffHunk: [
    "@@ -12,5 +12,12 @@ const WEEK_DAYS = 7;",
    " ",
    " export async function resend(invite: Invite): Promise<void> {",
    '-  if (invite.expired) throw new Error("expired");',
    "-  await mailer.send(invite.to, invite.body);",
    "+  if (invite.expired) {",
    "+    // An expired invitation is sent again with a fresh expiry.",
    "+    const renewed = { ...invite, expiresAt: Date.now() + WEEK };",
  ].join("\n"),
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
      by: DEAN,
      html: "<p>Yes, kept as is.</p>",
      body: "Yes, kept as is.",
      at: LANDED - 25 * MINUTE,
      url: `${REPOSITORY_URL}/pull/128#discussion_r1702`,
    },
  ],
  more: 0,
  id: "PRRT_resend",
} satisfies ReviewThread;

const CONVERSATIONS: ReadonlyMap<number, RepositoryOverviewConversationAnswerView> = new Map([
  [
    FIXTURE_PULL_REQUEST.READY,
    {
      pullRequest: {
        reviewers: [
          { by: CHARLES, state: REVIEW_STATE.APPROVED },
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
            CHARLES,
            "Reusing memberships keeps removal simple. Ship it.",
            20 * MINUTE,
            REVIEW_STATE.APPROVED,
          ),
          entry(128, DEAN, "Thanks, merging once CI is green.", 10 * MINUTE),
        ],
        earlier: 0,
      },
    },
  ],
  [
    FIXTURE_PULL_REQUEST.FAILING,
    {
      pullRequest: {
        reviewers: [{ by: CHARLES, state: REVIEW_STATE.CHANGES_REQUESTED }],
        conversation: [
          {
            ...entry(
              127,
              CHARLES,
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
          { by: CHARLES, state: REVIEW_STATE.APPROVED },
          { by: LINUS, state: REVIEW_STATE.APPROVED },
        ],
        conversation: [
          entry(126, LINUS, "Looks good.", 90 * MINUTE, REVIEW_STATE.APPROVED),
          entry(126, CHARLES, "Approved.", 80 * MINUTE, REVIEW_STATE.APPROVED),
          entry(126, DEAN, "Queued.", 70 * MINUTE),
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

function moved(
  pullRequest: AgentOverviewPullRequest,
  changes: PullRequestMoved | undefined,
): AgentOverviewPullRequest {
  const stands = movedState(pullRequest, changes?.move);

  return changes?.title === undefined ? stands : { ...stands, title: changes.title };
}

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

const NO_RESOLVES: ThreadResolves = new Map();

const NO_COMMENTS: PostedComments = new Map();

function postedEntries(number: number, comments: PostedComments) {
  return (comments.get(number) ?? []).map((comment, index) => ({
    kind: CONVERSATION_ENTRY.COMMENT,
    by: MEMBER,
    html: `<p>${comment.body}</p>`,
    body: comment.body,
    at: comment.at,
    url: `${REPOSITORY_URL}/pull/${number}#issuecomment-posted-${index}`,
  }));
}

function resolvedConversations(
  resolves: ThreadResolves,
  comments: PostedComments,
): ReadonlyMap<number, RepositoryOverviewConversationAnswerView> {
  if (resolves.size === 0 && comments.size === 0) return CONVERSATIONS;

  return new Map(
    [...CONVERSATIONS].map(([number, answer]) => [
      number,
      "failure" in answer || answer.pullRequest === null
        ? answer
        : {
            pullRequest: {
              ...answer.pullRequest,
              conversation: [
                ...answer.pullRequest.conversation.map((entry) =>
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
                ...postedEntries(number, comments),
              ],
            },
          },
    ]),
  );
}

type LaidReads = WeakMap<
  object,
  {
    readonly moves: PullRequestMoves;
    readonly resolves: ThreadResolves;
    readonly comments: PostedComments;
    readonly standing: ReadyStanding | undefined;
    readonly staged: object;
  }
>;

const LAID = {
  [LIVE_READ.REPOSITORY_PULL_REQUEST]: new WeakMap(),
  [LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS]: new WeakMap(),
  [LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION]: new WeakMap(),
  [LIVE_READ.REPOSITORY_PULL_REQUEST_CHAPTERS]: new WeakMap(),
  [LIVE_READ.REPOSITORY_REVIEW_OPTIONS]: new WeakMap(),
  [LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED]: new WeakMap(),
  [LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES]: new WeakMap(),
} as const satisfies Record<string, LaidReads>;

function laid<Part>(
  cache: LaidReads,
  held: AppRepositoryPullRequestHeld<Part>,
  moves: PullRequestMoves,
  resolves: ThreadResolves,
  comments: PostedComments,
  standing: ReadyStanding | undefined,
  parts: () => ReadonlyMap<number, Part>,
): AppRepositoryPullRequestHeld<Part> {
  const kept = cache.get(held);

  if (
    kept?.moves === moves &&
    kept.resolves === resolves &&
    kept.comments === comments &&
    kept.standing === standing
  ) {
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

  cache.set(held, { moves, resolves, comments, standing, staged });

  return staged;
}

export function pullRequestPartsAppState(
  state: AppStateSnapshot,
  moves: PullRequestMoves,
  resolves: ThreadResolves = NO_RESOLVES,
  comments: PostedComments = NO_COMMENTS,
  standing: ReadyStanding | undefined = undefined,
): AppStateSnapshot {
  const pullRequests = () =>
    new Map<number, RepositoryOverviewPullRequestAnswerView>(
      [readyStood(standing), FAILING, QUEUED].map((each) => [
        each.number,
        { pullRequest: moved(each, moves.get(each.number)) },
      ]),
    );

  const checks = () =>
    new Map<number, RepositoryOverviewChecksAnswerView>(
      [...CHECKS].map(([number, each]) => [
        number,
        {
          pullRequest: {
            checks: number === FIXTURE_PULL_REQUEST.READY ? readyChecks(standing, each) : each,
          },
        },
      ]),
    );

  return {
    ...state,
    [LIVE_READ.REPOSITORY_PULL_REQUEST]: laid(
      LAID[LIVE_READ.REPOSITORY_PULL_REQUEST],
      state[LIVE_READ.REPOSITORY_PULL_REQUEST],
      moves,
      resolves,
      comments,
      standing,
      pullRequests,
    ),
    [LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS]: laid(
      LAID[LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS],
      state[LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS],
      moves,
      resolves,
      comments,
      standing,
      checks,
    ),
    [LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION]: laid(
      LAID[LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION],
      state[LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION],
      moves,
      resolves,
      comments,
      standing,
      () => resolvedConversations(resolves, comments),
    ),
    [LIVE_READ.REPOSITORY_PULL_REQUEST_CHAPTERS]: laid(
      LAID[LIVE_READ.REPOSITORY_PULL_REQUEST_CHAPTERS],
      state[LIVE_READ.REPOSITORY_PULL_REQUEST_CHAPTERS],
      moves,
      resolves,
      comments,
      standing,
      () => CHAPTERS,
    ),
    [LIVE_READ.REPOSITORY_REVIEW_OPTIONS]: laid(
      LAID[LIVE_READ.REPOSITORY_REVIEW_OPTIONS],
      state[LIVE_READ.REPOSITORY_REVIEW_OPTIONS],
      moves,
      resolves,
      comments,
      standing,
      () => new Map([READY, FAILING, QUEUED].map((each) => [each.number, REVIEW_OPTIONS])),
    ),
    [LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED]: laid(
      LAID[LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED],
      state[LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED],
      moves,
      resolves,
      comments,
      standing,
      viewedMarks,
    ),
    [LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES]: laid(
      LAID[LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES],
      state[LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES],
      moves,
      resolves,
      comments,
      standing,
      () =>
        new Map(
          [READY, FAILING, QUEUED].map((each) => [
            each.number,
            each.number === FIXTURE_PULL_REQUEST.READY
              ? fixtureChanges(each.number, standing)
              : fixtureChanges(each.number),
          ]),
        ),
    ),
  };
}

const LISTED_STATE: Partial<Record<PullRequestMove, AgentPullRequest["state"]>> = {
  [PULL_REQUEST_MOVE.MERGED]: PULL_REQUEST_STATE.MERGED,
  [PULL_REQUEST_MOVE.CLOSED]: PULL_REQUEST_STATE.CLOSED,
  [PULL_REQUEST_MOVE.REOPENED]: PULL_REQUEST_STATE.OPEN,
  [PULL_REQUEST_MOVE.READY]: PULL_REQUEST_STATE.OPEN,
  [PULL_REQUEST_MOVE.DRAFTED]: PULL_REQUEST_STATE.DRAFT,
};

function listedMoved<Listed extends Pick<AgentPullRequest, "number" | "title" | "state">>(
  listed: Listed,
  moves: PullRequestMoves,
): Listed {
  const changes = moves.get(listed.number);

  if (changes === undefined) return listed;
  const state = changes.move === undefined ? undefined : LISTED_STATE[changes.move];

  return {
    ...listed,
    ...(state === undefined ? undefined : { state }),
    ...(changes.title === undefined ? undefined : { title: changes.title }),
  };
}

export function pullRequestMovesTasksView(
  list: ListedTasksView,
  moves: PullRequestMoves,
): ListedTasksView {
  if (moves.size === 0) return list;
  const { taskPullRequests, agentPullRequests } = list;

  return {
    ...list,
    ...(taskPullRequests === undefined
      ? undefined
      : {
          taskPullRequests: taskPullRequests.map((each) => ({
            ...each,
            pullRequests: each.pullRequests.map((listed) => listedMoved(listed, moves)),
          })),
        }),
    ...(agentPullRequests === undefined
      ? undefined
      : {
          agentPullRequests: agentPullRequests.map((each) => ({
            ...each,
            pullRequest: listedMoved(each.pullRequest, moves),
            pullRequests: each.pullRequests.map((listed) => listedMoved(listed, moves)),
          })),
        }),
  };
}

const WITHDRAW_RULE = {
  SENDER: "sender",
  ADMIN: "admin",
  BOTH: "both",
} as const;

type WithdrawRule = (typeof WITHDRAW_RULE)[keyof typeof WITHDRAW_RULE];

export interface ReadyStanding {
  readonly ready: boolean;
  readonly rule: WithdrawRule | undefined;
  readonly at: number;
}

const WITHDRAW_ALLOWED = {
  [WITHDRAW_RULE.SENDER]: ["  return invite.invitedBy === member.id;"],
  [WITHDRAW_RULE.ADMIN]: ["  return isAdmin(member);"],
  [WITHDRAW_RULE.BOTH]: ["  return invite.invitedBy === member.id || isAdmin(member);"],
} as const satisfies Record<WithdrawRule, readonly string[]>;

const WITHDRAW_EXPECTED = {
  [WITHDRAW_RULE.SENDER]: { sender: true, admin: false, other: false },
  [WITHDRAW_RULE.ADMIN]: { sender: false, admin: true, other: false },
  [WITHDRAW_RULE.BOTH]: { sender: true, admin: true, other: false },
} as const satisfies Record<
  WithdrawRule,
  { readonly sender: boolean; readonly admin: boolean; readonly other: boolean }
>;

function withdrawFiles(rule: WithdrawRule): readonly AgentChangedFile[] {
  const source = [
    'import { isAdmin, type Member } from "#members/member.js";',
    'import type { Invite } from "#invites/invite.js";',
    "",
    "export function canWithdraw(member: Member, invite: Invite): boolean {",
    '  if (invite.state !== "pending") return false;',
    "",
    ...WITHDRAW_ALLOWED[rule],
    "}",
  ];

  const expected = WITHDRAW_EXPECTED[rule];

  const test = [
    'import { expect, test } from "vitest";',
    'import { admin, invite, member } from "#testing/members.js";',
    'import { canWithdraw } from "#invites/withdraw.js";',
    "",
    'test("the member who sent it", () => {',
    `  expect(canWithdraw(member("ada"), invite({ invitedBy: "ada" }))).toBe(${String(expected.sender)});`,
    "});",
    "",
    'test("an admin", () => {',
    `  expect(canWithdraw(admin("grace"), invite({ invitedBy: "ada" }))).toBe(${String(expected.admin)});`,
    "});",
    "",
    'test("anyone else", () => {',
    `  expect(canWithdraw(member("linus"), invite({ invitedBy: "ada" }))).toBe(${String(expected.other)});`,
    "});",
  ];

  return [
    changedFile("src/invites/withdraw.ts", {
      status: CHANGED_FILE_STATUS.ADDED,
      additions: source.length,
      deletions: 0,
      patch: addedPatch(source),
    }),
    changedFile("src/invites/withdraw.test.ts", {
      status: CHANGED_FILE_STATUS.ADDED,
      additions: test.length,
      deletions: 0,
      patch: addedPatch(test),
    }),
  ];
}

function readyStood(standing: ReadyStanding | undefined): AgentOverviewPullRequest {
  const { merging } = READY;

  if (standing === undefined || standing.ready || merging === undefined) return READY;

  return {
    ...READY,
    merge: MERGE_STATE.BLOCKED,
    merging: { ...merging, checks: CHECK_SUMMARY.PENDING },
  };
}

function readyChecks(
  standing: ReadyStanding | undefined,
  held: readonly PullRequestCheck[],
): readonly PullRequestCheck[] {
  if (standing === undefined) return held;

  return held.map((each) => {
    if (each.state === CHECK_STATE.SKIPPED) return each;

    if (standing.ready) {
      return { ...each, startedAt: standing.at, completedAt: standing.at };
    }

    return each.name === "test" ? { ...each, state: CHECK_STATE.PENDING, completedAt: null } : each;
  });
}

const GENERATED_LINES = 5_000;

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

function addedPatch(lines: readonly string[]): string {
  return [`@@ -0,0 +1,${lines.length} @@`, ...lines.map((line) => `+${line}`)].join("\n");
}

const GENERATED = [
  "// Generated by scripts/invite-messages.ts. Do not edit.",
  "export const INVITE_MESSAGES = {",
  ...Array.from(
    { length: GENERATED_LINES - 3 },
    (_, at) => `  invite${at}: "Invitation ${at} is waiting for you",`,
  ),
  "} as const;",
];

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

export function fixtureChanges(
  number: number,
  standing?: ReadyStanding,
): RepositoryChangesAnswerView {
  if (number !== FIXTURE_PULL_REQUEST.READY) return { pullRequest: null };

  return {
    pullRequest: {
      url: `${REPOSITORY_URL}/pull/${number}`,
      headSha: READY_HEAD_SHA,
      files:
        standing?.rule === undefined
          ? READY_FILES
          : [...withdrawFiles(standing.rule), ...READY_FILES],
      truncated: false,
    },
  };
}

const CHAPTERS_BASE = "0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c";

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

function toldFor(headSha: string): PullRequestChaptersState {
  return {
    status: PULL_REQUEST_CHAPTERS_STATE.READY,
    headSha,
    baseSha: CHAPTERS_BASE,
    model: CHAPTERS_MODEL.HAIKU,
    chapters: READY_CHAPTERS,
  };
}

const READY_TOLD = toldFor(READY.merging?.headSha ?? "");

function chaptersOf(number: number, chapters: PullRequestChaptersState): PullRequestChaptersAnswer {
  return { pullRequest: { number, generatable: true, chapters } };
}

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

export function fixtureGeneratedChapters(number: number): PullRequestChaptersAnswerView {
  const asked = [READY, FAILING, QUEUED].find((each) => each.number === number);

  if (asked?.merging === undefined) return { pullRequest: null };

  return chaptersOf(number, toldFor(asked.merging.headSha));
}

const VIEWED_PATHS: ReadonlySet<string> = new Set([
  "docs/invitations.md",
  "test/invites/resend.test.ts",
]);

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
