import { livedInAgentId } from "@repo/demo/ids";
import { LIVED_IN_PEOPLE, refOf } from "@repo/demo/people";
import {
  PICTURE_COMMENTS,
  PICTURE_COMMENTS_APPROVAL,
  PICTURE_COMMENTS_ASKED_AT,
  PICTURE_COMMENTS_FILES,
  PICTURE_COMMENTS_PATH,
  PICTURE_COMMENTS_PORTS,
  PICTURE_COMMENTS_PULL_REQUEST,
  PICTURE_COMMENTS_SANDBOX_SETUP,
} from "@repo/demo/picture-comments";
import {
  PICTURE_COMMENTS_CHAPTERS,
  PICTURE_COMMENTS_CHECKS,
  PICTURE_COMMENTS_CONVERSATION,
  PICTURE_COMMENTS_EDITS,
  PICTURE_COMMENTS_OVERVIEW,
} from "@repo/demo/picture-comments-review";
import { LIVED_IN_REPOSITORY, LIVED_IN_WORKSPACE_ID } from "@repo/demo/workspace";
import {
  AGENT_PERMISSION_MODE,
  APPROVAL_STATUS_OF_ANSWER,
} from "@repo/features/agent-approval-wire";
import {
  AGENT_BROWSER_TAB_OPENER,
  type AgentBrowserTab,
  BROWSER_TABS_PLACE,
} from "@repo/features/agent-browser-tab-wire";
import { AGENT_CALL_FAILURE, type AgentPullRequestAnswerView } from "@repo/features/agent-view";
import {
  AGENT_AUTHOR,
  AGENT_BRIEF,
  AGENT_RUNTIME,
  AGENT_SENDER,
  AGENT_STATUS,
  type AgentChangedFile,
  type AgentPullRequest,
  type AgentSummary,
  type AgentTranscriptMessage,
  CHANGED_FILE_STATUS,
  CHECK_SUMMARY,
  type GitHubPerson,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
import { KEPT_IMAGE_PROVIDER_KEY } from "@repo/features/conversation-picture-wire";
import {
  DESCRIPTION_COMMENT_ACTOR,
  DESCRIPTION_COMMENT_ENTRY,
  DESCRIPTION_COMMENT_SCOPE,
  DESCRIPTION_COMMENT_STATUS,
  type DescriptionCommentThread,
} from "@repo/features/description-comment-wire";
import { DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import type { NumberedAddress } from "@repo/features/link-grammar";
import { LIVE_READ } from "@repo/features/live-wire";
import { PAGE_OWNER, type PagePlace } from "@repo/features/page-wire";
import type { PullRequestChaptersAnswer } from "@repo/features/pull-request-chapters-wire";
import type {
  RepositoryChangesAnswerView,
  RepositoryOverviewChecksAnswerView,
  RepositoryOverviewConversationAnswerView,
  RepositoryOverviewPullRequestAnswerView,
  RepositoryPullRequestAnswerView,
  RepositoryPullRequestViewedAnswerView,
  RepositoryReviewOptionsAnswerView,
} from "@repo/features/pull-request-view";
import {
  FILE_VIEWED_STATE,
  PULL_REQUEST_WRITE_OUTCOME,
} from "@repo/features/pull-request-write-wire";
import {
  TASK_TREE_ENTRY,
  type TaskPullRequestLine,
  type TaskTreeAnswer,
  type TaskTreeEntry,
} from "@repo/features/task-wire";
import { COMMENT_SUBJECT, type ListedTasksView } from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import {
  type AppBrowserTabs,
  type AppDescriptionComments,
  type AppHeldById,
  type AppPages,
  type AppRepositoryFiles,
  type AppRepositoryPullRequestHeld,
  type AppSandboxSetups,
  type AppStateSnapshot,
  type AppTranscript,
  type AppTranscripts,
  type AppWorkspaceTools,
  AT_HEAD,
  OWN_TRANSCRIPT,
  RUN_PROFILE,
} from "@repo/host/app-state";
import type { PortActKind, PortActPayload, PortActResult } from "@repo/host/contract";
import { FIXTURE_IDS, FIXTURE_MANAGER_PAGE, FIXTURE_PAGE } from "@repo/host/fixture-stage";
import { agentTab, changesTab, cloudBrowserTab, fileTab, pageTab } from "@repo/ui/tab-strip-model";
import { MESSAGE_ROLE, type WireRecord } from "@repo/wire";
import { Predicate } from "effect";
import { longRunHold, longRunPicture, longRunTranscript } from "./agent-long-run-fixture.js";
import { voiceLiveHold, voiceLiveTranscript, voiceTranscript } from "./agent-voice-fixture.js";
import { NO_PULL_REQUESTS_KEPT, withPullRequest } from "./by-pull-request.js";
import { FIXTURE_PERSON } from "./settings-fixture.js";
import { STAGED_BROWSER_PAGE } from "./staged-browser-live.js";
import { PULL_REQUEST_VIEW, type PullRequestView } from "./task-tab-model.js";
import type { MainTab } from "./use-main-tabs.js";
import type { SidePanelState, StagedSidePanel } from "./use-side-panel.js";

const REPOSITORY = LIVED_IN_REPOSITORY.VESPIN;

const { AGENT_ID, AGENT_TITLE, STARTED_AT, TASK_ID, TEST_COMMAND, TEST_WORDS } = PICTURE_COMMENTS;

const PULL_REQUEST = PICTURE_COMMENTS_PULL_REQUEST;

const TURN_ID = "5d9f3b7c-2e4a-4f6b-8c8d-3e5f7a9b1c2d";

const MINUTE = 60_000;

const DEAN: GitHubPerson = { login: LIVED_IN_PEOPLE.DEAN.githubLogin, bot: false };
const CHARLES: GitHubPerson = { login: LIVED_IN_PEOPLE.CHARLES.githubLogin, bot: false };

function agentSummary(running = false, held = false): AgentSummary {
  const summary: AgentSummary = {
    id: AGENT_ID,
    taskId: TASK_ID,
    model: "anthropic/claude-opus-5.6",
    effort: "high",
    title: AGENT_TITLE,
    createdAt: STARTED_AT,
    status: running ? AGENT_STATUS.RUNNING : AGENT_STATUS.COMPLETED,
    turnId: TURN_ID,
    runStartedAt: STARTED_AT,
    brief: AGENT_BRIEF.PROMPT,
    sandboxVcpus: 4,
  };

  return held
    ? {
        ...summary,
        status: AGENT_STATUS.RUNNING,
        runStartedAt: PICTURE_COMMENTS_ASKED_AT,
        runtime: AGENT_RUNTIME.CLAUDE_CODE,
        permissionMode: AGENT_PERMISSION_MODE.ASK,
        pendingApprovals: [PICTURE_COMMENTS_APPROVAL],
      }
    : summary;
}

function toolPart(tool: string, callId: string, input: WireRecord, output: WireRecord) {
  return { type: `tool-${tool}`, toolCallId: callId, state: "output-available", input, output };
}

function testsRun(callId: string, tests: number) {
  return toolPart(
    "bash",
    callId,
    { command: TEST_COMMAND, description: TEST_WORDS },
    {
      stdout: ` Test Files  8 passed (8)\n      Tests  ${tests} passed (${tests})`,
      stderr: "",
      exitCode: 0,
    },
  );
}

const ASK: AgentTranscriptMessage = {
  id: "fixture-agent-ask",
  role: MESSAGE_ROLE.USER,
  parts: [
    {
      type: "text",
      text: "Let members comment on any picture, not only pages: drag a region and start a thread on it.",
    },
  ],
  sentAt: STARTED_AT,
};

const WORK: AgentTranscriptMessage = {
  id: "fixture-agent-work",
  role: MESSAGE_ROLE.ASSISTANT,
  parts: [
    {
      type: "text",
      text: "Threads are keyed by page today. I'll let an anchor name a picture too, so both share one thread pane.",
    },
    {
      type: "tool-read_file",
      toolCallId: "fixture-read-region",
      state: "output-error",
      input: { filePath: PICTURE_COMMENTS_PATH.REGION },
      errorText: `ENOENT: no such file or directory, open '${PICTURE_COMMENTS_PATH.REGION}'`,
    },
    {
      type: "tool-write_todos",
      toolCallId: "fixture-todos",
      state: "output-error",
      input: {
        todos: [
          { content: "Anchor a thread to a page or a picture", status: "in_progress" },
          { content: "Drag a region on a picture", status: "pending" },
        ],
      },
      errorText: "A to-do list holds at most 40 items.",
    },
    {
      type: "tool-delegate",
      toolCallId: "fixture-delegate",
      state: "output-error",
      input: { task: "List every caller of useCommentThreads in the repository." },
      errorText: "The worker could not start: its sandbox ran out of disk space.",
    },
    toolPart(
      "read_file",
      "fixture-read",
      { filePath: PICTURE_COMMENTS_PATH.THREADS },
      { content: "export function useCommentThreads(pageId: string) {…}" },
    ),
    toolPart(
      "apply_patch",
      "fixture-patch",
      {
        patchText: `*** Begin Patch\n*** Add File: ${PICTURE_COMMENTS_PATH.REGION}\n+const inside = (at: number) => Math.min(1, Math.max(0, at));\n+\n+export function regionOf(from: Point, to: Point): Region {\n+  const left = inside(Math.min(from.x, to.x));\n+  const top = inside(Math.min(from.y, to.y));\n*** End Patch`,
      },
      { output: "Done." },
    ),
    testsRun("fixture-test", 97),
    toolPart(
      "open_pull_request",
      "fixture-open",
      { title: PULL_REQUEST.title, head: PULL_REQUEST.head },
      { number: PULL_REQUEST.number, url: PULL_REQUEST.url },
    ),
    {
      type: "text",
      text: `Opened #${PULL_REQUEST.number}. Drag a region on any picture to start a thread on it, and a page's threads load as before.`,
    },
  ],
  startedAt: STARTED_AT,
  finishedAt: STARTED_AT + 6 * MINUTE,
  changedFiles: {
    total: PULL_REQUEST.files.length,
    additions: PULL_REQUEST.additions,
    deletions: PULL_REQUEST.deletions,
  },
};

const REVIEW_URL = `${PULL_REQUEST.url}#pullrequestreview-2001`;

const REVIEW_WORDS =
  "The region covers the picture all the time. Show it **only on hover**, or while its thread is open.";

const REVIEW_COMMENTS = [
  {
    path: PICTURE_COMMENTS_PATH.REGION,
    line: 22,
    url: `${PULL_REQUEST.url}#discussion_r3001`,
    body: "This draws every region at once.",
  },
  {
    path: PICTURE_COMMENTS_PATH.THREADS,
    line: 10,
    url: `${PULL_REQUEST.url}#discussion_r3002`,
    body: "A picture with no threads asks for them on every render.",
  },
  {
    path: PICTURE_COMMENTS_PATH.WIRE,
    line: 14,
    url: `${PULL_REQUEST.url}#discussion_r3003`,
    body: "Nit: say here that a region runs from 0 to 1.",
  },
  {
    path: PICTURE_COMMENTS_PATH.REGION_TEST,
    line: 4,
    url: `${PULL_REQUEST.url}#discussion_r3004`,
    body: "A test for a drag from right to left?",
  },
];

const THREAD_ITEM_ID = "7a1c3e5b-9d2f-4b6a-8c0e-1f3a5c7e9b2d";

const FAILED_SHA = "c0ffee5a7d3b9e1f2a4c6e8b0d2f4a6c8e0b2d4f";

const FAILED_CHECKS_URL = `https://github.com/${REPOSITORY}/commit/${FAILED_SHA}/checks`;

const MESSAGES: readonly AgentTranscriptMessage[] = [ASK, WORK];

function followUp(input: {
  readonly id: string;
  readonly at: number;
  readonly ask: string;
  readonly steered?: Pick<AgentTranscriptMessage, "metadata" | "sentBy"> | undefined;
  readonly parts: AgentTranscriptMessage["parts"];
}): readonly AgentTranscriptMessage[] {
  return [
    {
      id: `${input.id}-ask`,
      role: MESSAGE_ROLE.USER,
      parts: [{ type: "text", text: input.ask }],
      sentAt: input.at,
      ...input.steered,
    },
    {
      id: `${input.id}-work`,
      role: MESSAGE_ROLE.ASSISTANT,
      parts: input.parts,
      startedAt: input.at,
      finishedAt: input.at + 2 * MINUTE,
    },
  ];
}

export const MEMBER_SHOT_ID = "fixture-picture-region-thread";

const LONG_RUN_PICTURE = { WIDTH: 2_400, HEIGHT: 1_500 } as const;

const MEMBER_SHOT_THREADS: readonly DescriptionCommentThread[] = [
  {
    id: "c3d5e7f9-1a2b-4c3d-8e4f-5a6b7c8d9e01",
    scope: DESCRIPTION_COMMENT_SCOPE.MEDIA,
    quote: "",
    media: { id: MEMBER_SHOT_ID, region: { x: 0.3, y: 0.3, width: 0.35, height: 0.3 } },
    section: "",
    status: DESCRIPTION_COMMENT_STATUS.OPEN,
    entries: [
      {
        id: "c3d5e7f9-1a2b-4c3d-8e4f-5a6b7c8d9e02",
        kind: DESCRIPTION_COMMENT_ENTRY.COMMENT,
        writer: {
          actor: DESCRIPTION_COMMENT_ACTOR.MEMBER,
          by: refOf("CHARLES"),
        },
        words: "Can this region keep its outline while the thread is open?",
        at: STARTED_AT + 55 * MINUTE,
      },
    ],
    createdAt: STARTED_AT + 55 * MINUTE,
    updatedAt: STARTED_AT + 55 * MINUTE,
    revision: 1,
  },
];

const MANAGER_PAGE_THREADS: readonly DescriptionCommentThread[] = [
  {
    id: "d4e6f8a0-2b3c-4d5e-9f6a-7b8c9d0e1f23",
    scope: DESCRIPTION_COMMENT_SCOPE.ELEMENT,
    quote: "Rollout window",
    page: {
      id: FIXTURE_MANAGER_PAGE.id,
      version: FIXTURE_MANAGER_PAGE.version,
      element: "body > div:nth-of-type(1) > div:nth-of-type(1)",
    },
    section: "",
    status: DESCRIPTION_COMMENT_STATUS.OPEN,
    entries: [
      {
        id: "e5f7a9b1-3c4d-4e5f-8a7b-8c9d0e1f2a34",
        kind: DESCRIPTION_COMMENT_ENTRY.COMMENT,
        writer: {
          actor: DESCRIPTION_COMMENT_ACTOR.MEMBER,
          by: refOf("CHARLES"),
        },
        words: "Can the plan say which pull request lands first?",
        at: STARTED_AT + 50 * MINUTE,
      },
    ],
    createdAt: STARTED_AT + 50 * MINUTE,
    updatedAt: STARTED_AT + 50 * MINUTE,
    revision: 1,
  },
];

const STAGED_COMMENTS = new WeakMap<AppDescriptionComments, AppDescriptionComments>();

function stagedComments(held: AppDescriptionComments): AppDescriptionComments {
  const kept = STAGED_COMMENTS.get(held);

  if (kept !== undefined) return kept;

  const laid = {
    ...held,
    [COMMENT_SUBJECT.MEDIA]: {
      ...held[COMMENT_SUBJECT.MEDIA],
      [MEMBER_SHOT_ID]: { rows: MEMBER_SHOT_THREADS },
    },
    [COMMENT_SUBJECT.PAGE]: {
      ...held[COMMENT_SUBJECT.PAGE],
      [FIXTURE_MANAGER_PAGE.id]: { rows: MANAGER_PAGE_THREADS },
    },
  };

  STAGED_COMMENTS.set(held, laid);

  return laid;
}

const TRIAGE_AGENT = {
  id: livedInAgentId(9),
  title: "Add j, k and e to Focus",
};

const TRIAGE_MESSAGE_ID = "fixture-triage-message-line";

const LONG_MESSAGES: readonly AgentTranscriptMessage[] = [
  ASK,
  WORK,
  ...followUp({
    id: "fixture-agent-pending",
    at: STARTED_AT + 10 * MINUTE,
    ask: [
      `@${LIVED_IN_PEOPLE.CHARLES.githubLogin} requested changes on your pull request [@#${PULL_REQUEST.number}](${REVIEW_URL}).`,
      `<github-review>\n${REVIEW_WORDS}\n</github-review>`,
      "Act on it as you judge best.",
    ].join("\n\n"),
    steered: {
      metadata: {
        channel: "github",
        event: "review",
        repository: REPOSITORY,
        number: PULL_REQUEST.number,
        url: REVIEW_URL,
        by: CHARLES.login,
        verdict: "changes_requested",
        words: REVIEW_WORDS,
        comments: REVIEW_COMMENTS,
      },
      sentBy: { kind: AGENT_SENDER.GITHUB, name: CHARLES.login },
    },
    parts: [
      toolPart(
        "read_file",
        "fixture-pending-read",
        { filePath: PICTURE_COMMENTS_PATH.REGION },
        { content: "export function PictureRegion(…)" },
      ),
      toolPart(
        "apply_patch",
        "fixture-pending-patch",
        {
          patchText: `*** Begin Patch\n*** Update File: ${PICTURE_COMMENTS_PATH.REGION}\n@@\n-  return <RegionPicker onDrag={pick} />;\n+  return <RegionPicker onDrag={pick} shown={hovered || threadOpen} />;\n*** End Patch`,
        },
        { output: "Done." },
      ),
      {
        type: "text",
        text: "A region shows on hover or while its thread is open, so the picture reads clean the rest of the time.",
      },
    ],
  }),
  ...followUp({
    id: "fixture-agent-race",
    at: STARTED_AT + 20 * MINUTE,
    ask: 'Thread message on "Picture comments" (key picture-comments):\n\nDoes a region stay in place when the picture is drawn smaller?',
    steered: {
      metadata: {
        channel: "thread",
        event: "message",
        item_id: THREAD_ITEM_ID,
      },
      sentBy: { kind: AGENT_SENDER.MEMBER, ...refOf("CHARLES") },
    },
    parts: [
      {
        type: "text",
        text: "Yes. A region is stored as shares of the picture, from 0 to 1, so it scales with it. I'll add a test that draws one picture at two sizes.",
      },
      toolPart(
        "read_web_page",
        "fixture-race-docs",
        {
          url: "https://developer.mozilla.org/en-US/docs/Web/API/Element/getBoundingClientRect",
        },
        {
          text: "The Element.getBoundingClientRect() method returns a DOMRect object providing information about the size of an element and its position relative to the viewport.",
        },
      ),
      toolPart(
        "apply_patch",
        "fixture-race-patch",
        {
          patchText: `*** Begin Patch\n*** Update File: ${PICTURE_COMMENTS_PATH.REGION}\n@@\n-  const at = { x: event.clientX, y: event.clientY };\n+  const box = picture.getBoundingClientRect();\n+  const at = { x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height };\n*** End Patch`,
        },
        { output: "Done." },
      ),
      testsRun("fixture-race-test", 98),
      {
        type: "text",
        text: "The new test draws one picture at two widths and finds the region over the same spot. The drag is measured against the picture's own box, as https://developer.mozilla.org/en-US/docs/Web/API/Element/getBoundingClientRect describes.",
      },
    ],
  }),
  ...followUp({
    id: "fixture-agent-label",
    at: STARTED_AT + 30 * MINUTE,
    ask: `A check failed on your branch \`${PULL_REQUEST.head}\`: ${FAILED_CHECKS_URL}\n\nRead why, fix the cause, and push.`,
    steered: {
      metadata: {
        channel: "github",
        event: "check_failed",
        repository: REPOSITORY,
        number: PULL_REQUEST.number,
        url: FAILED_CHECKS_URL,
        by: "github-actions[bot]",
        sha: FAILED_SHA,
      },
      sentBy: { kind: AGENT_SENDER.GITHUB, name: "github-actions[bot]" },
    },
    parts: [
      toolPart(
        "apply_patch",
        "fixture-label-patch",
        {
          patchText: `*** Begin Patch\n*** Update File: ${PICTURE_COMMENTS_PATH.THREADS}\n@@\n-  return anchor.pageId ?? anchor.attachmentId;\n+  return "pageId" in anchor ? anchor.pageId : anchor.attachmentId;\n*** End Patch`,
        },
        { output: "Done." },
      ),
      toolPart(
        "bash",
        "fixture-label-push",
        { command: "git push", description: "Push the branch" },
        { stdout: "", stderr: "To github.com:ReviewStage/vespin.git", exitCode: 0 },
      ),
      {
        type: "text",
        text:
          `Pushed to #${PULL_REQUEST.number}. The typecheck failed on an anchor with no page. Two things came up while I was in there:\n\n` +
          `- A video takes comments at its first frame only.\n` +
          `- Focus's e key would settle a card while a thread is being written.`,
      },
      toolPart(
        "message_agent",
        "fixture-digest-message",
        {
          agentId: TRIAGE_AGENT.id,
          text: "A picture's comment box now opens over an Inbox card. Skip e in Focus while a text field has the caret.",
        },
        {
          status: "accepted",
          messageId: TRIAGE_MESSAGE_ID,
          agent: { ...TRIAGE_AGENT, onYourTask: false },
        },
      ),
    ],
  }),
  {
    id: "fixture-agent-member-shot",
    role: MESSAGE_ROLE.USER,
    parts: [
      { type: "text", text: "This is the region I see on my laptop." },
      {
        type: "file",
        mediaType: "image/png",
        filename: "region-thread.png",
        url: "",
        providerMetadata: {
          [KEPT_IMAGE_PROVIDER_KEY]: {
            attachmentId: MEMBER_SHOT_ID,
            width: LONG_RUN_PICTURE.WIDTH,
            height: LONG_RUN_PICTURE.HEIGHT,
          },
        },
      },
    ],
    sentAt: STARTED_AT + 50 * MINUTE,
  },
];

const TRANSCRIPT: AppTranscript = {
  messages: MESSAGES,
  cursor: "1:0",
  word: {
    status: AGENT_STATUS.COMPLETED,
    runStartedAt: STARTED_AT,
    title: AGENT_TITLE,
    caughtUp: true,
    reactions: [
      {
        messageId: TRIAGE_MESSAGE_ID,
        kind: "thumbsup",
        emoji: "👍",
        agentId: TRIAGE_AGENT.id,
        name: TRIAGE_AGENT.title,
        model: "anthropic/claude-opus-5.6",
      },
    ],
  },
  pages: 1,
};

const LONG_TRANSCRIPT: AppTranscript = { ...TRANSCRIPT, messages: LONG_MESSAGES };

function failedCall(part: AgentTranscriptMessage["parts"][number]): boolean {
  return Predicate.isObject(part) && "state" in part && part.state === "output-error";
}

const HELD_TRANSCRIPT: AppTranscript = {
  ...TRANSCRIPT,
  messages: [
    ASK,
    { ...WORK, parts: WORK.parts.filter((part) => !failedCall(part)) },
    {
      id: "fixture-agent-held-ask",
      role: MESSAGE_ROLE.USER,
      parts: [
        {
          type: "text",
          text: "Show the region only on hover, it covers the picture otherwise.",
        },
      ],
      sentAt: PICTURE_COMMENTS_ASKED_AT,
    },
    {
      id: "fixture-agent-held-work",
      role: MESSAGE_ROLE.ASSISTANT,
      parts: [
        {
          type: "text",
          text: "I'll show it on hover, and keep it shown while its thread is open.",
        },
        toolPart(
          "apply_patch",
          "fixture-held-patch",
          {
            patchText: `*** Begin Patch\n*** Update File: ${PICTURE_COMMENTS_PATH.REGION}\n@@\n-  return <RegionPicker onDrag={pick} />;\n+  return <RegionPicker onDrag={pick} shown={hovered || threadOpen} />;\n*** End Patch`,
          },
          { output: "Done." },
        ),
      ],
      startedAt: PICTURE_COMMENTS_ASKED_AT,
    },
  ],
  word: {
    status: AGENT_STATUS.RUNNING,
    runStartedAt: PICTURE_COMMENTS_ASKED_AT,
    title: AGENT_TITLE,
    caughtUp: true,
  },
};

const BROWSER_ASKED_AT = STARTED_AT + 40 * MINUTE;

const BROWSER_TRANSCRIPT: AppTranscript = {
  ...TRANSCRIPT,
  messages: [
    ...MESSAGES,
    ...followUp({
      id: "fixture-agent-browser",
      at: BROWSER_ASKED_AT,
      ask: "Open the app in your browser and leave a comment on a picture, to check the whole path.",
      parts: [
        toolPart(
          "bash",
          "fixture-browser-dev",
          { command: "pnpm dev", description: "Start the dev server" },
          { stdout: "  ➜  Local:   http://localhost:5173/", stderr: "", exitCode: 0 },
        ),
        {
          type: "text",
          text: `The dev server is up, and the app opens on its sign-in page. Take control of the **${STAGED_BROWSER_PAGE.TITLE}** tab, sign in, then hand it back and I'll comment on a picture.`,
        },
      ],
    }),
  ],
};

const BROWSER_TAB: AgentBrowserTab = {
  id: "9c1e4b7a-2d3f-4a5b-8c6d-7e8f9a0b1c2d",
  agentId: AGENT_ID,
  address: STAGED_BROWSER_PAGE.ADDRESS,
  title: STAGED_BROWSER_PAGE.TITLE,
  openedBy: { kind: AGENT_BROWSER_TAB_OPENER.AGENT },
  driver: null,
  createdAt: BROWSER_ASKED_AT + MINUTE,
  lastActedAt: BROWSER_ASKED_AT + MINUTE,
};

const STAGED_BROWSER_TABS = new WeakMap<AppBrowserTabs, AppBrowserTabs>();

function stagedBrowserTabs(held: AppBrowserTabs): AppBrowserTabs {
  let laid = STAGED_BROWSER_TABS.get(held);

  if (laid === undefined) {
    laid = {
      ...held,
      [BROWSER_TABS_PLACE.TASK]: {
        ...held[BROWSER_TABS_PLACE.TASK],
        [TASK_ID]: { rows: [BROWSER_TAB] },
      },
    };
    STAGED_BROWSER_TABS.set(held, laid);
  }

  return laid;
}

const PUBLISHED: AgentPullRequestAnswerView = {
  repository: REPOSITORY,
  branch: PULL_REQUEST.head,
  pullRequest: {
    number: PULL_REQUEST.number,
    title: PULL_REQUEST.title,
    url: PULL_REQUEST.url,
    state: PULL_REQUEST_STATE.OPEN,
    checks: CHECK_SUMMARY.PASSING,
    additions: PULL_REQUEST.additions,
    deletions: PULL_REQUEST.deletions,
    changedFiles: PULL_REQUEST.files.length,
    queued: true,
  },
};

const HANDBOOK = LIVED_IN_REPOSITORY.HANDBOOK;

const HANDBOOK_HEAD_SHA = "6c1e3b5d7f9a3f9a1c7e5b2d4f6a8c0e1b3d5f7a";

const HANDBOOK_LINES = [
  "# Commenting on pictures",
  "",
  "Drag over any picture in a thread to comment on that part of it.",
  "",
  "1. Open the picture.",
  "2. Drag a box over the part you mean.",
  "3. Write the comment and press Enter.",
];

const HANDBOOK_FILES: readonly AgentChangedFile[] = [
  {
    path: "guides/picture-comments.md",
    previousPath: null,
    status: CHANGED_FILE_STATUS.ADDED,
    additions: HANDBOOK_LINES.length,
    deletions: 0,
    patch: [
      `@@ -0,0 +1,${HANDBOOK_LINES.length} @@`,
      ...HANDBOOK_LINES.map((line) => `+${line}`),
    ].join("\n"),
    omitted: null,
  },
  {
    path: "guides/index.md",
    previousPath: null,
    status: CHANGED_FILE_STATUS.MODIFIED,
    additions: 1,
    deletions: 0,
    patch: [
      "@@ -3,3 +3,4 @@",
      " - [Threads](./threads.md)",
      "+- [Commenting on pictures](./picture-comments.md)",
      " - [Review](./review.md)",
      " - [Shortcuts](./shortcuts.md)",
    ].join("\n"),
    omitted: null,
  },
];

const HANDBOOK_PULL_REQUEST: AgentPullRequest = {
  number: 214,
  title: "docs: comment on any picture",
  url: `https://github.com/${HANDBOOK}/pull/214`,
  state: PULL_REQUEST_STATE.OPEN,
  checks: CHECK_SUMMARY.PASSING,
  additions: HANDBOOK_LINES.length + 1,
  deletions: 0,
  changedFiles: HANDBOOK_FILES.length,
  repository: HANDBOOK,
};

const CHANGES = {
  pullRequest: {
    url: PULL_REQUEST.url,
    headSha: PULL_REQUEST.headSha,
    baseSha: PULL_REQUEST.baseSha,
    files: PULL_REQUEST.files,
    truncated: false,
    author: DEAN,
    writtenAs: AGENT_AUTHOR.DEVELOPER,
    reviewers: PICTURE_COMMENTS_CONVERSATION.pullRequest.reviewers,
  },
};

function treeAt(path: string): readonly TaskTreeEntry[] {
  const prefix = path === "" ? "" : `${path}/`;
  const entries = new Map<string, TaskTreeEntry>();

  for (const file of PICTURE_COMMENTS_FILES.keys()) {
    if (!file.startsWith(prefix)) continue;
    const [name = "", ...below] = file.slice(prefix.length).split("/");
    const kind = below.length === 0 ? TASK_TREE_ENTRY.FILE : TASK_TREE_ENTRY.FOLDER;
    entries.set(name, { name, kind });
  }

  return [...entries.values()].sort(
    (one, other) =>
      Number(one.kind === TASK_TREE_ENTRY.FILE) - Number(other.kind === TASK_TREE_ENTRY.FILE) ||
      one.name.localeCompare(other.name),
  );
}

const TRANSCRIPT_LENGTH = {
  SHORT: "short",
  LONG: "long",
  LONG_RUN: "long-run",
} as const;

type TranscriptLength = (typeof TRANSCRIPT_LENGTH)[keyof typeof TRANSCRIPT_LENGTH];

const VOICE_STAGE = {
  SETTLED: "settled",
  LIVE: "live",
} as const;

type VoiceStage = (typeof VOICE_STAGE)[keyof typeof VOICE_STAGE];

const CALLED_AT = STARTED_AT + 60 * MINUTE;

const LIVE_CALLED_AT = Date.now() - MINUTE;

type AgentStage =
  | {
      readonly view: PullRequestView;
      readonly transcript?: TranscriptLength;
      readonly held?: true;
      readonly voice?: VoiceStage;
      readonly repositories?: true;
    }
  | { readonly file: string }
  | { readonly page: string; readonly place?: PagePlace }
  | { readonly browser: AgentBrowserTab };

const AGENT_STAGES: ReadonlyMap<string, AgentStage> = new Map<string, AgentStage>([
  [RUN_PROFILE.AGENT_PULL_REQUEST, { view: PULL_REQUEST_VIEW.CONVERSATION }],
  [
    RUN_PROFILE.AGENT_TRANSCRIPT,
    { view: PULL_REQUEST_VIEW.CONVERSATION, transcript: TRANSCRIPT_LENGTH.LONG },
  ],
  [
    RUN_PROFILE.AGENT_LONG_RUN,
    { view: PULL_REQUEST_VIEW.CONVERSATION, transcript: TRANSCRIPT_LENGTH.LONG_RUN },
  ],
  [RUN_PROFILE.AGENT_VOICE, { view: PULL_REQUEST_VIEW.CONVERSATION, voice: VOICE_STAGE.SETTLED }],
  [RUN_PROFILE.AGENT_VOICE_LIVE, { view: PULL_REQUEST_VIEW.CONVERSATION, voice: VOICE_STAGE.LIVE }],
  [RUN_PROFILE.AGENT_CHECKS, { view: PULL_REQUEST_VIEW.CHECKS }],
  [RUN_PROFILE.AGENT_APPROVAL, { view: PULL_REQUEST_VIEW.CONVERSATION, held: true }],
  [RUN_PROFILE.AGENT_FILES, { view: PULL_REQUEST_VIEW.FILES }],
  [RUN_PROFILE.AGENT_FILES_REPOSITORIES, { view: PULL_REQUEST_VIEW.FILES, repositories: true }],
  [RUN_PROFILE.AGENT_CHAPTERS, { view: PULL_REQUEST_VIEW.CHAPTERS }],
  [RUN_PROFILE.AGENT_FILE, { file: PICTURE_COMMENTS_PATH.REGION }],
  [
    RUN_PROFILE.AGENT_PAGE,
    { page: FIXTURE_MANAGER_PAGE.id, place: { agentId: FIXTURE_IDS.MANAGER } },
  ],
  [RUN_PROFILE.AGENT_BROWSER, { browser: BROWSER_TAB }],
]);

export function isAgentScene(profile: string): boolean {
  return AGENT_STAGES.has(profile);
}

function stagedTranscript(stage: AgentStage): AppTranscript {
  if (longRun(stage)) return longRunTranscript();

  const voice = voiceStage(stage);

  if (voice === VOICE_STAGE.SETTLED) return voiceTranscript(TRANSCRIPT, CALLED_AT);

  if (voice === VOICE_STAGE.LIVE) return voiceLiveTranscript(TRANSCRIPT, LIVE_CALLED_AT);

  if ("browser" in stage) return BROWSER_TRANSCRIPT;

  if (holdsCall(stage)) return HELD_TRANSCRIPT;

  return "view" in stage && stage.transcript === TRANSCRIPT_LENGTH.LONG
    ? LONG_TRANSCRIPT
    : TRANSCRIPT;
}

function voiceStage(stage: AgentStage): VoiceStage | undefined {
  return "view" in stage ? stage.voice : undefined;
}

function heldOn(stage: AgentStage): boolean {
  return longRun(stage) || voiceStage(stage) === VOICE_STAGE.LIVE;
}

function longRun(stage: AgentStage): boolean {
  return "view" in stage && stage.transcript === TRANSCRIPT_LENGTH.LONG_RUN;
}

function holdsCall(stage: AgentStage): boolean {
  return "view" in stage && stage.held === true;
}

type StagedShare = { shared: { readonly port: number; readonly url: string } | null };

const STAGED_SHARE: StagedShare = {
  shared: null,
};

type StagedAnswer<Kind extends PortActKind> = (
  payload: PortActPayload<Kind>,
  stage: AgentStage,
) => PortActResult<Kind>;

type StagedAnswers = { readonly [Kind in PortActKind]?: StagedAnswer<Kind> };

const ANSWERS: StagedAnswers = {
  [ACT_KIND.TASKS_MARK_READ]: () => true,
  [ACT_KIND.AGENTS_LIST]: (_, stage) => ({
    agents: [agentSummary(heldOn(stage), holdsCall(stage))],
  }),
  [ACT_KIND.AGENTS_ANSWER_APPROVAL]: ({ approvalId, answer }) => ({
    approval: { id: approvalId, status: APPROVAL_STATUS_OF_ANSWER[answer] },
  }),
  [ACT_KIND.AGENTS_TRANSCRIPT]: (_, stage) => (longRun(stage) ? longRunHold() : voiceLiveHold()),
  [ACT_KIND.AGENTS_TRANSCRIPT_OLDER]: () => ({
    failure: AGENT_CALL_FAILURE.NOT_FOUND,
  }),
  [ACT_KIND.AGENTS_PICTURE]: () => longRunPicture(),
  [ACT_KIND.TASKS_MEDIA_COMMENT_COUNTS]: ({ ids }) => ({
    counts: Object.fromEntries(
      ids.map((id) => {
        const threads = MEMBER_SHOT_THREADS.filter((thread) => thread.media?.id === id);

        return [id, { open: threads.length, total: threads.length }];
      }),
    ),
  }),
  [ACT_KIND.PULL_REQUESTS_CHANGES]: () => CHANGES,
  [ACT_KIND.PULL_REQUESTS_EDIT_HISTORY]: ({ subject }) =>
    PICTURE_COMMENTS_EDITS.get(subject) ?? { edits: [] },
  [ACT_KIND.AGENTS_VIEWERS]: ({ agentId }) => ({
    agentId,
    viewers: [{ userId: FIXTURE_PERSON.CHARLES.userId, seenAt: STARTED_AT }],
  }),
  [ACT_KIND.AGENTS_PORTS]: () => ({
    running: true,
    ports: PICTURE_COMMENTS_PORTS.map(({ port }) => port),
    labels: PICTURE_COMMENTS_PORTS,
  }),
  [ACT_KIND.AGENTS_PORT_SHARED]: () => ({ shared: STAGED_SHARE.shared }),
  [ACT_KIND.AGENTS_PORT_SHARE]: ({ port }) => {
    const url = `https://sb-vespin-${port}.vercel.run`;
    STAGED_SHARE.shared = { port, url };

    return { url };
  },
  [ACT_KIND.AGENTS_PORT_UNSHARE]: () => {
    STAGED_SHARE.shared = null;

    return { shared: null };
  },
  [ACT_KIND.TASKS_TREE]: ({ path }) => listedAt(path, treeAt(path)),
};

export function agentOpenTask(profile: string): string | undefined {
  return isAgentScene(profile) ? TASK_ID : undefined;
}

export function agentTasksView(
  profile: string,
  open: ListedTasksView,
): ListedTasksView | undefined {
  const stage = AGENT_STAGES.get(profile);

  if (stage === undefined) return undefined;
  const agent = agentSummary(heldOn(stage), holdsCall(stage));
  const repositories = "view" in stage && stage.repositories === true;

  const pullRequest: TaskPullRequestLine = {
    number: PULL_REQUEST.number,
    title: PULL_REQUEST.title,
    state: PULL_REQUEST_STATE.OPEN,
    checks: CHECK_SUMMARY.PASSING,
    additions: PULL_REQUEST.additions,
    deletions: PULL_REQUEST.deletions,
    url: PULL_REQUEST.url,
    agentId: agent.id,
    queued: true,
  };

  return {
    ...open,
    taskAgents: (open.taskAgents ?? []).map((each) =>
      each.id === AGENT_ID ? { ...each, ...agent } : each,
    ),
    agentPullRequests: (open.agentPullRequests ?? []).map((each) =>
      each.agentId === AGENT_ID
        ? {
            ...each,
            pullRequest: { ...each.pullRequest, queued: true },
            pullRequests: [
              { ...each.pullRequest, queued: true },
              ...(repositories ? [HANDBOOK_PULL_REQUEST] : []),
            ],
          }
        : each,
    ),
    taskPullRequests: [
      ...(open.taskPullRequests ?? []).filter((each) => each.taskId !== TASK_ID),
      {
        taskId: TASK_ID,
        pullRequests: [
          pullRequest,
          ...(repositories ? [{ ...HANDBOOK_PULL_REQUEST, agentId: agent.id }] : []),
        ],
      },
    ],
  };
}

const AGENT_TAB: MainTab = agentTab(AGENT_ID);

export function agentColumnTab(profile: string): MainTab | undefined {
  return AGENT_STAGES.has(profile) ? AGENT_TAB : undefined;
}

const STAGED_PAGES = new WeakMap<AppPages, AppPages>();

function branchFolders(): readonly string[] {
  const folders = new Set([""]);

  for (const file of PICTURE_COMMENTS_FILES.keys()) {
    const segments = file.split("/").slice(0, -1);

    for (const [at] of segments.entries()) folders.add(segments.slice(0, at + 1).join("/"));
  }

  return [...folders];
}

function listedAt(path: string, entries: readonly TaskTreeEntry[]): TaskTreeAnswer {
  const place = { repository: REPOSITORY, branch: PULL_REQUEST.head };

  return { folder: { path, ...place, entries, truncated: false } };
}

function everyPath(): readonly TaskTreeEntry[] {
  return [
    ...branchFolders()
      .filter((folder) => folder !== "")
      .map((name) => ({ name, kind: TASK_TREE_ENTRY.FOLDER })),
    ...[...PICTURE_COMMENTS_FILES.keys()].map((name) => ({ name, kind: TASK_TREE_ENTRY.FILE })),
  ];
}

function heldFiles(): AppRepositoryFiles[string] {
  const at = (path: string, lines: readonly string[]) => ({
    rows: {
      text: {
        path,
        repository: REPOSITORY,
        branch: PULL_REQUEST.head,
        text: `${lines.join("\n")}\n`,
      },
      commit: PULL_REQUEST.headSha,
    },
  });

  const files = Object.fromEntries(
    [...PICTURE_COMMENTS_FILES].map(([path, lines]) => [path, at(path, lines)]),
  );

  return {
    [REPOSITORY]: {
      [AT_HEAD]: files,
      [PULL_REQUEST.headSha]: files,
      [PULL_REQUEST.baseSha]: files,
    },
  };
}

const BRANCH = {
  files: heldFiles(),
  folders: Object.fromEntries(
    branchFolders().map((path) => [path, { rows: listedAt(path, treeAt(path)) }]),
  ),
  paths: { rows: listedAt("", everyPath()) },
} as const;

function stagedBranch(state: AppStateSnapshot): Partial<AppStateSnapshot> {
  return {
    [LIVE_READ.REPOSITORY_FILE]: {
      ...state[LIVE_READ.REPOSITORY_FILE],
      [TASK_ID]: BRANCH.files,
      [LIVED_IN_WORKSPACE_ID]: BRANCH.files,
    },
    [LIVE_READ.REPOSITORY_FOLDER]: {
      ...state[LIVE_READ.REPOSITORY_FOLDER],
      [TASK_ID]: { [REPOSITORY]: BRANCH.folders },
    },
    [LIVE_READ.REPOSITORY_PATHS]: {
      ...state[LIVE_READ.REPOSITORY_PATHS],
      [TASK_ID]: { [REPOSITORY]: BRANCH.paths },
    },
  };
}

const STAGED_TRANSCRIPTS = new WeakMap<AppTranscripts, WeakMap<AppTranscript, AppTranscripts>>();

function stagedTranscripts(held: AppTranscripts, transcript: AppTranscript): AppTranscripts {
  let ofHeld = STAGED_TRANSCRIPTS.get(held);

  if (ofHeld === undefined) {
    ofHeld = new WeakMap();
    STAGED_TRANSCRIPTS.set(held, ofHeld);
  }

  let laid = ofHeld.get(transcript);

  if (laid === undefined) {
    laid = {
      ...held,
      [AGENT_ID]: { ...held[AGENT_ID], [OWN_TRANSCRIPT]: { rows: transcript } },
    };
    ofHeld.set(transcript, laid);
  }

  return laid;
}

const MACHINE_OWNERS = {
  DEAN: refOf("DEAN"),
  CHARLES: refOf("CHARLES"),
} as const;

const RUN_ON_MAC_HELD = {
  rows: {
    runOnMac: {
      on: true,
      owner: MACHINE_OWNERS.DEAN,
      machine: { id: "device-dean-mini", name: "Dean's Mac mini" },
    },
    machines: [
      {
        id: "device-dean-mini",
        name: "Dean's Mac mini",
        owner: MACHINE_OWNERS.DEAN,
        platform: DEVICE_PLATFORM.DARWIN,
        online: true,
      },
      {
        id: "device-dean-laptop",
        name: "Dean's MacBook Pro",
        owner: MACHINE_OWNERS.DEAN,
        platform: DEVICE_PLATFORM.DARWIN,
        online: false,
      },
      {
        id: "device-charles-laptop",
        name: "Charles's MacBook Pro",
        owner: MACHINE_OWNERS.CHARLES,
        platform: DEVICE_PLATFORM.DARWIN,
        online: true,
      },
      {
        id: "device-charles-studio",
        name: "Charles's Mac Studio",
        owner: MACHINE_OWNERS.CHARLES,
        platform: DEVICE_PLATFORM.DARWIN,
        online: false,
      },
    ],
  },
} as const;

const STAGED_RUN_ON_MAC = new WeakMap<AppWorkspaceTools, AppWorkspaceTools>();

function stagedRunOnMac(held: AppWorkspaceTools): AppWorkspaceTools {
  let laid = STAGED_RUN_ON_MAC.get(held);

  if (laid === undefined) {
    laid = { ...held, [AGENT_ID]: RUN_ON_MAC_HELD };
    STAGED_RUN_ON_MAC.set(held, laid);
  }

  return laid;
}

function stagedPart<Read>(
  rows: Read,
  { repository, number }: NumberedAddress = { repository: REPOSITORY, number: PULL_REQUEST.number },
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
      const ofWorkspace = held[workspaceId];

      laid = {
        ...held,
        [workspaceId]: {
          ...ofWorkspace,
          [repository]: { ...ofWorkspace?.[repository], [String(number)]: { rows } },
        },
      };
      ofHeld.set(workspaceId, laid);
    }

    return laid;
  };
}

