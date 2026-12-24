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
import { CHAPTER_KIND, CHAPTER_RISK, LINE_REF_SIDE } from "@repo/features/pull-request-chapters";
import { PULL_REQUEST_CHAPTERS_STATE } from "@repo/features/pull-request-chapters-wire";
import type { RepositoryEditHistoryAnswerView } from "@repo/features/pull-request-view";
import { MERGE_METHOD } from "@repo/features/pull-request-write-wire";
import { LIVED_IN_PEOPLE } from "./people.js";
import {
  addedPatch,
  PICTURE_COMMENTS,
  PICTURE_COMMENTS_FILES,
  PICTURE_COMMENTS_PATH,
  PICTURE_COMMENTS_PULL_REQUEST,
} from "./picture-comments.js";
import { LIVED_IN_REPOSITORY } from "./workspace.js";

const MINUTE = 60_000;

const { STARTED_AT } = PICTURE_COMMENTS;

const { number, title, url, head, base, headSha, baseSha } = PICTURE_COMMENTS_PULL_REQUEST;

const DEAN: GitHubPerson = { login: LIVED_IN_PEOPLE.DEAN.githubLogin, bot: false };
const CHARLES: GitHubPerson = { login: LIVED_IN_PEOPLE.CHARLES.githubLogin, bot: false };
const REVIEW_BOT: GitHubPerson = { login: "review-bot[bot]", bot: true };
const STATUS_BOT: GitHubPerson = { login: "status-bot[bot]", bot: true };

const SUBJECT = {
  DESCRIPTION: "PR_picture_comments",
  STATUS: "IC_status",
  APPROVAL: "PRR_charles",
} as const;

export const PICTURE_COMMENTS_OVERVIEW = {
  pullRequest: {
    number,
    title,
    url,
    state: PULL_REQUEST_STATE.OPEN,
    html: [
      "<h2>Summary</h2>",
      "<p>Drag a region on any picture and start a thread on it. A thread is anchored to a page or to an ",
      "attachment, so <code>useCommentThreads</code> reads both.</p>",
      "<h2>Testing</h2>",
      '<ul class="contains-task-list"><li class="task-list-item">',
      '<input type="checkbox" class="task-list-item-checkbox" disabled="" checked=""> A drag that leaves the picture stays inside it</li>',
      '<li class="task-list-item">',
      '<input type="checkbox" class="task-list-item-checkbox" disabled="" checked=""> Threads on a page still load</li></ul>',
    ].join(""),
    base,
    head,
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
      headSha,
      review: REVIEW_DECISION.APPROVED,
      checks: CHECK_SUMMARY.PASSING,
    },
    labels: [{ name: "enhancement", color: "a2eeef" }],
  },
};

function check(name: string, state: CheckState, took: number) {
  const startedAt = STARTED_AT + 7 * MINUTE;

  return {
    name,
    app: "GitHub Actions",
    state,
    url: `https://github.com/${LIVED_IN_REPOSITORY.VESPIN}/actions/runs/${name}`,
    startedAt: state === CHECK_STATE.SKIPPED ? null : startedAt,
    completedAt: state === CHECK_STATE.SKIPPED ? null : startedAt + took,
  };
}

export const PICTURE_COMMENTS_CHECKS = {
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
        url: "https://vespin-preview.example.com",
      },
    ],
  },
};

