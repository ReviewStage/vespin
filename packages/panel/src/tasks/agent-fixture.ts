/**
 * agent-fixture.ts -- the synthetic coding agent a fixture run's agent profiles open, and the answers its tabs read in place of the service's.
 *
 * The tasks fixture (`tasks-fixture.ts`) draws a task with no agent, since
 * a fixture run reads nothing. Under an agent profile (`RUN_PROFILE.AGENT_*`)
 * the same task holds one agent, finished, whose pull request waits second
 * in its merge queue with its checks passed, an approval, and a bot's review
 * with a thread on a line; the side panel opens on that pull request's
 * overview, its checks, its Files changed, or its Chapters, on a file of its
 * repository, or on its Terminal in one of the states the tab draws. Every
 * person, repository, and line here is invented; nothing is read from an
 * account.
 *
 * Each read the tabs ask is answered here, through the act door
 * (`act.ts`), as main would answer it with the service behind it, but the
 * parts of the pull request the host holds for its tabs, the pull request,
 * its checks, conversation, and what the agent published, the pickers'
 * options, and the viewed marks, which are staged on the document as the
 * host would lay them (`agentAppState`). A Terminal
 * attached is answered as main answers one too: a port posted to the window
 * under the terminal channel, carrying the shell's bytes and the state the
 * profile stages.
 */

import {
  AGENT_PERMISSION_MODE,
  type AgentPendingApproval,
  APPROVAL_STATUS_OF_ANSWER,
} from "@repo/features/agent-approval-wire";
import {
  AGENT_BROWSER_TAB_OPENER,
  BROWSER_TABS_PLACE,
} from "@repo/features/agent-browser-tab-wire";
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
  TASK_FILE_REFUSAL,
  TASK_TREE_ENTRY,
  type TaskPullRequestLine,
  type TaskSummary,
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
  type AppRepositoryPullRequestHeld,
  type AppStateSnapshot,
  type AppTranscript,
  type AppTranscripts,
  type AppWorkspaceTools,
  OWN_TRANSCRIPT,
  RUN_PROFILE,
} from "@repo/host/app-state";
import type { PortActKind, PortActPayload, PortActResult } from "@repo/host/contract";
import { FIXTURE_IDS, FIXTURE_PAGE } from "@repo/host/fixture-stage";
import {
  agentTab,
  changesTab,
  cloudBrowserTab,
  fileTab,
  pageTab,
  terminalTab,
} from "@repo/ui/tab-strip-model";
import { MESSAGE_ROLE, type WireRecord } from "@repo/wire";
import { longRunHold, longRunPicture, longRunTranscript } from "./agent-long-run-fixture.js";
import { voiceLiveHold, voiceLiveTranscript, voiceTranscript } from "./agent-voice-fixture.js";
import { NO_PULL_REQUESTS_KEPT, withPullRequest } from "./by-pull-request.js";
import { MAIN_TAB, PULL_REQUEST_VIEW, type PullRequestView } from "./task-tab-model.js";
import type { MainTab } from "./use-main-tabs.js";
import type { SidePanelState, StagedSidePanel } from "./use-side-panel.js";

/** The fixture task's repository (`tasks-fixture.ts`), which the agent works in. */
const REPOSITORY = "acme/relay";

/** The agent's id, its turn's, and its shell's. */
export const FIXTURE_AGENT_ID = FIXTURE_IDS.AGENT;

/** The buttons the agent's last reply ends on, by their ids, and the agents a press of each reaches. */
const FIXTURE_BUTTON = {
  EMAIL: "92f3b536-7e0a-4bc8-a3e0-fa0b1c2d3e4f",
  DIGEST: "a304c647-8f1b-4cd9-b4f1-0b1c2d3e4f50",
  STARTED: "b415d758-902c-4dea-85a2-1c2d3e4f5061",
  DIGEST_AGENT: "c526e869-a13d-4efb-96b3-2d3e4f506172",
} as const;

