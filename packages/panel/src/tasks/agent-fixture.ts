import {
  AGENT_PERMISSION_MODE,
  type AgentPendingApproval,
  APPROVAL_STATUS_OF_ANSWER,
} from "@repo/features/agent-approval-wire";
import {
  AGENT_CALL_FAILURE,
  type AgentPullRequestAnswerView,
  type AgentTurnChangesAnswerView,
} from "@repo/features/agent-view";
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
  LOCAL_AGENT_REFUSAL,
  MERGE_STATE,
  PULL_REQUEST_STATE,
  REVIEW_DECISION,
  REVIEW_STATE,
} from "@repo/features/agent-wire";
import { DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { PAGE_OWNER } from "@repo/features/page-wire";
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
  REPLY_BUTTON_ACTION,
  type ReplyButtonView,
  replyButtonLinkOf,
} from "@repo/features/reply-button-wire";
import {
  TASK_TREE_ENTRY,
  type TaskPullRequestLine,
  type TaskSummary,
  type TaskTreeAnswer,
  type TaskTreeEntry,
} from "@repo/features/task-wire";
import type { ListedTasksView } from "@repo/features/tasks-view";
import {
  TERMINAL_CONNECTION,
  TERMINAL_PORT_CHANNEL,
  TERMINAL_PORT_MESSAGE,
  TERMINAL_REFUSAL,
  type TerminalConnection,
  type TerminalPortOutbound,
} from "@repo/features/terminal-acts";
import { SANDBOX_STATE, type SandboxState } from "@repo/features/terminal-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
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
import { FIXTURE_IDS, FIXTURE_PAGE } from "@repo/host/fixture-stage";
import { agentTab, changesTab, fileTab, pageTab, terminalTab } from "@repo/ui/tab-strip-model";
import { MESSAGE_ROLE, type WireRecord } from "@repo/wire";
import { longRunHold, longRunPicture, longRunTranscript } from "./agent-long-run-fixture.js";
import { voiceLiveHold, voiceLiveTranscript, voiceTranscript } from "./agent-voice-fixture.js";
import { NO_PULL_REQUESTS_KEPT, withPullRequest } from "./by-pull-request.js";
import { MAIN_TAB, PULL_REQUEST_VIEW, type PullRequestView } from "./task-tab-model.js";
import type { MainTab } from "./use-main-tabs.js";
import type { SidePanelState, StagedSidePanel } from "./use-side-panel.js";

const REPOSITORY = "acme/relay";

export const FIXTURE_AGENT_ID = FIXTURE_IDS.AGENT;

const FIXTURE_BUTTON = {
  EMAIL: "92f3b536-7e0a-4bc8-a3e0-fa0b1c2d3e4f",
  DIGEST: "a304c647-8f1b-4cd9-b4f1-0b1c2d3e4f50",
  STARTED: "b415d758-902c-4dea-85a2-1c2d3e4f5061",
  DIGEST_AGENT: "c526e869-a13d-4efb-96b3-2d3e4f506172",
} as const;

function buttonLink(buttonId: string): string {
  return replyButtonLinkOf({ workspace: "personal", agentId: FIXTURE_AGENT_ID, buttonId });
}

const TURN_ID = "5d9f3b7c-2e4a-4f6b-8c8d-3e5f7a9b1c2d";
const SHELL_ID = "6e0a4c8d-3f5b-4a7c-9d9e-4f6a8b0c2d3e";

const MINUTE = 60_000;
const STARTED_AT = Date.now() - 36 * MINUTE;

const PULL_REQUEST = {
  number: 214,
  title: "feat(members): invite a teammate by email",
  url: `https://github.com/${REPOSITORY}/pull/214`,
  head: "agent/teammate-invitations",
  base: "main",
  headSha: "3f9a1c7e5b2d4f6a8c0e1b3d5f7a9c1e3b5d7f9a",
  baseSha: "8b2d4f6a0c1e3b5d7f9a1c3e5b7d9f1a3c5e7b9d",
} as const;

