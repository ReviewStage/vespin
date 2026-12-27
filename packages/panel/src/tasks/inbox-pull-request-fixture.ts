import { LIVED_IN_PEOPLE } from "@repo/demo/people";
import { addedPatch } from "@repo/demo/picture-comments";
import { LIVED_IN_REPOSITORY, LIVED_IN_WORKSPACE_ID } from "@repo/demo/workspace";
import {
  AGENT_AUTHOR,
  CHECK_STATE,
  CHECK_SUMMARY,
  type CheckState,
  CONVERSATION_ENTRY,
  DEPLOYMENT_STATE,
  DIFF_SIDE,
  type GitHubPerson,
  MERGE_STATE,
  PULL_REQUEST_STATE,
  REVIEW_DECISION,
  REVIEW_STATE,
} from "@repo/features/agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import type {
  RepositoryOverviewChecksAnswerView,
  RepositoryOverviewConversationAnswerView,
  RepositoryOverviewPullRequestAnswerView,
} from "@repo/features/pull-request-view";
import { MERGE_METHOD } from "@repo/features/pull-request-write-wire";
import {
  type AppRepositoryPullRequestHeld,
  type AppStateSnapshot,
  RUN_PROFILE,
} from "@repo/host/app-state";

const REPOSITORY = LIVED_IN_REPOSITORY.VESPIN;

const STARTED_AT = Date.parse("2026-10-07T16:42:00Z");
const MINUTE = 60_000;

const PULL_REQUEST = {
  number: 128,
  title: "Invite a teammate by email",
  url: `https://github.com/${REPOSITORY}/pull/128`,
  head: "agent/teammate-invitations",
  base: "main",
  headSha: "3f9a1c7e5b2d4f6a8c0e1b3d5f7a9c1e3b5d7f9a",
} as const;

const DEAN: GitHubPerson = { login: LIVED_IN_PEOPLE.DEAN.githubLogin, bot: false };
const CHARLES: GitHubPerson = { login: LIVED_IN_PEOPLE.CHARLES.githubLogin, bot: false };
const REVIEW_BOT: GitHubPerson = { login: "review-bot[bot]", bot: true };

const INVITE_LINES: readonly string[] = [
  'import { db } from "../db.js";',
  'import { sendInviteEmail } from "../email/invite.js";',
  "",
  "const SEVEN_DAYS = 7 * 24 * 60 * 60 * 1000;",
  "",
  "// An invite is a pending membership, so removing a member covers it too.",
  "export async function inviteMember(workspaceId: string, email: string) {",
  '  const membership = await db.memberships.add({ workspaceId, email, state: "pending" });',
  "  await sendInviteEmail(email, membership.token);",
  "  return membership;",
  "}",
  "",
  "export async function acceptInvite(token: string) {",
  "  const invite = await db.memberships.findPending(token);",
  "  if (!invite || Date.now() - invite.createdAt > SEVEN_DAYS) {",
];

function check(name: string, state: CheckState, took: number) {
  const startedAt = STARTED_AT + 7 * MINUTE;

  return {
    name,
    app: "GitHub Actions",
    state,
    url: `https://github.com/${REPOSITORY}/actions/runs/${name}`,
    startedAt: state === CHECK_STATE.SKIPPED ? null : startedAt,
    completedAt: state === CHECK_STATE.SKIPPED ? null : startedAt + took,
  };
}

const EXPIRY_THREAD = {
  path: "src/members/invite.ts",
  line: 15,
  startLine: null,
  originalLine: 15,
  originalStartLine: null,
  side: DIFF_SIDE.RIGHT,
  startSide: null,
  diffHunk: addedPatch(INVITE_LINES),
  resolved: false,
  outdated: false,
  comments: [
    {
      by: REVIEW_BOT,
      html: "<p>An invite created just under seven days ago passes here and expires mid-accept. Consider reading the clock once.</p>",
      body: "An invite created just under seven days ago passes here and expires mid-accept. Consider reading the clock once.",
      at: STARTED_AT + 9 * MINUTE,
      url: `${PULL_REQUEST.url}#discussion_r1`,
    },
    {
      by: DEAN,
      html: "<p>Fine as it is: the update either lands or the link reads as no longer valid.</p>",
      body: "Fine as it is: the update either lands or the link reads as no longer valid.",
      at: STARTED_AT + 14 * MINUTE,
      url: `${PULL_REQUEST.url}#discussion_r2`,
    },
  ],
  more: 0,
};