/** A button's link as the agent wrote it, under the fixture's workspace. */
function buttonLink(buttonId: string): string {
  return replyButtonLinkOf({ workspace: "personal", agentId: FIXTURE_AGENT_ID, buttonId });
}

const TURN_ID = "5d9f3b7c-2e4a-4f6b-8c8d-3e5f7a9b1c2d";
const SHELL_ID = "6e0a4c8d-3f5b-4a7c-9d9e-4f6a8b0c2d3e";

/** When the agent began, and its turn's steps after it, by the service's clock. */
const STARTED_AT = Date.now() - 45 * 60_000;
const MINUTE = 60_000;

/** The pull request it opened, from its branch, and the commits its head and base stand at. */
const PULL_REQUEST = {
  number: 214,
  title: "feat(members): invite a teammate by email",
  url: `https://github.com/${REPOSITORY}/pull/214`,
  head: "agent/teammate-invitations",
  base: "main",
  headSha: "3f9a1c7e5b2d4f6a8c0e1b3d5f7a9c1e3b5d7f9a",
  baseSha: "8b2d4f6a0c1e3b5d7f9a1c3e5b7d9f1a3c5e7b9d",
} as const;

/** The people on the pull request: the developer who started the agent, a teammate who approved it, and a review bot. */
const ADA: GitHubPerson = { login: "dastratakos", bot: false };
const GRACE: GitHubPerson = { login: "danamoreno", bot: false };
const REVIEW_BOT: GitHubPerson = { login: "review-bot[bot]", bot: true };
const STATUS_BOT: GitHubPerson = { login: "status-bot[bot]", bot: true };

/** The new file the agent wrote, as its File tab and its diff both read it. */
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
  '  const invite = await inviteMember("workspace-1", "dana@acme.dev");',
  "  await acceptInvite(invite.token);",
  '  await expect(acceptInvite(invite.token)).rejects.toThrow("no-longer-valid");',
  "});",
];

/** The schema and the removal as the agent left them, which their diffs below end at. */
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

/** Every file of the agent's branch a File tab can read, by path, which its tree lists. */
const FILES: ReadonlyMap<string, readonly string[]> = new Map([
  ["package.json", PACKAGE_LINES],
  ["src/db/schema/memberships.ts", MEMBERSHIPS_LINES],
  ["src/members/invite.test.ts", INVITE_TEST_LINES],
  ["src/members/invite.ts", INVITE_LINES],
  ["src/members/remove.ts", REMOVE_LINES],
]);

/** A whole new file's patch, as GitHub writes one. */
function addedPatch(lines: readonly string[]): string {
  return [`@@ -0,0 +1,${lines.length} @@`, ...lines.map((line) => `+${line}`)].join("\n");
}

/** A changed file with the counts its patch holds. */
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

/** The pull request's files: the schema's pending state, the invite module and its test, and the removal that now covers invites. */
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

/** The agent as the task's list and its tab hold it. */
/**
 * The call the agent holds under `agent-approval`, in an asking mode: its
 * members tests, whose first words the harness proposed as a rule, so
 * Always allow names them and keeps them for every agent of the member's.
 */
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

/** The agent as the task's list and its tab hold it: at work where it runs or holds a call, and in an asking mode with the call where it holds one. */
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

/** A tool's call as the transcript stores it, answered. */
function toolPart(tool: string, callId: string, input: WireRecord, output: WireRecord) {
  return { type: `tool-${tool}`, toolCallId: callId, state: "output-available", input, output };
}

/** The developer's ask that began the agent's one turn. */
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

/** The agent's reads, its edit, its tests, and the pull request it opened, answering the ask. */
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
  // What the turn's runner counted when it ended: the invite it added, the members it wired it into, and the tests and docs beside them.
  changedFiles: {
    total: 5,
    additions: 33,
    deletions: 3,
  },
};