const ADA: GitHubPerson = { login: "dastratakos", bot: false };
const GRACE: GitHubPerson = { login: "danamoreno", bot: false };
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
  '  const invite = await inviteMember("workspace-1", "grace@example.com");',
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

const GRACE_USER_ID = "8b2d4f6a-0c3e-4a5b-9d1f-2a4c6e8b0d3f";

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
      `@grace requested changes on your pull request [@#${PULL_REQUEST.number}](${REVIEW_URL}).`,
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
        by: GRACE.login,
        verdict: "changes_requested",
        words: REVIEW_WORDS,
        comments: REVIEW_COMMENTS,
      },
      sentBy: { kind: AGENT_SENDER.GITHUB, name: GRACE.login },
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
      sentBy: { kind: AGENT_SENDER.MEMBER, userId: GRACE_USER_ID, name: "Dana Moreno" },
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
        { stdout: "", stderr: "To github.com:ada/relay.git", exitCode: 0 },
      ),
      {
        type: "text",
        text:
          `Pushed to #${PULL_REQUEST.number}. The expired page's button reads "Ask for a new invite". Two things came up while I was in there:\n\n` +
          `- The invite email is only written to the log, never sent. [Wire up the invite email](${buttonLink(FIXTURE_BUTTON.EMAIL)})\n` +
          `- The digest still counts a pending invite as a member. [Tell the digest agent](${buttonLink(FIXTURE_BUTTON.DIGEST)})`,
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
      by: ADA,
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
    author: ADA,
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
      { by: GRACE, state: REVIEW_STATE.APPROVED },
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
        by: GRACE,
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
        by: ADA,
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
          by: ADA.login,
        },
        {
          text: `${DESCRIPTION_SUMMARY}\n\n${DESCRIPTION_TESTING}`,
          at: STARTED_AT + 16 * MINUTE,
          by: ADA.login,
        },
        {
          text: null,
          at: STARTED_AT + 12 * MINUTE,
          by: STATUS_BOT.login,
          deletedBy: ADA.login,
        },
        {
          text: `${DESCRIPTION_SUMMARY}\n\n## Testing\n\n- [ ] An invite is accepted once`,
          at: STARTED_AT + 6 * MINUTE,
          by: ADA.login,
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
          by: GRACE.login,
        },
        {
          text: "Reusing memberships keeps removal simple.",
          at: STARTED_AT + 21 * MINUTE,
          by: GRACE.login,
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
    author: ADA,
    writtenAs: AGENT_AUTHOR.DEVELOPER,
    reviewers: OVERVIEW_CONVERSATION.pullRequest.reviewers,
  },
};

const INVITE_CHANGES = CHANGED_FILES.filter((file) => file.path === "src/members/invite.ts");

const TURN_CHANGES: ReadonlyMap<string, AgentTurnChangesAnswerView> = new Map([
  ["fixture-agent-pending-ask", { failure: AGENT_CALL_FAILURE.CHECKOUT_SNAPSHOT_MISSING }],
  [
    "fixture-agent-race-ask",
    {
      failure: AGENT_CALL_FAILURE.LOCAL_AGENT_REFUSED,
      localAgentRefusal: LOCAL_AGENT_REFUSAL.MAC_AWAY,
      refusedDevice: { name: "Studio" },
    },
  ],
]);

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

const TERMINAL_STAGE = {
  SANDBOX: "sandbox",
  REFUSED: "refused",
  HELD: "held",
  PORT: "port",
} as const;

type TerminalStage =
  | { readonly kind: typeof TERMINAL_STAGE.SANDBOX; readonly sandbox: SandboxState }
  | { readonly kind: typeof TERMINAL_STAGE.REFUSED }
  | { readonly kind: typeof TERMINAL_STAGE.HELD }
  | {
      readonly kind: typeof TERMINAL_STAGE.PORT;
      readonly after?: TerminalConnection;
      readonly code?: number;
    };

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
  | { readonly page: string }
  | { readonly terminal: TerminalStage }
  | { readonly description: true };