const STATUS_COMMENT = {
  body: [
    "> [!IMPORTANT]",
    "> ## Review skipped",
    ">",
    "> Auto reviews are off for branches other than the default branch.",
    ">",
    "> To review this one anyway, tick the box below or comment `@status-bot review`.",
    ">",
    "> <details>",
    "> <summary><strong>Run configuration</strong></summary>",
    ">",
    "> - **Profile**: Chill",
    "> - **Run ID**: `4f1c2a`",
    ">",
    "> </details>",
    ">",
    "> - [ ] Trigger review",
    "",
    "- [ ] **Autofix** · Keep fixing findings and required checks",
  ].join("\n"),
  html: [
    '<div class="markdown-alert markdown-alert-important" dir="auto"><p class="markdown-alert-title" dir="auto"><svg class="octicon octicon-report mr-2" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M0 1.75C0 .784.784 0 1.75 0h12.5C15.216 0 16 .784 16 1.75v9.5A1.75 1.75 0 0 1 14.25 13H8.06l-2.573 2.573A1.458 1.458 0 0 1 3 14.543V13H1.75A1.75 1.75 0 0 1 0 11.25Z"></path></svg>Important</p>',
    '<h2 dir="auto">Review skipped</h2>',
    '<p dir="auto">Auto reviews are off for branches other than the default branch.</p>',
    '<p dir="auto">To review this one anyway, tick the box below or comment <code class="notranslate">@status-bot review</code>.</p>',
    "<details>",
    "<summary><strong>Run configuration</strong></summary>",
    '<ul dir="auto">',
    "<li><strong>Profile</strong>: Chill</li>",
    '<li><strong>Run ID</strong>: <code class="notranslate">4f1c2a</code></li>',
    "</ul>",
    "</details>",
    '<ul class="contains-task-list">',
    '<li class="task-list-item"><input type="checkbox" id="" disabled="" class="task-list-item-checkbox" aria-label="Incomplete task"> Trigger review</li>',
    "</ul>",
    "</div>",
    '<ul class="contains-task-list">',
    '<li class="task-list-item"><input type="checkbox" id="" disabled="" class="task-list-item-checkbox" aria-label="Incomplete task"> <strong>Autofix</strong> · Keep fixing findings and required checks</li>',
    "</ul>",
  ].join("\n"),
} as const;

const REGION_LINE = 9;

const REGION_THREAD = {
  path: PICTURE_COMMENTS_PATH.REGION,
  line: REGION_LINE,
  startLine: null,
  originalLine: REGION_LINE,
  originalStartLine: null,
  side: DIFF_SIDE.RIGHT,
  startSide: null,
  diffHunk: addedPatch(
    (PICTURE_COMMENTS_FILES.get(PICTURE_COMMENTS_PATH.REGION) ?? []).slice(0, REGION_LINE),
  ),
  resolved: false,
  outdated: false,
  comments: [
    {
      by: REVIEW_BOT,
      html: "<p>A click with no drag gives a region of no width or height, which nobody can see. Consider a smallest size.</p>",
      body: "A click with no drag gives a region of no width or height, which nobody can see. Consider a smallest size.",
      at: STARTED_AT + 9 * MINUTE,
      url: `${url}#discussion_r1`,
    },
    {
      by: DEAN,
      html: "<p>Fine as it is: <code>RegionPicker</code> only calls <code>onDrag</code> after a drag.</p>",
      body: "Fine as it is: `RegionPicker` only calls `onDrag` after a drag.",
      at: STARTED_AT + 14 * MINUTE,
      url: `${url}#discussion_r2`,
    },
  ],
  more: 0,
};

const APPROVAL_WORDS = "One hook for pages and pictures is the right shape. Ship it.";

export const PICTURE_COMMENTS_CONVERSATION = {
  pullRequest: {
    descriptionSubject: SUBJECT.DESCRIPTION,
    descriptionEditedAt: STARTED_AT + 30 * MINUTE,
    reviewers: [
      { by: CHARLES, state: REVIEW_STATE.APPROVED },
      { by: REVIEW_BOT, state: REVIEW_STATE.COMMENTED },
    ],
    conversation: [
      {
        kind: CONVERSATION_ENTRY.REVIEW,
        by: REVIEW_BOT,
        state: REVIEW_STATE.COMMENTED,
        html: "<p>One note on the region's size; the rest reads well.</p>",
        body: "One note on the region's size; the rest reads well.",
        at: STARTED_AT + 9 * MINUTE,
        url: `${url}#pullrequestreview-1`,
        threads: [REGION_THREAD],
      },
      {
        kind: CONVERSATION_ENTRY.COMMENT,
        by: STATUS_BOT,
        ...STATUS_COMMENT,
        at: STARTED_AT + 10 * MINUTE,
        url: `${url}#issuecomment-4`,
        subject: SUBJECT.STATUS,
      },
      {
        kind: CONVERSATION_ENTRY.REVIEW,
        by: CHARLES,
        state: REVIEW_STATE.APPROVED,
        html: `<p>${APPROVAL_WORDS}</p>`,
        body: APPROVAL_WORDS,
        at: STARTED_AT + 21 * MINUTE,
        url: `${url}#pullrequestreview-2`,
        subject: SUBJECT.APPROVAL,
        editedAt: STARTED_AT + 24 * MINUTE,
      },
      {
        kind: CONVERSATION_ENTRY.COMMENT,
        by: DEAN,
        html: "<p>Queued.</p>",
        body: "Queued.",
        at: STARTED_AT + 23 * MINUTE,
        url: `${url}#issuecomment-3`,
      },
    ],
    earlier: 0,
  },
};