const OVERVIEW_PULL_REQUEST = {
  pullRequest: {
    number: PULL_REQUEST.number,
    title: PULL_REQUEST.title,
    url: PULL_REQUEST.url,
    state: PULL_REQUEST_STATE.OPEN,
    html: [
      "<h2>Summary</h2>",
      "<p>A member invites a teammate by email; the link joins the workspace. An invite is a ",
      "<code>memberships</code> row with <code>state = pending</code>, so removing a member covers invites too.</p>",
      "<h2>Testing</h2>",
      '<ul class="contains-task-list"><li class="task-list-item">',
      '<input type="checkbox" class="task-list-item-checkbox" disabled="" checked=""> An invite is accepted once</li>',
      '<li class="task-list-item">',
      '<input type="checkbox" class="task-list-item-checkbox" disabled="" checked=""> A link past seven days reads as no longer valid</li></ul>',
    ].join(""),
    base: PULL_REQUEST.base,
    head: PULL_REQUEST.head,
    createdAt: STARTED_AT + 6 * MINUTE,
    mergedAt: null,
    merge: MERGE_STATE.CLEAN,
    author: DEAN,
    writtenAs: AGENT_AUTHOR.DEVELOPER,
    requested: [],
    merging: {
      methods: [MERGE_METHOD.SQUASH],
      autoMergeAllowed: true,
      queue: true,
      queued: { position: 2 },
      autoMerge: null,
      headSha: PULL_REQUEST.headSha,
      review: REVIEW_DECISION.APPROVED,
      checks: CHECK_SUMMARY.PASSING,
    },
    labels: [{ name: "enhancement", color: "a2eeef" }],
  },
};

const OVERVIEW_CHECKS = {
  pullRequest: {
    checks: [
      check("build", CHECK_STATE.PASSED, 2 * MINUTE),
      check("lint", CHECK_STATE.PASSED, MINUTE),
      check("typecheck", CHECK_STATE.PASSED, 3 * MINUTE),
      check("test", CHECK_STATE.PASSED, 5 * MINUTE),
      check("bench", CHECK_STATE.SKIPPED, 0),
    ],
    deployments: [
      {
        environment: "Preview",
        state: DEPLOYMENT_STATE.READY,
        url: "https://relay-preview.example.com",
      },
    ],
  },
};

const OVERVIEW_CONVERSATION = {
  pullRequest: {
    reviewers: [
      { by: CHARLES, state: REVIEW_STATE.APPROVED },
      { by: REVIEW_BOT, state: REVIEW_STATE.COMMENTED },
    ],
    conversation: [
      {
        kind: CONVERSATION_ENTRY.REVIEW,
        by: REVIEW_BOT,
        state: REVIEW_STATE.COMMENTED,
        html: "<p>One note on the expiry check; the rest reads well.</p>",
        body: "One note on the expiry check; the rest reads well.",
        at: STARTED_AT + 9 * MINUTE,
        url: `${PULL_REQUEST.url}#pullrequestreview-1`,
        threads: [EXPIRY_THREAD],
      },
      {
        kind: CONVERSATION_ENTRY.REVIEW,
        by: CHARLES,
        state: REVIEW_STATE.APPROVED,
        html: "<p>Reusing memberships keeps removal simple. Ship it.</p>",
        body: "Reusing memberships keeps removal simple. Ship it.",
        at: STARTED_AT + 21 * MINUTE,
        url: `${PULL_REQUEST.url}#pullrequestreview-2`,
      },
      {
        kind: CONVERSATION_ENTRY.COMMENT,
        by: DEAN,
        html: "<p>Queued.</p>",
        body: "Queued.",
        at: STARTED_AT + 23 * MINUTE,
        url: `${PULL_REQUEST.url}#issuecomment-3`,
      },
    ],
    earlier: 0,
  },
};

function stagedPart<Read>(
  rows: Read,
): (
  held: AppRepositoryPullRequestHeld<Read>,
  workspaceId: string,
) => AppRepositoryPullRequestHeld<Read> {
  const staged = new WeakMap<
    AppRepositoryPullRequestHeld<Read>,
    Map<string, AppRepositoryPullRequestHeld<Read>>
  >();

  return (held, workspaceId) => {
    const ofHeld = staged.get(held) ?? new Map<string, AppRepositoryPullRequestHeld<Read>>();
    staged.set(held, ofHeld);
    let laid = ofHeld.get(workspaceId);

    if (laid === undefined) {
      const repository = REPOSITORY;
      const ofWorkspace = held[workspaceId];

      laid = {
        ...held,
        [workspaceId]: {
          ...ofWorkspace,
          [repository]: { ...ofWorkspace?.[repository], [String(PULL_REQUEST.number)]: { rows } },
        },
      };
      ofHeld.set(workspaceId, laid);
    }

    return laid;
  };
}

const PARTS = {
  [LIVE_READ.REPOSITORY_PULL_REQUEST]:
    stagedPart<RepositoryOverviewPullRequestAnswerView>(OVERVIEW_PULL_REQUEST),
  [LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS]:
    stagedPart<RepositoryOverviewChecksAnswerView>(OVERVIEW_CHECKS),
  [LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION]:
    stagedPart<RepositoryOverviewConversationAnswerView>(OVERVIEW_CONVERSATION),
};

export function inboxPullRequestAppState(state: AppStateSnapshot): AppStateSnapshot {
  if (state.run.profile !== RUN_PROFILE.INBOX) return state;

  return {
    ...state,
    [LIVE_READ.REPOSITORY_PULL_REQUEST]: PARTS[LIVE_READ.REPOSITORY_PULL_REQUEST](
      state[LIVE_READ.REPOSITORY_PULL_REQUEST],
      LIVED_IN_WORKSPACE_ID,
    ),
    [LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS]: PARTS[LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS](
      state[LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS],
      LIVED_IN_WORKSPACE_ID,
    ),
    [LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION]: PARTS[
      LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION
    ](state[LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION], LIVED_IN_WORKSPACE_ID),
  };
}
