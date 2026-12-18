import { LIVED_IN_PEOPLE, refOf } from "@repo/demo/people";
import {
  AGENT_PERMISSION_MODE,
  type AgentPendingApproval,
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
  type AgentSummary,
  type AgentTranscriptMessage,
  CHANGED_FILE_STATUS,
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
import { KEPT_IMAGE_PROVIDER_KEY } from "@repo/features/conversation-picture-wire";
import {
  DESCRIPTION_COMMENT_ACTOR,
  DESCRIPTION_COMMENT_ENTRY,
  DESCRIPTION_COMMENT_SCOPE,
  DESCRIPTION_COMMENT_STATUS,
  type DescriptionCommentThread,
} from "@repo/features/description-comment-wire";
import { DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { PAGE_OWNER, type PagePlace } from "@repo/features/page-wire";
import { CHAPTER_KIND, CHAPTER_RISK, LINE_REF_SIDE } from "@repo/features/pull-request-chapters";
import {
  PULL_REQUEST_CHAPTERS_STATE,
  type PullRequestChaptersAnswer,
} from "@repo/features/pull-request-chapters-wire";
import type {
  RepositoryEditHistoryAnswerView,
  RepositoryOverviewChecksAnswerView,
  RepositoryOverviewConversationAnswerView,
  RepositoryOverviewPullRequestAnswerView,
  RepositoryPullRequestAnswerView,
  RepositoryPullRequestViewedAnswerView,
  RepositoryReviewOptionsAnswerView,
} from "@repo/features/pull-request-view";
import {
  FILE_VIEWED_STATE,
  MERGE_METHOD,
  PULL_REQUEST_WRITE_OUTCOME,
} from "@repo/features/pull-request-write-wire";
import {
  TASK_TREE_ENTRY,
  type TaskPullRequestLine,
  type TaskSummary,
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
import { loopbackVoiceOpen } from "./agent-call-fixture.js";
import { longRunHold, longRunPicture, longRunTranscript } from "./agent-long-run-fixture.js";
import { voiceLiveHold, voiceLiveTranscript, voiceTranscript } from "./agent-voice-fixture.js";
import { NO_PULL_REQUESTS_KEPT, withPullRequest } from "./by-pull-request.js";
import { FIXTURE_PERSON } from "./settings-fixture.js";
import { STAGED_BROWSER_PAGE } from "./staged-browser-live.js";
import { MAIN_TAB, PULL_REQUEST_VIEW, type PullRequestView } from "./task-tab-model.js";
import type { MainTab } from "./use-main-tabs.js";
import type { SidePanelState, StagedSidePanel } from "./use-side-panel.js";

const REPOSITORY = "ReviewStage/vespin";

export const FIXTURE_AGENT_ID = FIXTURE_IDS.AGENT;

const TURN_ID = "5d9f3b7c-2e4a-4f6b-8c8d-3e5f7a9b1c2d";

const STARTED_AT = Date.parse("2026-10-07T16:42:00Z");
const MINUTE = 60_000;

const PULL_REQUEST = {
  number: 214,
  title: "feat(members): invite a teammate by email",
  url: `https://github.com/${REPOSITORY}/pull/214`,
  head: "agent/teammate-invitations",
  base: "main",
  headSha: "3f9a1c7e5b2d4f6a8c0e1b3d5f7a9c1e3b5d7f9a",
  baseSha: "8b2d4f6a0c1e3b5d7f9a1c3e5b7d9f1a3c5e7b9d",
} as const;

const DEAN: GitHubPerson = { login: LIVED_IN_PEOPLE.DEAN.githubLogin, bot: false };
const CHARLES: GitHubPerson = { login: LIVED_IN_PEOPLE.CHARLES.githubLogin, bot: false };
const REVIEW_BOT: GitHubPerson = { login: "review-bot[bot]", bot: true };
const STATUS_BOT: GitHubPerson = { login: "status-bot[bot]", bot: true };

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
  '    throw new InviteError("no-longer-valid");',
  "  }",
  '  return db.memberships.update(invite.id, { state: "active" });',
  "}",
];

const INVITE_TEST_LINES: readonly string[] = [
  'import { expect, it } from "vitest";',
  'import { acceptInvite, inviteMember } from "./invite.js";',
  "",
  'it("accepts an invite once", async () => {',
  '  const invite = await inviteMember("workspace-1", "charles@example.com");',
  "  await acceptInvite(invite.token);",
  '  await expect(acceptInvite(invite.token)).rejects.toThrow("no-longer-valid");',
  "});",
];

const MEMBERSHIPS_LINES: readonly string[] = [
  'import { pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";',
  "",
  'export const memberships = pgTable("memberships", {',
  '  id: uuid("id").primaryKey().defaultRandom(),',
  '  workspaceId: uuid("workspace_id").notNull(),',
  '  userId: uuid("user_id"),',
  '  email: text("email"),',
  '  state: text("state", { enum: ["pending", "active"] }).notNull().default("active"),',
  '  role: text("role").notNull(),',
  '  createdAt: timestamp("created_at").notNull().defaultNow(),',
  "});",
];

const REMOVE_LINES: readonly string[] = [
  'import { db } from "../db.js";',
  'import { MemberError } from "./errors.js";',
  "",
  "/**",
  " * Removes a member from a workspace, a pending invite among them.",
  " */",
  "export async function removeMember(workspaceId: string, userId: string) {",
  "  const membership = await db.memberships.find(workspaceId, userId);",
  '  if (!membership) throw new MemberError("not-a-member");',
  "  // A pending invite is a membership too, so withdrawing one is a removal.",
  "  await db.memberships.delete(membership.id);",
  "  return membership;",
  "}",
];

const PACKAGE_LINES: readonly string[] = [
  "{",
  '  "name": "relay",',
  '  "private": true,',
  '  "type": "module",',
  '  "scripts": { "test": "vitest run" }',
  "}",
];

const FILES: ReadonlyMap<string, readonly string[]> = new Map([
  ["package.json", PACKAGE_LINES],
  ["src/db/schema/memberships.ts", MEMBERSHIPS_LINES],
  ["src/members/invite.test.ts", INVITE_TEST_LINES],
  ["src/members/invite.ts", INVITE_LINES],
  ["src/members/remove.ts", REMOVE_LINES],
]);

function addedPatch(lines: readonly string[]): string {
  return [`@@ -0,0 +1,${lines.length} @@`, ...lines.map((line) => `+${line}`)].join("\n");
}

function changedFile(
  path: string,
  status: AgentChangedFile["status"],
  patch: string,
): AgentChangedFile {
  const lines = patch.split("\n").slice(1);

  return {
    path,
    previousPath: null,
    status,
    additions: lines.filter((line) => line.startsWith("+")).length,
    deletions: lines.filter((line) => line.startsWith("-")).length,
    patch,
    omitted: null,
  };
}

const CHANGED_FILES: readonly AgentChangedFile[] = [
  changedFile(
    "src/db/schema/memberships.ts",
    CHANGED_FILE_STATUS.MODIFIED,
    [
      '@@ -4,6 +4,8 @@ export const memberships = pgTable("memberships", {',
      '   id: uuid("id").primaryKey().defaultRandom(),',
      '   workspaceId: uuid("workspace_id").notNull(),',
      '-  userId: uuid("user_id").notNull(),',
      '+  userId: uuid("user_id"),',
      '+  email: text("email"),',
      '+  state: text("state", { enum: ["pending", "active"] }).notNull().default("active"),',
      '   role: text("role").notNull(),',
      '   createdAt: timestamp("created_at").notNull().defaultNow(),',
      " });",
    ].join("\n"),
  ),
  changedFile("src/members/invite.ts", CHANGED_FILE_STATUS.ADDED, addedPatch(INVITE_LINES)),
  changedFile(
    "src/members/invite.test.ts",
    CHANGED_FILE_STATUS.ADDED,
    addedPatch(INVITE_TEST_LINES),
  ),
  changedFile(
    "src/members/remove.ts",
    CHANGED_FILE_STATUS.MODIFIED,
    [
      "@@ -8,5 +8,6 @@ export async function removeMember(workspaceId: string, userId: string) {",
      "   const membership = await db.memberships.find(workspaceId, userId);",
      '   if (!membership) throw new MemberError("not-a-member");',
      "-  await db.memberships.delete(membership.id);",
      "+  // A pending invite is a membership too, so withdrawing one is a removal.",
      "+  await db.memberships.delete(membership.id);",
      "   return membership;",
      " }",
    ].join("\n"),
  ),
];

const ADDITIONS = CHANGED_FILES.reduce((sum, file) => sum + file.additions, 0);
const DELETIONS = CHANGED_FILES.reduce((sum, file) => sum + file.deletions, 0);

const HELD_CALL: AgentPendingApproval = {
  id: "5b7d9f1a-3c5e-4a7c-9e1b-3d5f7a9c1e3b",
  toolUseId: "fixture-approval-members-test",
  toolName: "Bash",
  title: "Run pnpm test src/members",
  description: "Run the members tests",
  input: { command: "pnpm test src/members", description: "Run the members tests" },
  askedAt: STARTED_AT + 23 * MINUTE,
  commandPrefix: ["pnpm", "test"],
};

function agentSummary(taskId: string, running = false, held = false): AgentSummary {
  const summary: AgentSummary = {
    id: FIXTURE_AGENT_ID,
    taskId: taskId,
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    title: "Add teammate invitations",
    createdAt: STARTED_AT,
    status: running ? AGENT_STATUS.RUNNING : AGENT_STATUS.COMPLETED,
    turnId: TURN_ID,
    runStartedAt: STARTED_AT,
    brief: AGENT_BRIEF.PROMPT,
    sandboxVcpus: 2,
  };

  return held
    ? {
        ...summary,
        status: AGENT_STATUS.RUNNING,
        runtime: AGENT_RUNTIME.CLAUDE_CODE,
        permissionMode: AGENT_PERMISSION_MODE.ASK,
        pendingApprovals: [HELD_CALL],
      }
    : summary;
}

function toolPart(tool: string, callId: string, input: WireRecord, output: WireRecord) {
  return { type: `tool-${tool}`, toolCallId: callId, state: "output-available", input, output };
}

const ASK: AgentTranscriptMessage = {
  id: "fixture-agent-ask",
  role: MESSAGE_ROLE.USER,
  parts: [
    {
      type: "text",
      text: "Build teammate invitations from the description: a member invites by email, and the link joins the workspace.",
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
      text: "I'll model an invite as a pending membership, as the description settled, so removal covers both.",
    },
    {
      type: "tool-read_file",
      toolCallId: "fixture-read-invite",
      state: "output-error",
      input: { filePath: "src/members/invite.ts" },
      errorText: "ENOENT: no such file or directory, open 'src/members/invite.ts'",
    },
    {
      type: "tool-write_todos",
      toolCallId: "fixture-todos",
      state: "output-error",
      input: {
        todos: [
          { content: "Model an invite as a pending membership", status: "in_progress" },
          { content: "Expire a link after seven days", status: "pending" },
        ],
      },
      errorText: "A to-do list holds at most 40 items.",
    },
    {
      type: "tool-delegate",
      toolCallId: "fixture-delegate",
      state: "output-error",
      input: { task: "List every caller of removeMember in the repository." },
      errorText: "The worker could not start: its sandbox ran out of disk space.",
    },
    toolPart(
      "read_file",
      "fixture-read",
      { filePath: "src/db/schema/memberships.ts" },
      { content: "export const memberships = pgTable(…)" },
    ),
    toolPart(
      "apply_patch",
      "fixture-patch",
      {
        patchText:
          "*** Begin Patch\n*** Add File: src/members/invite.ts\n+export const INVITE_TTL_DAYS = 7;\n+export function inviteByEmail(email: string) {\n+  return pending(email, INVITE_TTL_DAYS);\n+}\n*** End Patch",
      },
      { output: "Done." },
    ),
    toolPart(
      "bash",
      "fixture-test",
      { command: "pnpm test src/members", description: "Run the members tests" },
      {
        stdout: " ✓ src/members/invite.test.ts (1 test)\n\n Tests  1 passed",
        stderr: "",
        exitCode: 0,
      },
    ),
    toolPart(
      "open_pull_request",
      "fixture-open",
      { title: PULL_REQUEST.title, head: PULL_REQUEST.head },
      { number: PULL_REQUEST.number, url: PULL_REQUEST.url },
    ),
    {
      type: "text",
      text: `Opened #${PULL_REQUEST.number}. An invite expires after seven days, and a used or withdrawn link reads "This invite is no longer valid".`,
    },
  ],
  startedAt: STARTED_AT,
  finishedAt: STARTED_AT + 6 * MINUTE,
  changedFiles: {
    total: 5,
    additions: 33,
    deletions: 3,
  },
};

const REVIEW_URL = `${PULL_REQUEST.url}#pullrequestreview-2001`;

const REVIEW_WORDS =
  "The members list shows invited addresses as **members**. Skip a pending membership there and in the access check.";

const REVIEW_COMMENTS = [
  {
    path: "src/members/list.ts",
    line: 14,
    url: `${PULL_REQUEST.url}#discussion_r3001`,
    body: "This reads every membership, pending ones included.",
  },
  {
    path: "src/workspaces/access.ts",
    line: 31,
    url: `${PULL_REQUEST.url}#discussion_r3002`,
    body: "Same here: a pending membership grants access.",
  },
  {
    path: "src/members/invite.ts",
    line: 52,
    url: `${PULL_REQUEST.url}#discussion_r3003`,
    body: "Nit: `acceptedAt` could be set in the same update.",
  },
  {
    path: "src/members/invite.test.ts",
    line: 8,
    url: `${PULL_REQUEST.url}#discussion_r3004`,
    body: "A test for a pending member being skipped?",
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

const MEMBER_SHOT_ID = "fixture-picture-expired-page";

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
        words: "The button here should say when the new link expires.",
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

const DIGEST_AGENT = {
  id: "6fc08203-4b7d-4e95-90bd-7c8d9eafb0c6",
  title: "Send the weekly digest",
};

const DIGEST_MESSAGE_ID = "fixture-digest-message-line";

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
        { filePath: "src/members/list.ts" },
        { content: "export async function listMembers(…)" },
      ),
      toolPart(
        "apply_patch",
        "fixture-pending-patch",
        {
          patchText:
            '*** Begin Patch\n*** Update File: src/members/list.ts\n@@\n-  return rows;\n+  return rows.filter((row) => row.state !== "pending");\n*** Update File: src/workspaces/access.ts\n@@\n-  if (membership === undefined) return false;\n+  if (membership === undefined || membership.state === "pending") return false;\n*** End Patch',
        },
        { output: "Done." },
      ),
      {
        type: "text",
        text: "Listing members and checking access both skip a pending membership now, so an invited address reads as a member only once it joins.",
      },
    ],
  }),
  ...followUp({
    id: "fixture-agent-race",
    at: STARTED_AT + 20 * MINUTE,
    ask: 'Thread message on "Invite links" (key invite-links):\n\nWhat happens if two people open the same link at once?',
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
        text: "Both would read the invite before either marked it accepted, so both would join. I'll mark it accepted in the same update that checks `acceptedAt`, so only one of them wins.",
      },
      toolPart(
        "read_web_page",
        "fixture-race-docs",
        { url: "https://www.postgresql.org/docs/current/sql-update.html" },
        {
          text: "UPDATE changes the values of the specified columns in all rows that satisfy the condition.",
        },
      ),
      toolPart(
        "apply_patch",
        "fixture-race-patch",
        {
          patchText:
            "*** Begin Patch\n*** Update File: src/members/invite.ts\n@@\n-  return pending(email, INVITE_TTL_DAYS);\n+  const link = pending(email, INVITE_TTL_DAYS);\n+  return { ...link, acceptedAt: null };\n*** End Patch",
        },
        { output: "Done." },
      ),
      toolPart(
        "bash",
        "fixture-race-test",
        { command: "pnpm test src/members", description: "Run the members tests" },
        {
          stdout: " ✓ src/members/invite.test.ts (2 tests)\n\n Tests  2 passed",
          stderr: "",
          exitCode: 0,
        },
      ),
      {
        type: "text",
        text: "A second accept of the same link now reads as no longer valid, and a test opens one link twice at once. Postgres takes a row's lock for the update, as https://www.postgresql.org/docs/current/sql-update.html says.",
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
          patchText:
            "*** Begin Patch\n*** Update File: src/pages/invite.tsx\n@@\n-  return pending(email, INVITE_TTL_DAYS);\n+  const link = pending(email, INVITE_TTL_DAYS);\n+  return { ...link, acceptedAt: null };\n*** End Patch",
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
          `Pushed to #${PULL_REQUEST.number}. The expired page's button reads "Ask for a new invite". Two things came up while I was in there:\n\n` +
          `- The invite email is only written to the log, never sent.\n` +
          `- The digest still counts a pending invite as a member.`,
      },
      toolPart(
        "message_agent",
        "fixture-digest-message",
        {
          agentId: DIGEST_AGENT.id,
          text: "A pending invite is a `memberships` row with `state = pending`; count only `state = active` as members.",
        },
        {
          status: "accepted",
          messageId: DIGEST_MESSAGE_ID,
          agent: { ...DIGEST_AGENT, onYourTask: false },
        },
      ),
    ],
  }),
  {
    id: "fixture-agent-member-shot",
    role: MESSAGE_ROLE.USER,
    parts: [
      { type: "text", text: "This is the expired page I see on my laptop." },
      {
        type: "file",
        mediaType: "image/png",
        filename: "expired-page.png",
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
    title: "Add teammate invitations",
    caughtUp: true,
    reactions: [
      {
        messageId: DIGEST_MESSAGE_ID,
        kind: "thumbsup",
        emoji: "👍",
        agentId: DIGEST_AGENT.id,
        name: DIGEST_AGENT.title,
        model: "anthropic/claude-opus-5.5",
      },
    ],
  },
  pages: 1,
};

const LONG_TRANSCRIPT: AppTranscript = { ...TRANSCRIPT, messages: LONG_MESSAGES };

const BROWSER_ASKED_AT = STARTED_AT + 40 * MINUTE;

const BROWSER_TRANSCRIPT: AppTranscript = {
  ...TRANSCRIPT,
  messages: followUp({
    id: "fixture-agent-browser",
    at: BROWSER_ASKED_AT,
    ask: `Send an invite to ${STAGED_BROWSER_PAGE.INVITED}, then check that its link joins Stage.`,
    parts: [
      toolPart(
        "bash",
        "fixture-browser-invite",
        {
          command: `pnpm tsx scripts/send-invite.ts ${STAGED_BROWSER_PAGE.INVITED}`,
          description: "Send a test invite",
        },
        { stdout: `Sent inv_7Kq2mWx9 to ${STAGED_BROWSER_PAGE.INVITED}`, stderr: "", exitCode: 0 },
      ),
      {
        type: "text",
        text: `The invite went out, and its link opens the sign-in page in my browser. Accepting needs a signed-in account. Take control of the **${STAGED_BROWSER_PAGE.TITLE}** tab, sign in as ${STAGED_BROWSER_PAGE.INVITED}, then hand it back and I'll accept the invite.`,
      },
    ],
  }),
};

const BROWSER_TAB: AgentBrowserTab = {
  id: "9c1e4b7a-2d3f-4a5b-8c6d-7e8f9a0b1c2d",
  agentId: FIXTURE_AGENT_ID,
  address: STAGED_BROWSER_PAGE.ADDRESS,
  title: STAGED_BROWSER_PAGE.TITLE,
  openedBy: { kind: AGENT_BROWSER_TAB_OPENER.AGENT },
  driver: null,
  createdAt: BROWSER_ASKED_AT + MINUTE,
  lastActedAt: BROWSER_ASKED_AT + MINUTE,
};

const STAGED_BROWSER_TABS = new WeakMap<AppBrowserTabs, AppBrowserTabs>();

function stagedBrowserTabs(held: AppBrowserTabs, taskId: string): AppBrowserTabs {
  let laid = STAGED_BROWSER_TABS.get(held);

  if (laid === undefined) {
    laid = {
      ...held,
      [BROWSER_TABS_PLACE.TASK]: {
        ...held[BROWSER_TABS_PLACE.TASK],
        [taskId]: { rows: [BROWSER_TAB] },
      },
    };
    STAGED_BROWSER_TABS.set(held, laid);
  }

  return laid;
}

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
  diffHunk: addedPatch(INVITE_LINES.slice(0, 15)),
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

const PUBLISHED: AgentPullRequestAnswerView = {
  repository: REPOSITORY,
  branch: PULL_REQUEST.head,
  pullRequest: {
    number: PULL_REQUEST.number,
    title: PULL_REQUEST.title,
    url: PULL_REQUEST.url,
    state: PULL_REQUEST_STATE.OPEN,
    checks: CHECK_SUMMARY.PASSING,
    additions: ADDITIONS,
    deletions: DELETIONS,
    changedFiles: CHANGED_FILES.length,
    queued: true,
  },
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

const STATUS_COMMENT = {
  body: [
    "> [!IMPORTANT]",
    "> ## Review skipped",
    ">",
    "> Auto reviews are off for branches other than the default branch.",
    ">",
    "> To review this one anyway, tick the box below or comment `@relay-status review`.",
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
    '<p dir="auto">To review this one anyway, tick the box below or comment <code class="notranslate">@relay-status review</code>.</p>',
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

const OVERVIEW_CONVERSATION = {
  pullRequest: {
    descriptionSubject: "PR_fixture",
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
        html: "<p>One note on the expiry check; the rest reads well.</p>",
        body: "One note on the expiry check; the rest reads well.",
        at: STARTED_AT + 9 * MINUTE,
        url: `${PULL_REQUEST.url}#pullrequestreview-1`,
        threads: [EXPIRY_THREAD],
      },
      {
        kind: CONVERSATION_ENTRY.COMMENT,
        by: STATUS_BOT,
        ...STATUS_COMMENT,
        at: STARTED_AT + 10 * MINUTE,
        url: `${PULL_REQUEST.url}#issuecomment-4`,
        subject: "IC_status",
      },
      {
        kind: CONVERSATION_ENTRY.REVIEW,
        by: CHARLES,
        state: REVIEW_STATE.APPROVED,
        html: "<p>Reusing memberships keeps removal simple. Ship it.</p>",
        body: "Reusing memberships keeps removal simple. Ship it.",
        at: STARTED_AT + 21 * MINUTE,
        url: `${PULL_REQUEST.url}#pullrequestreview-2`,
        subject: "PRR_grace",
        editedAt: STARTED_AT + 24 * MINUTE,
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

const DESCRIPTION_SUMMARY =
  "## Summary\n\nA member invites a teammate by email; the link joins the workspace.";

const DESCRIPTION_TESTING =
  "## Testing\n\n- [x] An invite is accepted once\n- [x] A link past seven days reads as no longer valid";

const EDIT_HISTORY: ReadonlyMap<string, RepositoryEditHistoryAnswerView> = new Map([
  [
    "PR_fixture",
    {
      edits: [
        {
          text: `${DESCRIPTION_SUMMARY} An invite is a \`memberships\` row with \`state = pending\`, so removing a member covers invites too.\n\n${DESCRIPTION_TESTING}`,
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
          text: `${DESCRIPTION_SUMMARY}\n\n## Testing\n\n- [ ] An invite is accepted once`,
          at: STARTED_AT + 6 * MINUTE,
          by: DEAN.login,
        },
      ],
    },
  ],
  [
    "PRR_grace",
    {
      edits: [
        {
          text: "Reusing memberships keeps removal simple. Ship it.",
          at: STARTED_AT + 24 * MINUTE,
          by: CHARLES.login,
        },
        {
          text: "Reusing memberships keeps removal simple.",
          at: STARTED_AT + 21 * MINUTE,
          by: CHARLES.login,
        },
      ],
    },
  ],
]);

const CHANGES = {
  pullRequest: {
    url: PULL_REQUEST.url,
    headSha: PULL_REQUEST.headSha,
    baseSha: PULL_REQUEST.baseSha,
    files: CHANGED_FILES,
    truncated: false,
    author: DEAN,
    writtenAs: AGENT_AUTHOR.DEVELOPER,
    reviewers: OVERVIEW_CONVERSATION.pullRequest.reviewers,
  },
};

const CHAPTERS = {
  pullRequest: {
    number: PULL_REQUEST.number,
    generatable: true,
    chapters: {
      status: PULL_REQUEST_CHAPTERS_STATE.READY,
      headSha: PULL_REQUEST.headSha,
      baseSha: PULL_REQUEST.baseSha,
      model: "anthropic/claude-sonnet-5.5",
      chapters: [
        {
          kind: CHAPTER_KIND.STORY,
          title: "An invite is a pending membership",
          summary:
            "Memberships gain an email and a state, so an invite needs no table of its own and removal covers it.",
          hunkRefs: [
            { path: "src/db/schema/memberships.ts", oldStart: 4 },
            { path: "src/members/remove.ts", oldStart: 8 },
          ],
          keyChanges: [
            {
              content: "Existing rows default to active, so nothing is backfilled.",
              lineRefs: [
                {
                  path: "src/db/schema/memberships.ts",
                  side: LINE_REF_SIDE.ADDITIONS,
                  startLine: 7,
                  endLine: 8,
                },
              ],
            },
          ],
          risk: CHAPTER_RISK.MEDIUM,
          riskReasons: ["userId becomes nullable, which every reader of memberships must allow."],
        },
        {
          kind: CHAPTER_KIND.STORY,
          title: "Sending and accepting an invite",
          summary:
            "inviteMember adds a pending membership and mails its link; acceptInvite activates it once, within seven days.",
          hunkRefs: [
            { path: "src/members/invite.ts", oldStart: 0 },
            { path: "src/members/invite.test.ts", oldStart: 0 },
          ],
          keyChanges: [
            {
              content: "A used or expired link is refused as no longer valid.",
              lineRefs: [
                {
                  path: "src/members/invite.ts",
                  side: LINE_REF_SIDE.ADDITIONS,
                  startLine: 15,
                  endLine: 17,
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

function treeAt(path: string): readonly TaskTreeEntry[] {
  const prefix = path === "" ? "" : `${path}/`;
  const entries = new Map<string, TaskTreeEntry>();

  for (const file of FILES.keys()) {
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

const OPENED_FILE = "src/members/invite.ts";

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
    }
  | { readonly file: string }
  | { readonly page: string; readonly place?: PagePlace }
  | { readonly browser: AgentBrowserTab }
  | { readonly description: true };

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
  [RUN_PROFILE.AGENT_CHAPTERS, { view: PULL_REQUEST_VIEW.CHAPTERS }],
  [RUN_PROFILE.AGENT_FILE, { file: OPENED_FILE }],
  [
    RUN_PROFILE.AGENT_PAGE,
    { page: FIXTURE_MANAGER_PAGE.id, place: { agentId: FIXTURE_IDS.MANAGER } },
  ],
  [RUN_PROFILE.AGENT_BROWSER, { browser: BROWSER_TAB }],
  [RUN_PROFILE.TASKS_COMMENTS, { description: true }],
]);

function stagedTranscript(stage: AgentStage): AppTranscript {
  if (longRun(stage)) return longRunTranscript();

  const voice = voiceStage(stage);

  if (voice === VOICE_STAGE.SETTLED) return voiceTranscript(TRANSCRIPT, CALLED_AT);

  if (voice === VOICE_STAGE.LIVE) return voiceLiveTranscript(TRANSCRIPT, LIVE_CALLED_AT);

  if ("browser" in stage) return BROWSER_TRANSCRIPT;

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
) => PortActResult<Kind> | Promise<PortActResult<Kind>>;

export interface StagedActAnswer {
  readonly answer: PortActResult<PortActKind> | Promise<PortActResult<PortActKind>>;
}

type StagedAnswers = { readonly [Kind in PortActKind]?: StagedAnswer<Kind> };

const ANSWERS: StagedAnswers = {
  [ACT_KIND.TASKS_MARK_READ]: () => true,
  [ACT_KIND.AGENTS_LIST]: ({ taskId }, stage) => ({
    agents: [agentSummary(taskId, heldOn(stage), holdsCall(stage))],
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
    EDIT_HISTORY.get(subject) ?? { edits: [] },
  [ACT_KIND.AGENTS_VIEWERS]: ({ agentId }) => ({
    agentId,
    viewers: [{ userId: FIXTURE_PERSON.CHARLES.userId, seenAt: STARTED_AT }],
  }),
  [ACT_KIND.AGENTS_PORTS]: () => ({
    running: true,
    ports: [3000, 3001],
    labels: [
      { port: 3000, label: "next dev" },
      { port: 3001, label: "email dev" },
    ],
  }),
  [ACT_KIND.VOICE_OPEN]: ({ sdp }) => loopbackVoiceOpen(sdp),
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

export function agentTasksView(
  profile: string,
  open: ListedTasksView,
): ListedTasksView | undefined {
  const taskId = open.activeTaskId;

  if (!AGENT_STAGES.has(profile) || taskId === undefined) return undefined;
  const stage = AGENT_STAGES.get(profile) ?? { description: true };
  const agent = agentSummary(taskId, heldOn(stage), holdsCall(stage));

  const agents: TaskSummary["agents"] = {
    total: 1,
    working: 0,
    activityAt: STARTED_AT + 23 * MINUTE,
    pullRequestTotal: 1,
  };

  const pullRequest: TaskPullRequestLine = {
    number: PULL_REQUEST.number,
    title: PULL_REQUEST.title,
    state: PULL_REQUEST_STATE.OPEN,
    checks: CHECK_SUMMARY.PASSING,
    additions: ADDITIONS,
    deletions: DELETIONS,
    url: PULL_REQUEST.url,
    agentId: agent.id,
    queued: true,
  };

  const task = open.tasks.find((each) => each.id === taskId);

  return {
    ...open,
    tasks: open.tasks.map((each) => (each.id === taskId ? { ...each, agents } : each)),
    taskAgents: [
      {
        ...agent,
        workspaceId: task?.workspaceId ?? "",
        repository: task?.repository ?? null,
        settledAt: STARTED_AT,
      },
    ],
    taskPullRequests: [
      ...(open.taskPullRequests ?? []).filter((each) => each.taskId !== taskId),
      { taskId, pullRequests: [pullRequest] },
    ],
  };
}

const FIXTURE_AGENT_TAB: MainTab = agentTab(FIXTURE_AGENT_ID);

export function agentColumnTab(profile: string): MainTab | undefined {
  const stage = AGENT_STAGES.get(profile);

  if (stage === undefined) return undefined;

  return "description" in stage ? MAIN_TAB.OVERVIEW : FIXTURE_AGENT_TAB;
}

const STAGED_PAGES = new WeakMap<AppPages, AppPages>();

function branchFolders(): readonly string[] {
  const folders = new Set([""]);

  for (const file of FILES.keys()) {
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
    ...[...FILES.keys()].map((name) => ({ name, kind: TASK_TREE_ENTRY.FILE })),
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

  const files = Object.fromEntries([...FILES].map(([path, lines]) => [path, at(path, lines)]));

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

function stagedBranch(state: AppStateSnapshot, taskId: string): Partial<AppStateSnapshot> {
  return {
    [LIVE_READ.REPOSITORY_FILE]: { ...state[LIVE_READ.REPOSITORY_FILE], [taskId]: BRANCH.files },
    [LIVE_READ.REPOSITORY_FOLDER]: {
      ...state[LIVE_READ.REPOSITORY_FOLDER],
      [taskId]: { [REPOSITORY]: BRANCH.folders },
    },
    [LIVE_READ.REPOSITORY_PATHS]: {
      ...state[LIVE_READ.REPOSITORY_PATHS],
      [taskId]: { [REPOSITORY]: BRANCH.paths },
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
      [FIXTURE_AGENT_ID]: { ...held[FIXTURE_AGENT_ID], [OWN_TRANSCRIPT]: { rows: transcript } },
    };
    ofHeld.set(transcript, laid);
  }

  return laid;
}

const MACHINE_OWNERS = {
  DEAN: refOf("DEAN"),
  MANUEL: { userId: "user-manuel", name: "Manuel Ruiz" },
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
        id: "device-manuel-laptop",
        name: "Manuel's MacBook Pro",
        owner: MACHINE_OWNERS.MANUEL,
        platform: DEVICE_PLATFORM.DARWIN,
        online: true,
      },
      {
        id: "device-manuel-studio",
        name: "Manuel's Mac Studio",
        owner: MACHINE_OWNERS.MANUEL,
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
    laid = { ...held, [FIXTURE_AGENT_ID]: RUN_ON_MAC_HELD };
    STAGED_RUN_ON_MAC.set(held, laid);
  }

  return laid;
}

const INBOX_PULL_REQUEST = { number: 128, title: "Invite a teammate by email" } as const;

function stagedPart<Read>(
  rows: Read,
  number: number = PULL_REQUEST.number,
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
    laid = { ...held, [FIXTURE_AGENT_ID]: { rows: PUBLISHED } };
    STAGED_PUBLISHED.set(held, laid);
  }

  return laid;
}

const STAGED_PARTS = {
  [LIVE_READ.REPOSITORY_PULL_REQUEST]:
    stagedPart<RepositoryOverviewPullRequestAnswerView>(OVERVIEW_PULL_REQUEST),
  [LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS]:
    stagedPart<RepositoryOverviewChecksAnswerView>(OVERVIEW_CHECKS),
  [LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION]:
    stagedPart<RepositoryOverviewConversationAnswerView>(OVERVIEW_CONVERSATION),
  [LIVE_READ.REPOSITORY_PULL_REQUEST_PUBLISHED]:
    stagedPart<RepositoryPullRequestAnswerView>(PUBLISHED),
  [LIVE_READ.REPOSITORY_REVIEW_OPTIONS]: stagedPart<RepositoryReviewOptionsAnswerView>({
    labels: OVERVIEW_PULL_REQUEST.pullRequest.labels,
    users: [DEAN, CHARLES],
    teams: [],
  }),
  [LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED]: stagedPart<RepositoryPullRequestViewedAnswerView>({
    outcome: PULL_REQUEST_WRITE_OUTCOME.DONE,
    files: [{ path: "src/db/schema/memberships.ts", state: FILE_VIEWED_STATE.VIEWED }],
  }),
  [LIVE_READ.REPOSITORY_PULL_REQUEST_CHAPTERS]: stagedPart<PullRequestChaptersAnswer>(CHAPTERS),
};

const INBOX_PARTS = {
  [LIVE_READ.REPOSITORY_PULL_REQUEST]: stagedPart<RepositoryOverviewPullRequestAnswerView>(
    {
      pullRequest: {
        ...OVERVIEW_PULL_REQUEST.pullRequest,
        ...INBOX_PULL_REQUEST,
        url: `https://github.com/${REPOSITORY}/pull/${INBOX_PULL_REQUEST.number}`,
      },
    },
    INBOX_PULL_REQUEST.number,
  ),
  [LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS]: stagedPart<RepositoryOverviewChecksAnswerView>(
    OVERVIEW_CHECKS,
    INBOX_PULL_REQUEST.number,
  ),
  [LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION]:
    stagedPart<RepositoryOverviewConversationAnswerView>(
      OVERVIEW_CONVERSATION,
      INBOX_PULL_REQUEST.number,
    ),
};

function inboxAppState(state: AppStateSnapshot, workspaceId: string): AppStateSnapshot {
  return {
    ...state,
    [LIVE_READ.REPOSITORY_PULL_REQUEST]: INBOX_PARTS[LIVE_READ.REPOSITORY_PULL_REQUEST](
      state[LIVE_READ.REPOSITORY_PULL_REQUEST],
      workspaceId,
    ),
    [LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS]: INBOX_PARTS[
      LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS
    ](state[LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS], workspaceId),
    [LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION]: INBOX_PARTS[
      LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION
    ](state[LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION], workspaceId),
  };
}

export function agentAppState(
  state: AppStateSnapshot,
  taskId: string,
  workspaceId: string,
): AppStateSnapshot {
  const stage = AGENT_STAGES.get(state.run.profile);

  if (state.run.profile === RUN_PROFILE.INBOX) return inboxAppState(state, workspaceId);

  if (stage === undefined) return state;
  const held = state[LIVE_READ.PAGES];
  let staged = STAGED_PAGES.get(held);

  if (staged === undefined) {
    const { html: _html, ...pageLine } = FIXTURE_PAGE;
    const { html: _managerHtml, ...managerLine } = FIXTURE_MANAGER_PAGE;
    staged = {
      ...held,
      [PAGE_OWNER.TASK]: { ...held[PAGE_OWNER.TASK], [taskId]: { rows: [pageLine] } },
      [PAGE_OWNER.AGENT]: {
        ...held[PAGE_OWNER.AGENT],
        [FIXTURE_IDS.MANAGER]: { rows: [managerLine] },
      },
    };
    STAGED_PAGES.set(held, staged);
  }

  return {
    ...state,
    ...stagedBranch(state, taskId),
    [LIVE_READ.PAGES]: staged,
    ...("browser" in stage
      ? { [LIVE_READ.BROWSER_TABS]: stagedBrowserTabs(state[LIVE_READ.BROWSER_TABS], taskId) }
      : undefined),
    [LIVE_READ.DESCRIPTION_COMMENTS]: stagedComments(state[LIVE_READ.DESCRIPTION_COMMENTS]),
    [LIVE_READ.TRANSCRIPT]: stagedTranscripts(state[LIVE_READ.TRANSCRIPT], stagedTranscript(stage)),
    [LIVE_READ.WORKSPACE_TOOLS]: stagedRunOnMac(state[LIVE_READ.WORKSPACE_TOOLS]),
    [LIVE_READ.PULL_REQUEST_PUBLISHED]: stagedPublished(state[LIVE_READ.PULL_REQUEST_PUBLISHED]),
    [LIVE_READ.REPOSITORY_PULL_REQUEST]: STAGED_PARTS[LIVE_READ.REPOSITORY_PULL_REQUEST](
      state[LIVE_READ.REPOSITORY_PULL_REQUEST],
      workspaceId,
    ),
    [LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS]: STAGED_PARTS[
      LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS
    ](state[LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS], workspaceId),
    [LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION]: STAGED_PARTS[
      LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION
    ](state[LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION], workspaceId),
    [LIVE_READ.REPOSITORY_PULL_REQUEST_PUBLISHED]: STAGED_PARTS[
      LIVE_READ.REPOSITORY_PULL_REQUEST_PUBLISHED
    ](state[LIVE_READ.REPOSITORY_PULL_REQUEST_PUBLISHED], workspaceId),
    [LIVE_READ.REPOSITORY_REVIEW_OPTIONS]: STAGED_PARTS[LIVE_READ.REPOSITORY_REVIEW_OPTIONS](
      state[LIVE_READ.REPOSITORY_REVIEW_OPTIONS],
      workspaceId,
    ),
    [LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED]: STAGED_PARTS[
      LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED
    ](state[LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED], workspaceId),
    [LIVE_READ.REPOSITORY_PULL_REQUEST_CHAPTERS]: STAGED_PARTS[
      LIVE_READ.REPOSITORY_PULL_REQUEST_CHAPTERS
    ](state[LIVE_READ.REPOSITORY_PULL_REQUEST_CHAPTERS], workspaceId),
  };
}

export function agentSidePanel(
  profile: string,
  panel: SidePanelState,
  taskId: string,
): StagedSidePanel | undefined {
  const stage = AGENT_STAGES.get(profile);

  if (stage === undefined) return undefined;

  if (voiceStage(stage) !== undefined) return { ...panel, open: false, tab: undefined };

  if ("view" in stage) {
    const address = { repository: REPOSITORY, number: PULL_REQUEST.number };
    const pullRequest = changesTab(address);

    return {
      ...panel,
      tasks: { [taskId]: { opened: [], closed: [], changes: [pullRequest] } },
      tab: pullRequest,
      pullRequestViews: withPullRequest(NO_PULL_REQUESTS_KEPT, address, stage.view),
    };
  }

  if ("file" in stage) {
    return {
      ...panel,
      tab: fileTab(stage.file),
      files: [{ path: stage.file, range: undefined, opened: 1, browsedOn: taskId }],
    };
  }

  if ("page" in stage) {
    const page = pageTab(stage.page);

    const placed =
      stage.place === undefined ? page : { ...page, place: stage.place, shownOn: taskId };

    return { ...panel, tab: page, pages: [placed] };
  }

  if ("browser" in stage) {
    return {
      ...panel,
      tab: cloudBrowserTab(stage.browser.id),
      openedCloudBrowsers: [stage.browser.id],
    };
  }

  return { ...panel, open: false, tab: undefined };
}

export function agentActAnswer(
  profile: string,
  kind: PortActKind,
  payload: PortActPayload<PortActKind>,
): StagedActAnswer | undefined {
  const stage = AGENT_STAGES.get(profile);

  if (stage === undefined) return undefined;

  if (kind === ACT_KIND.AGENTS_TRANSCRIPT && !heldOn(stage)) return undefined;
  // SAFETY: the table is keyed by kind, each answer taking that kind's payload and answering its result.
  const answer = ANSWERS[kind] as StagedAnswer<PortActKind> | undefined;

  return answer === undefined ? undefined : { answer: answer(payload, stage) };
}