const DESCRIPTION_SUMMARY = "## Summary\n\nDrag a region on any picture and start a thread on it.";

const DESCRIPTION_TESTING =
  "## Testing\n\n- [x] A drag that leaves the picture stays inside it\n- [x] Threads on a page still load";

export const PICTURE_COMMENTS_EDITS: ReadonlyMap<string, RepositoryEditHistoryAnswerView> = new Map(
  [
    [
      SUBJECT.DESCRIPTION,
      {
        edits: [
          {
            text: `${DESCRIPTION_SUMMARY} A thread is anchored to a page or to an attachment, so \`useCommentThreads\` reads both.\n\n${DESCRIPTION_TESTING}`,
            at: STARTED_AT + 30 * MINUTE,
            by: DEAN.login,
          },
          {
            text: null,
            at: STARTED_AT + 12 * MINUTE,
            by: STATUS_BOT.login,
            deletedBy: DEAN.login,
          },
          {
            text: `${DESCRIPTION_SUMMARY}\n\n${DESCRIPTION_TESTING}`,
            at: STARTED_AT + 8 * MINUTE,
            by: DEAN.login,
          },
          {
            text: `${DESCRIPTION_SUMMARY}\n\n## Testing\n\n- [ ] Threads on a page still load`,
            at: STARTED_AT + 6 * MINUTE,
            by: DEAN.login,
          },
        ],
      },
    ],
    [
      SUBJECT.APPROVAL,
      {
        edits: [
          { text: APPROVAL_WORDS, at: STARTED_AT + 24 * MINUTE, by: CHARLES.login },
          {
            text: "One hook for pages and pictures is the right shape.",
            at: STARTED_AT + 21 * MINUTE,
            by: CHARLES.login,
          },
        ],
      },
    ],
  ],
);

export const PICTURE_COMMENTS_CHAPTERS = {
  pullRequest: {
    number,
    generatable: true,
    chapters: {
      status: PULL_REQUEST_CHAPTERS_STATE.READY,
      headSha,
      baseSha,
      model: "anthropic/claude-sonnet-5.5",
      chapters: [
        {
          kind: CHAPTER_KIND.STORY,
          title: "A thread is anchored to a page or a picture",
          summary:
            "A comment's anchor names a page, or an attachment and a region of it, and one hook reads the threads of either.",
          hunkRefs: [
            { path: PICTURE_COMMENTS_PATH.WIRE, oldStart: 9 },
            { path: PICTURE_COMMENTS_PATH.THREADS, oldStart: 1 },
          ],
          keyChanges: [
            {
              content: "An anchor stored with only a page still reads.",
              lineRefs: [
                {
                  path: PICTURE_COMMENTS_PATH.WIRE,
                  side: LINE_REF_SIDE.ADDITIONS,
                  startLine: 12,
                  endLine: 15,
                },
              ],
            },
          ],
          risk: CHAPTER_RISK.MEDIUM,
          riskReasons: ["Every caller of useCommentThreads now passes an anchor, not a page id."],
        },
        {
          kind: CHAPTER_KIND.STORY,
          title: "Dragging a region on a picture",
          summary:
            "PictureRegion turns a drag into a region measured from 0 to 1, so it fits the picture at any size.",
          hunkRefs: [
            { path: PICTURE_COMMENTS_PATH.REGION, oldStart: 0 },
            { path: PICTURE_COMMENTS_PATH.REGION_TEST, oldStart: 0 },
          ],
          keyChanges: [
            {
              content: "A drag that leaves the picture is cut at its edge.",
              lineRefs: [
                {
                  path: PICTURE_COMMENTS_PATH.REGION,
                  side: LINE_REF_SIDE.ADDITIONS,
                  startLine: 8,
                  endLine: 18,
                },
              ],
            },
          ],
          risk: CHAPTER_RISK.LOW,
          riskReasons: [],
        },
      ],
    },
  },
};