/** Dana's review of the pull request, which the long transcript's second turn answers. */
const REVIEW_URL = `${PULL_REQUEST.url}#pullrequestreview-2001`;

const REVIEW_WORDS =
  "The members list shows invited addresses as **members**. Skip a pending membership there and in the access check.";

/** The review's inline comments, more than the card shows before its foot. */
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

/** The thread a teammate wrote on, which the long transcript's third turn answers. */
const THREAD_ITEM_ID = "7a1c3e5b-9d2f-4b6a-8c0e-1f3a5c7e9b2d";

const GRACE_USER_ID = "8b2d4f6a-0c3e-4a5b-9d1f-2a4c6e8b0d3f";

/** The commit whose check failed, which the long transcript's last turn answers. */
const FAILED_SHA = "c0ffee5a7d3b9e1f2a4c6e8b0d2f4a6c8e0b2d4f";

const FAILED_CHECKS_URL = `https://github.com/${REPOSITORY}/commit/${FAILED_SHA}/checks`;

/** The agent's one turn: the developer's ask, then its work. */
const MESSAGES: readonly AgentTranscriptMessage[] = [ASK, WORK];

/** One follow-up turn: the developer's ask at `at`, or the line `steered` says carried it, then the agent's work on it, `parts`, done two minutes later. */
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

/**
 * The agent's turn and the three the developer asked after it, as an agent
 * kept at a pull request reads: more than the window holds, so its
 * transcript scrolls. The newest is the summary's turn.
 */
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
        { stdout: "", stderr: "To github.com:acme/relay.git", exitCode: 0 },
      ),
      {
        type: "text",
        text:
          `Pushed to #${PULL_REQUEST.number}. The expired page's button reads "Ask for a new invite". Two things came up while I was in there:\n\n` +
          `- The invite email is only written to the log, never sent. [Wire up the invite email](${buttonLink(FIXTURE_BUTTON.EMAIL)})\n` +
          `- The digest still counts a pending invite as a member. [Tell the digest agent](${buttonLink(FIXTURE_BUTTON.DIGEST)})`,
      },
    ],
  }),
];

/** The agent's transcript as the host holds it once read: the whole turn, caught up. */
const TRANSCRIPT: AppTranscript = {
  messages: MESSAGES,
  cursor: "1:0",
  word: {
    status: AGENT_STATUS.COMPLETED,
    runStartedAt: STARTED_AT,
    title: "Add teammate invitations",
    caughtUp: true,
  },
  pages: 1,
};

/** The agent's transcript with every step the turn took, which runs past the window's height. */
const LONG_TRANSCRIPT: AppTranscript = { ...TRANSCRIPT, messages: LONG_MESSAGES };

/** A check on the pull request's head, run by GitHub Actions. */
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

/** The review bot's thread on the invite's expiry, answered by the developer. */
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

/** What the agent published, as the service answers it. */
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

/** The pull request's tab, read by read, as the service answers each. */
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

/**
 * A review bot's status comment, as such bots write one: an alert holding a
 * folded section and a task item to tick, and a task item after it, as
 * written and as GitHub renders it.
 */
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

/** The file the first turn added, which its files row names, as the turn's Changes tab reads it. */
const INVITE_CHANGES = CHANGED_FILES.filter((file) => file.path === "src/members/invite.ts");

/**
 * What each turn's Changes tab reads, by the line that opened the turn: a
 * turn whose snapshot the machine no longer holds, one on a Mac away, and
 * the invite for every other.
 */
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

/** The pull request's chapters, made for its head: the pending state first, then the invite itself. */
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

/** A folder of the agent's branch as a File tab's tree and breadcrumbs read it: what stands in it of the files it holds, its folders first. */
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

/** The file the File profile opens, read from the agent's branch. */
const OPENED_FILE = "src/members/invite.ts";