const STAGED_PUBLISHED = new WeakMap<
  AppHeldById<AgentPullRequestAnswerView>,
  AppHeldById<AgentPullRequestAnswerView>
>();

function stagedPublished(
  held: AppHeldById<AgentPullRequestAnswerView>,
): AppHeldById<AgentPullRequestAnswerView> {
  let laid = STAGED_PUBLISHED.get(held);

  if (laid === undefined) {
    laid = { ...held, [AGENT_ID]: { rows: PUBLISHED } };
    STAGED_PUBLISHED.set(held, laid);
  }

  return laid;
}

const HANDBOOK_ADDRESS = { repository: HANDBOOK, number: HANDBOOK_PULL_REQUEST.number };

const stagedHandbookChanges = stagedPart<RepositoryChangesAnswerView>(
  {
    pullRequest: {
      repository: HANDBOOK,
      url: HANDBOOK_PULL_REQUEST.url,
      headSha: HANDBOOK_HEAD_SHA,
      files: HANDBOOK_FILES,
      truncated: false,
    },
  },
  HANDBOOK_ADDRESS,
);

const stagedHandbookConversation = stagedPart<RepositoryOverviewConversationAnswerView>(
  { pullRequest: { reviewers: [], conversation: [], earlier: 0 } },
  HANDBOOK_ADDRESS,
);