const AGENT_STAGES: ReadonlyMap<string, AgentStage> = new Map<string, AgentStage>([
  [RUN_PROFILE.AGENT_PULL_REQUEST, { view: PULL_REQUEST_VIEW.CONVERSATION }],
  [RUN_PROFILE.SHOT_PR_EDIT_HISTORY, { view: PULL_REQUEST_VIEW.CONVERSATION }],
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
  [RUN_PROFILE.AGENT_TERMINAL, { terminal: { kind: TERMINAL_STAGE.PORT } }],
  [RUN_PROFILE.AGENT_TERMINAL_CONNECTING, { terminal: { kind: TERMINAL_STAGE.HELD } }],
  [
    RUN_PROFILE.AGENT_TERMINAL_RECONNECTING,
    { terminal: { kind: TERMINAL_STAGE.PORT, after: TERMINAL_CONNECTION.RECONNECTING } },
  ],
  [
    RUN_PROFILE.AGENT_TERMINAL_IDLE,
    { terminal: { kind: TERMINAL_STAGE.PORT, after: TERMINAL_CONNECTION.IDLE } },
  ],
  [
    RUN_PROFILE.AGENT_TERMINAL_EXITED,
    { terminal: { kind: TERMINAL_STAGE.PORT, after: TERMINAL_CONNECTION.EXITED, code: 0 } },
  ],
  [
    RUN_PROFILE.AGENT_TERMINAL_STARTING,
    { terminal: { kind: TERMINAL_STAGE.SANDBOX, sandbox: SANDBOX_STATE.STARTING } },
  ],
  [RUN_PROFILE.AGENT_TERMINAL_UNREACHABLE, { terminal: { kind: TERMINAL_STAGE.REFUSED } }],
  [RUN_PROFILE.AGENT_PAGE, { page: FIXTURE_PAGE.id }],
  [RUN_PROFILE.TASKS_COMMENTS, { description: true }],
]);

const FIXTURE_TERMINAL_TAB = "6c4f8dae-2a5b-4e9c-9d4f-6b8c0d2e4a53";

const SHELL = {
  id: SHELL_ID,
  title: "zsh",
  command: "zsh",
  cwd: "/vercel/sandbox/relay",
  running: false,
};

const SHELL_SCREEN = [
  "ada@sandbox relay % pnpm test src/members",
  "",
  " ✓ src/members/invite.test.ts (1 test) 12ms",
  "",
  " Test Files  1 passed (1)",
  "      Tests  1 passed (1)",
  "",
  "ada@sandbox relay % ",
].join("\r\n");

let heldPort: MessagePort | undefined;

function closeHeldPort(): void {
  heldPort?.close();
  heldPort = undefined;
}

function postShellPort(stage: Extract<TerminalStage, { kind: typeof TERMINAL_STAGE.PORT }>): void {
  closeHeldPort();
  const channel = new MessageChannel();
  heldPort = channel.port1;

  const said: TerminalPortOutbound[] = [
    { type: TERMINAL_PORT_MESSAGE.STATE, state: TERMINAL_CONNECTION.ATTACHED },
    { type: TERMINAL_PORT_MESSAGE.OUTPUT, data: new TextEncoder().encode(SHELL_SCREEN) },
  ];

  if (stage.after !== undefined) {
    said.push({ type: TERMINAL_PORT_MESSAGE.STATE, state: stage.after, code: stage.code });
  }

  for (const message of said) channel.port1.postMessage(message);
  window.postMessage(
    { channel: TERMINAL_PORT_CHANNEL, ticket: { agentId: FIXTURE_AGENT_ID, terminalId: SHELL_ID } },
    "*",
    [channel.port2],
  );
}