/** How a profile stages the agent's cloud terminal: its sandbox not yet open, a shell it refuses, an attach no port answers, or a port that says how the connection stands. */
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

/** How long the agent's transcript runs: its one turn as it ran, or that turn with every step it took, which runs past the window's height. */
const TRANSCRIPT_LENGTH = {
  SHORT: "short",
  LONG: "long",
  /** An orchestrator's days-long run, still written to (`agent-long-run-fixture.ts`). */
  LONG_RUN: "long-run",
} as const;

type TranscriptLength = (typeof TRANSCRIPT_LENGTH)[keyof typeof TRANSCRIPT_LENGTH];

/** The calls a voice profile stages into the agent after its turn (`agent-voice-fixture.ts`): settled, or one under way while the agent works. */
const VOICE_STAGE = {
  SETTLED: "settled",
  LIVE: "live",
} as const;

type VoiceStage = (typeof VOICE_STAGE)[keyof typeof VOICE_STAGE];

/** When the settled profile's calls began: an hour after the agent's turn. */
const CALLED_AT = STARTED_AT + 60 * MINUTE;

/** When the live profile's call began: a minute before the run opened, so its turn has worked for as long as the call has stood. */
const LIVE_CALLED_AT = Date.now() - MINUTE;

/** What one agent profile opens beside the agent: its Pull request tab on a view, with the transcript as long as it says, a file's tab, the page it showed, its Terminal staged one way, or the task's description, whose comments the tasks fixture answers. */
type AgentStage =
  | {
      readonly view: PullRequestView;
      readonly transcript?: TranscriptLength;
      /** Whether the agent holds a call on the member's answer (`HELD_CALL`). */
      readonly held?: true;
      /** The calls into the agent after its turn; none where it was never called. */
      readonly voice?: VoiceStage;
    }
  | { readonly file: string }
  | { readonly page: string }
  | { readonly terminal: TerminalStage }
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
  // The description's threads are the tasks fixture's to hold (`tasks-fixture.ts`); one of them is this agent's.
  [RUN_PROFILE.TASKS_COMMENTS, { description: true }],
]);

/** The id the window minted the agent's one terminal tab under. */
const FIXTURE_TERMINAL_TAB = "6c4f8dae-2a5b-4e9c-9d4f-6b8c0d2e4a53";

/** The shell the agent's sandbox holds. */
const SHELL = {
  id: SHELL_ID,
  title: "zsh",
  command: "zsh",
  cwd: "/vercel/sandbox/relay",
  running: false,
};

/** What the shell printed before the tab attached, as tmux redraws it. */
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

/**
 * The end the fixture keeps of the port posted for the shell attached last,
 * held so it is not collected while the tab still reads the other, and
 * closed once the tab detaches or attaches again.
 */
let heldPort: MessagePort | undefined;

function closeHeldPort(): void {
  heldPort?.close();
  heldPort = undefined;
}

/** Posts a shell's port to the window, as main posts one for an attach, saying what the stage says on it. */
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

/** The agent's transcript as the stage says it stands: the long run's at the step it reached, or the one turn, as long as the stage says. */
function stagedTranscript(stage: AgentStage): AppTranscript {
  if (longRun(stage)) return longRunTranscript();

  const voice = voiceStage(stage);

  if (voice === VOICE_STAGE.SETTLED) return voiceTranscript(TRANSCRIPT, CALLED_AT);

  if (voice === VOICE_STAGE.LIVE) return voiceLiveTranscript(TRANSCRIPT, LIVE_CALLED_AT);

  return "view" in stage && stage.transcript === TRANSCRIPT_LENGTH.LONG
    ? LONG_TRANSCRIPT
    : TRANSCRIPT;
}

/** The calls the profile stages into the agent; none where it stages none. */
function voiceStage(stage: AgentStage): VoiceStage | undefined {
  return "view" in stage ? stage.voice : undefined;
}