const stagedHandbookViewed = stagedPart<RepositoryPullRequestViewedAnswerView>(
  { outcome: PULL_REQUEST_WRITE_OUTCOME.DONE, files: [] },
  HANDBOOK_ADDRESS,
);

const STAGED_PARTS = {
  [LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES]: stagedPart<RepositoryChangesAnswerView>(CHANGES),
  [LIVE_READ.REPOSITORY_PULL_REQUEST]:
    stagedPart<RepositoryOverviewPullRequestAnswerView>(PICTURE_COMMENTS_OVERVIEW),
  [LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS]:
    stagedPart<RepositoryOverviewChecksAnswerView>(PICTURE_COMMENTS_CHECKS),
  [LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION]:
    stagedPart<RepositoryOverviewConversationAnswerView>(PICTURE_COMMENTS_CONVERSATION),
  [LIVE_READ.REPOSITORY_PULL_REQUEST_PUBLISHED]:
    stagedPart<RepositoryPullRequestAnswerView>(PUBLISHED),
  [LIVE_READ.REPOSITORY_REVIEW_OPTIONS]: stagedPart<RepositoryReviewOptionsAnswerView>({
    labels: PICTURE_COMMENTS_OVERVIEW.pullRequest.labels,
    users: [DEAN, CHARLES],
    teams: [],
  }),
  [LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED]: stagedPart<RepositoryPullRequestViewedAnswerView>({
    outcome: PULL_REQUEST_WRITE_OUTCOME.DONE,
    files: [{ path: PICTURE_COMMENTS_PATH.WIRE, state: FILE_VIEWED_STATE.VIEWED }],
  }),
  [LIVE_READ.REPOSITORY_PULL_REQUEST_CHAPTERS]:
    stagedPart<PullRequestChaptersAnswer>(PICTURE_COMMENTS_CHAPTERS),
};