function stagedTranscript(stage: AgentStage): AppTranscript {
  if (longRun(stage)) return longRunTranscript();

  const voice = voiceStage(stage);

  if (voice === VOICE_STAGE.SETTLED) return voiceTranscript(TRANSCRIPT, CALLED_AT);

  if (voice === VOICE_STAGE.LIVE) return voiceLiveTranscript(TRANSCRIPT, LIVE_CALLED_AT);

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

function terminalStage(stage: AgentStage): TerminalStage | undefined {
  return "terminal" in stage ? stage.terminal : undefined;
}

type StagedShare = { shared: { readonly port: number; readonly url: string } | null };

const STAGED_SHARE: StagedShare = {
  shared: null,
};

const FIXTURE_BUTTONS: ReadonlyMap<string, ReplyButtonView> = new Map([
  [
    FIXTURE_BUTTON.EMAIL,
    {
      id: FIXTURE_BUTTON.EMAIL,
      agentId: FIXTURE_AGENT_ID,
      label: "Wire up the invite email",
      action: {
        kind: REPLY_BUTTON_ACTION.START,
        prompt:
          "The invite email is only written to the log, never sent. Send it through the mail " +
          "provider the app already uses for password resets, retry a bounce once, and add a " +
          "test that an invitation sends exactly one email.",
        model: "anthropic/claude-sonnet-5.5",
        effort: "high",
      },
      repository: "ada/relay",
      sendTo: null,
      pressed: null,
    },
  ],
  [
    FIXTURE_BUTTON.DIGEST,
    {
      id: FIXTURE_BUTTON.DIGEST,
      agentId: FIXTURE_AGENT_ID,
      label: "Tell the digest agent",
      action: {
        kind: REPLY_BUTTON_ACTION.SEND,
        agentId: FIXTURE_BUTTON.DIGEST_AGENT,
        text: "Invitations now stand apart from members: count a pending invite as an invite, not a member.",
      },
      repository: "ada/relay",
      sendTo: {
        id: FIXTURE_BUTTON.DIGEST_AGENT,
        taskId: FIXTURE_IDS.TASK,
        title: "Send the weekly digest",
      },
      pressed: null,
    },
  ],
]);

const SENT_BUTTONS = new Map<string, ReplyButtonView>();

function pressedButton(button: ReplyButtonView): ReplyButtonView {
  const reached =
    button.action.kind === REPLY_BUTTON_ACTION.START
      ? { id: FIXTURE_BUTTON.STARTED, taskId: FIXTURE_IDS.TASK, title: button.label }
      : button.sendTo;

  return {
    ...button,
    pressed: { at: Date.now(), by: "Ada Lovelace", byReader: true, agent: reached },
  };
}

type StagedAnswer<Kind extends PortActKind> = (
  payload: PortActPayload<Kind>,
  stage: AgentStage,
) => PortActResult<Kind>;

type StagedAnswers = { readonly [Kind in PortActKind]?: StagedAnswer<Kind> };

const ANSWERS: StagedAnswers = {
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
  [ACT_KIND.AGENTS_REPLY_BUTTON]: ({ buttonId }) =>
    SENT_BUTTONS.get(buttonId) ??
    FIXTURE_BUTTONS.get(buttonId) ?? { failure: AGENT_CALL_FAILURE.NOT_FOUND },
  [ACT_KIND.AGENTS_REPLY_BUTTON_PRESS]: ({ buttonId }) => {
    const button = FIXTURE_BUTTONS.get(buttonId);

    if (button === undefined) return { failure: AGENT_CALL_FAILURE.NOT_FOUND };
    const sent = SENT_BUTTONS.get(buttonId) ?? pressedButton(button);
    SENT_BUTTONS.set(buttonId, sent);

    return sent;
  },
  [ACT_KIND.PULL_REQUESTS_CHANGES]: () => CHANGES,
  [ACT_KIND.PULL_REQUESTS_EDIT_HISTORY]: ({ subject }) =>
    EDIT_HISTORY.get(subject) ?? { edits: [] },
  [ACT_KIND.TASKS_MARK_READ]: () => true,
  [ACT_KIND.AGENTS_TURN_CHANGES]: ({ messageId }) =>
    TURN_CHANGES.get(messageId) ?? { files: INVITE_CHANGES, truncated: false },
  [ACT_KIND.AGENTS_PORTS]: () => ({ running: true, ports: [3000, 5173] }),
  [ACT_KIND.AGENTS_PORT_SHARED]: () => ({ shared: STAGED_SHARE.shared }),
  [ACT_KIND.AGENTS_PORT_SHARE]: ({ port }) => {
    const url = `https://sb-relay-${port}.vercel.run`;
    STAGED_SHARE.shared = { port, url };

    return { url };
  },
  [ACT_KIND.AGENTS_PORT_UNSHARE]: () => {
    STAGED_SHARE.shared = null;

    return { shared: null };
  },
  [ACT_KIND.TASKS_TREE]: ({ path }) => listedAt(path, treeAt(path)),
  [ACT_KIND.TERMINAL_CREATE]: (_payload, stage) => {
    const terminal = terminalStage(stage);

    if (terminal?.kind === TERMINAL_STAGE.REFUSED) {
      return { failure: TERMINAL_REFUSAL.SANDBOX_UNANSWERED };
    }

    if (terminal?.kind === TERMINAL_STAGE.SANDBOX) {
      return {
        failure:
          terminal.sandbox === SANDBOX_STATE.STOPPED
            ? TERMINAL_REFUSAL.SANDBOX_STOPPED
            : TERMINAL_REFUSAL.AGENT_NOT_READY,
      };
    }

    return { terminal: SHELL };
  },
  [ACT_KIND.TERMINAL_ATTACH]: (_payload, stage) => {
    const terminal = terminalStage(stage);

    if (terminal?.kind === TERMINAL_STAGE.PORT) postShellPort(terminal);
  },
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
  ADA: { userId: "user-ada", name: "Ada Lovelace" },
  MANUEL: { userId: "user-manuel", name: "Manuel Ruiz" },
} as const;

const RUN_ON_MAC_HELD = {
  rows: {
    runOnMac: {
      on: true,
      owner: MACHINE_OWNERS.ADA,
      machine: { id: "device-ada-mini", name: "Ada's Mac mini" },
    },
    machines: [
      {
        id: "device-ada-mini",
        name: "Ada's Mac mini",
        owner: MACHINE_OWNERS.ADA,
        platform: DEVICE_PLATFORM.DARWIN,
        online: true,
      },
      {
        id: "device-ada-laptop",
        name: "Ada's MacBook Pro",
        owner: MACHINE_OWNERS.ADA,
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
    users: [ADA, GRACE],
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

  if (
    state.run.profile === RUN_PROFILE.INBOX ||
    state.run.profile === RUN_PROFILE.SHOT_QUOTE_CARD ||
    state.run.profile === RUN_PROFILE.SHOT_DRAFTS_AND_SENT
  )
    return inboxAppState(state, workspaceId);

  if (stage === undefined) return state;
  const held = state[LIVE_READ.PAGES];
  let staged = STAGED_PAGES.get(held);

  if (staged === undefined) {
    const { html: _html, ...pageLine } = FIXTURE_PAGE;
    staged = {
      ...held,
      [PAGE_OWNER.TASK]: { ...held[PAGE_OWNER.TASK], [taskId]: { rows: [pageLine] } },
    };
    STAGED_PAGES.set(held, staged);
  }

  return {
    ...state,
    ...stagedBranch(state, taskId),
    [LIVE_READ.PAGES]: staged,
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

    return { ...panel, tab: page, pages: [page] };
  }

  if ("description" in stage) return { ...panel, open: false, tab: undefined };
  const terminal = terminalTab(FIXTURE_AGENT_ID, FIXTURE_TERMINAL_TAB, "Cloud 1");

  return { ...panel, tab: terminal, terminals: [terminal] };
}

export function agentActAnswer(
  profile: string,
  kind: PortActKind,
  payload: PortActPayload<PortActKind>,
): { readonly answer: PortActResult<PortActKind> } | undefined {
  const stage = AGENT_STAGES.get(profile);

  if (stage === undefined) return undefined;

  if (kind === ACT_KIND.AGENTS_TRANSCRIPT && !heldOn(stage)) return undefined;
  // SAFETY: the table is keyed by kind, each answer taking that kind's payload and answering its result.
  const answer = ANSWERS[kind] as StagedAnswer<PortActKind> | undefined;

  return answer === undefined ? undefined : { answer: answer(payload, stage) };
}