/** Whether the profile stages a transcript of its own that its hold writes on: the long run's, or a call's under way. */
function heldOn(stage: AgentStage): boolean {
  return longRun(stage) || voiceStage(stage) === VOICE_STAGE.LIVE;
}

/** Whether the profile stages the orchestrator's long run. */
function longRun(stage: AgentStage): boolean {
  return "view" in stage && stage.transcript === TRANSCRIPT_LENGTH.LONG_RUN;
}

/** Whether the agent holds a call on the member's answer under the profile's stage. */
function holdsCall(stage: AgentStage): boolean {
  return "view" in stage && stage.held === true;
}

/** The agent's Terminal stage, where the profile stages one. */
function terminalStage(stage: AgentStage): TerminalStage | undefined {
  return "terminal" in stage ? stage.terminal : undefined;
}

type StagedShare = { shared: { readonly port: number; readonly url: string } | null };

/** The port the fixture's agent shares by link, which its share and its close move, so the plug's menu reads back what it pressed. */
const STAGED_SHARE: StagedShare = {
  shared: null,
};

/** Each button as the service answers its read: what it does, the brief whole, and no press yet. */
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
      repository: "acme/relay",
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
      repository: "acme/relay",
      sendTo: {
        id: FIXTURE_BUTTON.DIGEST_AGENT,
        taskId: FIXTURE_IDS.TASK,
        title: "Send the weekly digest",
      },
      pressed: null,
    },
  ],
]);

/** The suggestions sent so far, which every later read answers as sent, as the service keeps a send. */
const SENT_BUTTONS = new Map<string, ReplyButtonView>();

/** A button pressed as the service answers one: run once by the account, reaching a new agent for a start and the digest's for a send. */
function pressedButton(button: ReplyButtonView): ReplyButtonView {
  const reached =
    button.action.kind === REPLY_BUTTON_ACTION.START
      ? { id: FIXTURE_BUTTON.STARTED, taskId: FIXTURE_IDS.TASK, title: button.label }
      : button.sendTo;

  return {
    ...button,
    pressed: { at: Date.now(), by: "Dean Stratakos", byReader: true, agent: reached },
  };
}

/** One kind's answer, from its payload and the profile's stage. */
type StagedAnswer<Kind extends PortActKind> = (
  payload: PortActPayload<Kind>,
  stage: AgentStage,
) => PortActResult<Kind>;

type StagedAnswers = { readonly [Kind in PortActKind]?: StagedAnswer<Kind> };