const STAGED_SETUPS = new WeakMap<AppSandboxSetups, AppSandboxSetups>();

function stagedSetup(held: AppSandboxSetups): AppSandboxSetups {
  let laid = STAGED_SETUPS.get(held);

  if (laid === undefined) {
    laid = { ...held, [LIVED_IN_WORKSPACE_ID]: { rows: PICTURE_COMMENTS_SANDBOX_SETUP } };
    STAGED_SETUPS.set(held, laid);
  }

  return laid;
}

export function agentAppState(state: AppStateSnapshot): AppStateSnapshot {
  const stage = AGENT_STAGES.get(state.run.profile);

  if (stage === undefined) return state;
  const held = state[LIVE_READ.PAGES];
  let staged = STAGED_PAGES.get(held);

  if (staged === undefined) {
    const { html: _html, ...pageLine } = FIXTURE_PAGE;
    const { html: _managerHtml, ...managerLine } = FIXTURE_MANAGER_PAGE;
    staged = {
      ...held,
      [PAGE_OWNER.TASK]: { ...held[PAGE_OWNER.TASK], [TASK_ID]: { rows: [pageLine] } },
      [PAGE_OWNER.AGENT]: {
        ...held[PAGE_OWNER.AGENT],
        [FIXTURE_IDS.MANAGER]: { rows: [managerLine] },
      },
    };
    STAGED_PAGES.set(held, staged);
  }

  return {
    ...state,
    ...stagedBranch(state),
    [LIVE_READ.PAGES]: staged,
    ...("browser" in stage
      ? { [LIVE_READ.BROWSER_TABS]: stagedBrowserTabs(state[LIVE_READ.BROWSER_TABS]) }
      : undefined),
    [LIVE_READ.DESCRIPTION_COMMENTS]: stagedComments(state[LIVE_READ.DESCRIPTION_COMMENTS]),
    [LIVE_READ.TRANSCRIPT]: stagedTranscripts(state[LIVE_READ.TRANSCRIPT], stagedTranscript(stage)),
    [LIVE_READ.WORKSPACE_TOOLS]: stagedRunOnMac(state[LIVE_READ.WORKSPACE_TOOLS]),
    [LIVE_READ.WORKSPACE_SANDBOX_SETUP]: stagedSetup(state[LIVE_READ.WORKSPACE_SANDBOX_SETUP]),
    [LIVE_READ.PULL_REQUEST_PUBLISHED]: stagedPublished(state[LIVE_READ.PULL_REQUEST_PUBLISHED]),
    [LIVE_READ.REPOSITORY_PULL_REQUEST]: STAGED_PARTS[LIVE_READ.REPOSITORY_PULL_REQUEST](
      state[LIVE_READ.REPOSITORY_PULL_REQUEST],
      LIVED_IN_WORKSPACE_ID,
    ),
    [LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS]: STAGED_PARTS[
      LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS
    ](state[LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS], LIVED_IN_WORKSPACE_ID),
    [LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION]: STAGED_PARTS[
      LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION
    ](
      stagedHandbookConversation(
        state[LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION],
        LIVED_IN_WORKSPACE_ID,
      ),
      LIVED_IN_WORKSPACE_ID,
    ),
    [LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES]: STAGED_PARTS[
      LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES
    ](
      stagedHandbookChanges(
        state[LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES],
        LIVED_IN_WORKSPACE_ID,
      ),
      LIVED_IN_WORKSPACE_ID,
    ),
    [LIVE_READ.REPOSITORY_PULL_REQUEST_PUBLISHED]: STAGED_PARTS[
      LIVE_READ.REPOSITORY_PULL_REQUEST_PUBLISHED
    ](state[LIVE_READ.REPOSITORY_PULL_REQUEST_PUBLISHED], LIVED_IN_WORKSPACE_ID),
    [LIVE_READ.REPOSITORY_REVIEW_OPTIONS]: STAGED_PARTS[LIVE_READ.REPOSITORY_REVIEW_OPTIONS](
      state[LIVE_READ.REPOSITORY_REVIEW_OPTIONS],
      LIVED_IN_WORKSPACE_ID,
    ),
    [LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED]: STAGED_PARTS[
      LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED
    ](
      stagedHandbookViewed(state[LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED], LIVED_IN_WORKSPACE_ID),
      LIVED_IN_WORKSPACE_ID,
    ),
    [LIVE_READ.REPOSITORY_PULL_REQUEST_CHAPTERS]: STAGED_PARTS[
      LIVE_READ.REPOSITORY_PULL_REQUEST_CHAPTERS
    ](state[LIVE_READ.REPOSITORY_PULL_REQUEST_CHAPTERS], LIVED_IN_WORKSPACE_ID),
  };
}

export function agentSidePanel(
  profile: string,
  panel: SidePanelState,
): StagedSidePanel | undefined {
  const stage = AGENT_STAGES.get(profile);

  if (stage === undefined) return undefined;

  if (voiceStage(stage) !== undefined) return { ...panel, open: false, tab: undefined };

  if ("view" in stage) {
    const address = { repository: REPOSITORY, number: PULL_REQUEST.number };
    const pullRequest = changesTab(address);

    return {
      ...panel,
      tasks: { [TASK_ID]: { opened: [], closed: [], changes: [pullRequest] } },
      tab: pullRequest,
      pullRequestViews: withPullRequest(NO_PULL_REQUESTS_KEPT, address, stage.view),
    };
  }

  if ("file" in stage) {
    return {
      ...panel,
      tab: fileTab(stage.file),
      files: [{ path: stage.file, range: undefined, opened: 1, browsedOn: TASK_ID }],
    };
  }

  if ("page" in stage) {
    const page = pageTab(stage.page);

    const placed =
      stage.place === undefined ? page : { ...page, place: stage.place, shownOn: TASK_ID };

    return { ...panel, tab: page, pages: [placed] };
  }

  return {
    ...panel,
    tab: cloudBrowserTab(stage.browser.id),
    openedCloudBrowsers: [stage.browser.id],
  };
}