/** Every read the agent's tabs ask through the act door, answered as the service would answer it for this agent; the parts the host holds are staged apart (`STAGED_PARTS`). */
const ANSWERS: StagedAnswers = {
  [ACT_KIND.AGENTS_LIST]: ({ taskId }, stage) => ({
    agents: [agentSummary(taskId, heldOn(stage), holdsCall(stage))],
  }),
  // The held call's answer, kept as the service keeps one, so its row says how it came out.
  [ACT_KIND.AGENTS_ANSWER_APPROVAL]: ({ approvalId, answer }) => ({
    approval: { id: approvalId, status: APPROVAL_STATUS_OF_ANSWER[answer] },
  }),
  [ACT_KIND.AGENTS_TRANSCRIPT]: (_, stage) => (longRun(stage) ? longRunHold() : voiceLiveHold()),
  [ACT_KIND.AGENTS_TRANSCRIPT_OLDER]: () => ({
    failure: AGENT_CALL_FAILURE.NOT_FOUND,
  }),
  [ACT_KIND.AGENTS_PICTURE]: () => longRunPicture(),
  // The last reply's buttons; a press is taken as the service takes one, though nothing here moves, so a reload draws them unpressed again.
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
  [ACT_KIND.TASKS_FILE]: ({ path, firstLine, lastLine, raw }) => {
    const lines = FILES.get(path);

    if (lines === undefined) return { refusal: TASK_FILE_REFUSAL.MISSING };
    const place = { path, repository: REPOSITORY, branch: PULL_REQUEST.head };

    if (raw === true) return { text: { ...place, text: `${lines.join("\n")}\n` } };

    return {
      file: {
        ...place,
        commit: PULL_REQUEST.headSha,
        firstLine,
        lineCount: lines.length,
        lines: lines.slice(firstLine - 1, lastLine),
      },
    };
  },
  [ACT_KIND.TASKS_TREE]: ({ path }) => ({
    folder: {
      path,
      repository: REPOSITORY,
      branch: PULL_REQUEST.head,
      entries: treeAt(path),
      truncated: false,
    },
  }),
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

/**
 * The task as an agent profile draws it, from the open task the tasks
 * profiles draw: holding the agent, its row naming the agent and its pull
 * request, and the page it showed, with no call under way and no code
 * shown on one; none under any other profile.
 */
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

  // Note that the agent works where its task does, as the task list carries its row.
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

/** The fixture agent's tab, one object across draws, as a tab staged must be. */
const FIXTURE_AGENT_TAB: MainTab = agentTab(FIXTURE_AGENT_ID);

/**
 * The tab the task's column opens on under an agent profile: the agent's,
 * or Overview, where the task's description stands, under the profile that stages
 * the description; none under any other profile.
 */
export function agentColumnTab(profile: string): MainTab | undefined {
  const stage = AGENT_STAGES.get(profile);

  if (stage === undefined) return undefined;

  return "description" in stage ? MAIN_TAB.OVERVIEW : FIXTURE_AGENT_TAB;
}

/** Main's held pages with the open task's holding the page its agent showed, one object for each of main's. */
const STAGED_PAGES = new WeakMap<AppPages, AppPages>();

/** Main's held transcripts with the agent's own holding the one its stage says, one object for each of main's and each transcript staged. */
const STAGED_TRANSCRIPTS = new WeakMap<AppTranscripts, WeakMap<AppTranscript, AppTranscripts>>();

/** Lays `transcript` as the agent's own over main's held transcripts, one object for each pair. */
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

/** The followers whose machines the agent's default may be set to. */
const MACHINE_OWNERS = {
  ADA: { userId: "user-ada", name: "Dean Stratakos" },
  MANUEL: { userId: "user-manuel", name: "Jordan Lee" },
} as const;

/** Where the agent's `run_on_mac` stands, as its place chip's Default machine reads it: Dean's Mac mini, listening, among the machines of the followers who let agents use theirs. */
const RUN_ON_MAC_HELD = {
  rows: {
    runOnMac: {
      on: true,
      owner: MACHINE_OWNERS.ADA,
      machine: { id: "device-ada-mini", name: "Dean's Mac mini" },
    },
    machines: [
      {
        id: "device-ada-mini",
        name: "Dean's Mac mini",
        owner: MACHINE_OWNERS.ADA,
        platform: DEVICE_PLATFORM.DARWIN,
        online: true,
      },
      {
        id: "device-ada-laptop",
        name: "Dean's MacBook Pro",
        owner: MACHINE_OWNERS.ADA,
        platform: DEVICE_PLATFORM.DARWIN,
        online: false,
      },
      {
        id: "device-manuel-laptop",
        name: "Jordan's MacBook Pro",
        owner: MACHINE_OWNERS.MANUEL,
        platform: DEVICE_PLATFORM.DARWIN,
        online: true,
      },
      {
        id: "device-manuel-studio",
        name: "Jordan's Mac Studio",
        owner: MACHINE_OWNERS.MANUEL,
        platform: DEVICE_PLATFORM.DARWIN,
        online: false,
      },
    ],
  },
} as const;

/** Main's held `run_on_mac` reads with the agent's own laid, one object for each of main's. */
const STAGED_RUN_ON_MAC = new WeakMap<AppWorkspaceTools, AppWorkspaceTools>();

/** Lays the agent's `run_on_mac` over main's held reads of it, one object for each of main's. */
function stagedRunOnMac(held: AppWorkspaceTools): AppWorkspaceTools {
  let laid = STAGED_RUN_ON_MAC.get(held);

  if (laid === undefined) {
    laid = { ...held, [FIXTURE_AGENT_ID]: RUN_ON_MAC_HELD };
    STAGED_RUN_ON_MAC.set(held, laid);
  }

  return laid;
}

/** The Inbox profile's pull request, the reference journey's agent's, which a link beside its items opens: its number and title. */
const INBOX_PULL_REQUEST = { number: 128, title: "Invite a teammate by email" } as const;

/** Lays `rows` as one read of the agent's pull request, by its repository and number, over main's held read, one object for each of main's and workspace. */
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

/** Main's held branch reads with the agent's own laid over them, which its tab's pull request card reads (`use-agent-pull-request.ts`), one object for each of main's. */
const STAGED_PUBLISHED = new WeakMap<
  AppHeldById<AgentPullRequestAnswerView>,
  AppHeldById<AgentPullRequestAnswerView>
>();

/** What the agent published, its branch and pull request, as its tab's read of it holds it. */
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

/** The reads of the agent's pull request its tab holds, as the host would lay each. */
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

/** The overview's parts of the Inbox profile's pull request, as the agent's own read them, under its own number and title. */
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

/** Main's document as the Inbox profile draws it: the reference journey's pull request held as its Pull request tab beside an item reads it. */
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

/**
 * Main's document as an agent profile draws it: the open task's pages held
 * with the page its agent showed, as the window's read of them holds them
 * (`LIVE_READ.PAGES`), and the agent's pull request's chapters and parts
 * held as its Pull request tab's reads of them hold them
 * (`LIVE_READ.REPOSITORY_PULL_REQUEST_CHAPTERS`, `LIVE_READ.REPOSITORY_PULL_REQUEST`
 * and its siblings), what the agent published as its card reads it
 * (`LIVE_READ.PULL_REQUEST_PUBLISHED`),
 * and the agent's transcript as its tab's read of it holds it
 * (`LIVE_READ.TRANSCRIPT`), the long run's at the step it reached, and
 * where its `run_on_mac` stands as its Runs on card reads it
 * (`LIVE_READ.WORKSPACE_TOOLS`); and under the Inbox profile, the
 * reference journey's pull request as its tab beside an item reads it.
 * The same document, the very object, under any other profile.
 */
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
    staged = {
      ...held,
      [PAGE_OWNER.TASK]: { ...held[PAGE_OWNER.TASK], [taskId]: { rows: [pageLine] } },
    };
    STAGED_PAGES.set(held, staged);
  }

  return {
    ...state,
    ...(state.run.profile === RUN_PROFILE.AGENT_TERMINAL
      ? {
          account: {
            status: "signed-in",
            id: "user-ada",
            email: "dean@example.com",
            name: "Dean Stratakos",
            pictureUrl: SHOT_DEAN_PICTURE,
            provider: "github",
          } as AppStateSnapshot["account"],
        }
      : {}),
    [LIVE_READ.PAGES]: staged,
    ...(state.run.profile === RUN_PROFILE.AGENT_TERMINAL
      ? {
          [LIVE_READ.BROWSER_TABS]: {
            ...state[LIVE_READ.BROWSER_TABS],
            [BROWSER_TABS_PLACE.TASK]: {
              ...state[LIVE_READ.BROWSER_TABS][BROWSER_TABS_PLACE.TASK],
              [taskId]: { rows: [shotBrowserTab()] },
            },
            [BROWSER_TABS_PLACE.AGENT]: {
              ...state[LIVE_READ.BROWSER_TABS][BROWSER_TABS_PLACE.AGENT],
              [FIXTURE_AGENT_ID]: { rows: [shotBrowserTab()] },
            },
          },
        }
      : {}),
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

const SHOT_DEAN_PICTURE =
  "data:image/jpeg;base64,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";

/** Throwaway: the changelog picture's Browser tab, on Relay's Members page. */
export const SHOT_BROWSER_TAB_ID = "3f2a1b4c-5d6e-4f70-8a91-b2c3d4e5f607";

/** Throwaway: opens the Browser tab from the side panel's tab menu once the window stands. */
let shotOpening = false;

function shotOpenBrowserTab(): void {
  if (shotOpening || typeof document === "undefined") return;
  shotOpening = true;
  let tries = 0;
  const step = setInterval(() => {
    tries += 1;
    if (tries < 12) return;
    const item = [...document.querySelectorAll<HTMLElement>("[role=menuitem], [role=option]")].find(
      (element) => element.textContent?.includes("Members · acme · Relay"),
    );
    if (item !== undefined) {
      item.click();
      clearInterval(step);
      return;
    }
    if (tries % 8 === 0) {
      document.querySelector<HTMLElement>('button[aria-label*="panel" i]')?.click();
    }
    if (tries > 120) clearInterval(step);
  }, 250);
}

function shotBrowserTab() {
  return {
    id: SHOT_BROWSER_TAB_ID,
    agentId: FIXTURE_AGENT_ID,
    address: "https://acme.relay.dev/acme/members",
    title: "Members · acme · Relay",
    openedBy: { kind: AGENT_BROWSER_TAB_OPENER.AGENT },
    driver: null,
    createdAt: Date.now() - 6 * 60_000,
    lastActedAt: Date.now() - 2 * 60_000,
  };
}

/**
 * The side panel an agent profile opens with, from the panel the tasks
 * profiles open: the agent's pull request's tab on the profile's view, the
 * file's tab, the page's, or the agent's Terminal, or shut beside the description;
 * none under any other profile.
 */
export function agentSidePanel(
  profile: string,
  panel: SidePanelState,
  taskId: string,
): StagedSidePanel | undefined {
  const stage = AGENT_STAGES.get(profile);

  if (stage === undefined) return undefined;

  // A call's lines are the transcript's alone, so the panel beside it is shut.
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

  // The description stands in the column's Overview, so the panel beside it is shut (`agentColumnTab`).
  if ("description" in stage) return { ...panel, open: false, tab: undefined };
  if (profile === RUN_PROFILE.AGENT_TERMINAL) {
    const browser = cloudBrowserTab(SHOT_BROWSER_TAB_ID);
    shotOpenBrowserTab();

    return { ...panel, width: 900, tab: browser, openedCloudBrowsers: [SHOT_BROWSER_TAB_ID] };
  }
  const terminal = terminalTab(FIXTURE_AGENT_ID, FIXTURE_TERMINAL_TAB, "Cloud 1");

  return { ...panel, tab: terminal, terminals: [terminal] };
}

/**
 * What an agent profile answers an act with, in place of main, held in a
 * box so an act that answers nothing is told from one left to main; none
 * for a kind its tabs do not read, and under any other profile.
 */
export function agentActAnswer(
  profile: string,
  kind: PortActKind,
  payload: PortActPayload<PortActKind>,
): { readonly answer: PortActResult<PortActKind> } | undefined {
  const stage = AGENT_STAGES.get(profile);

  if (stage === undefined) return undefined;

  // Note that only the long run's hold and a live call's are the fixture's own, which write their transcripts on; any other goes to main, which holds nothing behind its closed gate, the transcript staged whole (`agentAppState`).
  if (kind === ACT_KIND.AGENTS_TRANSCRIPT && !heldOn(stage)) return undefined;
  // SAFETY: the table is keyed by kind, each answer taking that kind's payload and answering its result.
  const answer = ANSWERS[kind] as StagedAnswer<PortActKind> | undefined;

  return answer === undefined ? undefined : { answer: answer(payload, stage) };
}