function asksElsewhere(payload: PortActPayload<PortActKind>, stage: AgentStage): boolean {
  if (!Predicate.isObject(payload)) return false;

  return (
    ("agentId" in payload && payload.agentId !== AGENT_ID) ||
    ("taskId" in payload && payload.taskId !== TASK_ID) ||
    ("repository" in payload && payload.repository !== REPOSITORY) ||
    ("number" in payload && payload.number !== PULL_REQUEST.number) ||
    ("pictureId" in payload && !longRun(stage) && payload.pictureId !== MEMBER_SHOT_ID)
  );
}

export function agentActAnswer(
  profile: string,
  kind: PortActKind,
  payload: PortActPayload<PortActKind>,
): { readonly answer: PortActResult<PortActKind> } | undefined {
  const stage = AGENT_STAGES.get(profile);

  if (stage === undefined) return undefined;

  if (asksElsewhere(payload, stage)) return undefined;

  if (kind === ACT_KIND.AGENTS_TRANSCRIPT && !heldOn(stage)) return undefined;
  // SAFETY: the table is keyed by kind, each answer taking that kind's payload and answering its result.
  const answer = ANSWERS[kind] as StagedAnswer<PortActKind> | undefined;

  return answer === undefined ? undefined : { answer: answer(payload, stage) };
}
