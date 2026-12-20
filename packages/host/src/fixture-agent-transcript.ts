import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_CALL_FAILURE, type AgentInboxAttachmentView } from "@repo/features/agent-view";
import {
  AGENT_ATTACHMENT_TYPE,
  AGENT_MESSAGE_LEAD,
  AGENT_SENDER,
  AGENT_STATUS,
  type AgentChangedFile,
  type AgentTranscriptMessage,
  type AgentTurnChangesAnswer,
  agentMessageReplyLine,
  CHANGED_FILE_STATUS,
} from "@repo/features/agent-wire";
import { CONVERSATION_MEDIA_TYPE } from "@repo/features/conversation-picture-wire";
import { INBOX_APPROVAL_OPTION, INBOX_ASK } from "@repo/features/inbox-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { RECORDING_MARK_KIND } from "@repo/features/recording-wire";
import type { TurnFilesSummaryView } from "@repo/features/turn-files-wire";
import { MP4_TYPE } from "@repo/features/video-signature";
import { MESSAGE_CHANNEL, MESSAGE_ROLE, type WireRecord } from "@repo/wire";
import type { AppTranscript } from "./app-state.js";
import {
  FIXTURE_APP_ICON_PNG,
  FIXTURE_PICTURE_PNG,
  FIXTURE_VIDEO_MP4,
  FIXTURE_VIDEO_WEBM,
} from "./fixture-inbox-media.js";
import { FIXTURE_PAGE } from "./fixture-stage.js";

const MINUTE = 60_000;

const TEAMMATE = { userId: "user-grace", name: "Grace Hopper" } as const;

const PREVIEW_MIGRATION = {
  key: "preview-migration",
  id: "81e2a425-6d9f-4ab7-92df-000000000002",
  title: "Run the memberships migration on preview?",
} as const;

const MESSAGING_AGENT = { id: "a4a5c748-8f6b-4c2a-b4d5-1a2b3c4d5e6f", name: "Triage manager" };
const DAY = 24 * 60 * MINUTE;

function turnFile(
  path: string,
  status: AgentChangedFile["status"],
  lines: readonly string[],
): AgentChangedFile {
  const added = lines.filter((line) => line.startsWith("+")).length;
  const removed = lines.filter((line) => line.startsWith("-")).length;
  const before = lines.length - added;
  const after = lines.length - removed;

  return {
    path,
    previousPath: null,
    status,
    additions: added,
    deletions: removed,
    patch: [`@@ -1,${before} +1,${after} @@`, ...lines].join("\n"),
    omitted: null,
  };
}

const INVITES_TURN = {
  BUILT: "fixture-invites-ask",
  REVIEWED: "fixture-invites-review",
} as const;

export const FIXTURE_TURN_CHANGES: ReadonlyMap<string, AgentTurnChangesAnswer> = new Map([
  [
    INVITES_TURN.BUILT,
    {
      truncated: false,
      files: [
        turnFile("src/members/invite.ts", CHANGED_FILE_STATUS.ADDED, [
          '+const ALREADY_A_MEMBER = "Already a member";',
          "+",
          "+export async function invite(workspaceId: string, email: string) {",
          "+  const pending = await memberships.pending(workspaceId, email);",
          "+",
          "+  return pending ?? memberships.invite(workspaceId, email);",
          "+}",
        ]),
        turnFile("src/members/memberships.ts", CHANGED_FILE_STATUS.MODIFIED, [
          " export const memberships = {",
          "-  remove: removeMember,",
          "+  remove: removeMembership,",
          "+  pending: pendingMembership,",
          "+  invite: inviteMembership,",
          " };",
        ]),
        turnFile("src/pages/invite.tsx", CHANGED_FILE_STATUS.ADDED, [
          "+export function InvitePage() {",
          '+  return <InviteForm onSent={() => notice("Invite sent")} />;',
          "+}",
        ]),
      ],
    },
  ],
  [
    INVITES_TURN.REVIEWED,
    {
      truncated: false,
      files: [
        turnFile("src/members/invite.ts", CHANGED_FILE_STATUS.MODIFIED, [
          " export async function invite(workspaceId: string, email: string) {",
          "+  if (await members.byEmail(workspaceId, email)) return ALREADY_A_MEMBER;",
          "   const pending = await memberships.pending(workspaceId, email);",
        ]),
      ],
    },
  ],
]);

function turnSummary(line: string): TurnFilesSummaryView | undefined {
  const files = FIXTURE_TURN_CHANGES.get(line)?.files;

  if (files === undefined) return undefined;

  return {
    total: files.length,
    additions: files.reduce((sum, file) => sum + file.additions, 0),
    deletions: files.reduce((sum, file) => sum + file.deletions, 0),
  };
}

function withChangedFiles(message: AgentTranscriptMessage, line: string): AgentTranscriptMessage {
  const changedFiles = turnSummary(line);

  return changedFiles === undefined ? message : { ...message, changedFiles };
}

const KEPT = {
  DIALOG: "fixture-picture-invite-dialog",
  EMAIL: "fixture-picture-invite-email",
  RECORDING: "fixture-recording-accept",
  MAIL_WINDOW: "fixture-picture-mail-window",
  MAIL_ICON: "fixture-picture-mail-icon",
} as const;

export const FIXTURE_RECORDING_ID = KEPT.RECORDING;

export const FIXTURE_DIALOG_PICTURE_ID = KEPT.DIALOG;

const MAIL_APP = { name: "Mail", bundleId: "com.apple.mail" } as const;

const EXPIRED_INVITES = {
  type: "file",
  mediaType: AGENT_ATTACHMENT_TYPE.TEXT,
  filename: "expired-invites.csv",
  url: "data:text/plain;base64,ZW1haWwsZXhwaXJlZAprYXRoZXJpbmVAZXhhbXBsZS5jb20sMjAyNi0xMS0wMgptYXJjb0BleGFtcGxlLmNvbSwyMDI2LTExLTA1Cg==",
} as const;

const INVITE_PAGE = {
  type: "file",
  mediaType: AGENT_ATTACHMENT_TYPE.PNG,
  filename: "Picture 1",
  url: `data:image/png;base64,${FIXTURE_PICTURE_PNG}`,
} as const;

function keptPicture(id: string): WireRecord {
  return { id, mediaType: AGENT_ATTACHMENT_TYPE.PNG, width: 320, height: 180, byteCount: 7549 };
}

function keptIcon(id: string): WireRecord {
  return { id, mediaType: AGENT_ATTACHMENT_TYPE.PNG, width: 64, height: 64, byteCount: 695 };
}

function readerMac(reader: { readonly userId: string; readonly name: string }): WireRecord {
  return { id: "fixture-machine-mac", name: "MacBook Pro", owner: { ...reader } };
}

export function toolPart(
  tool: string,
  callId: string,
  input: WireRecord,
  output: WireRecord,
): WireRecord {
  return { type: `tool-${tool}`, toolCallId: callId, state: "output-available", input, output };
}

export function runningPart(tool: string, callId: string, input: WireRecord): WireRecord {
  return { type: `tool-${tool}`, toolCallId: callId, state: "input-available", input };
}

function asked(
  id: string,
  at: number,
  text: string,
  sender: { readonly userId: string; readonly name: string },
  files: readonly WireRecord[] = [],
): AgentTranscriptMessage {
  return {
    id,
    role: MESSAGE_ROLE.USER,
    parts: [{ type: "text", text }, ...files],
    sentAt: at,
    sentBy: { kind: AGENT_SENDER.MEMBER, userId: sender.userId, name: sender.name },
  };
}

function agentMessage(id: string, at: number, words: string): AgentTranscriptMessage {
  return {
    id,
    role: MESSAGE_ROLE.USER,
    parts: [
      {
        type: "text",
        text: [
          `${AGENT_MESSAGE_LEAD} · ${MESSAGING_AGENT.name} to you:`,
          words,
          agentMessageReplyLine(MESSAGING_AGENT.id),
        ].join("\n\n"),
      },
    ],
    metadata: { channel: MESSAGE_CHANNEL.AGENT_MESSAGE },
    sentAt: at,
    sentBy: { name: MESSAGING_AGENT.name, agent: true, agentId: MESSAGING_AGENT.id },
  };
}

const REVIEW = {
  login: "gracehopper",
  url: "https://github.com/ada/relay/pull/128#pullrequestreview-2041",
  words:
    "Close, but an invite to an address that's already a member should say so rather than mint a second link.",
  comments: [
    {
      path: "src/members/invite.ts",
      line: 18,
      url: "https://github.com/ada/relay/pull/128#discussion_r3101",
      body: "Check `members.byEmail` before `pending(…)`, and answer *Already a member*.",
    },
    {
      path: "src/pages/invite.tsx",
      line: 42,
      url: "https://github.com/ada/relay/pull/128#discussion_r3102",
      body: "This copy should read **Invite sent** once it lands.",
    },
  ],
} as const;

function reviewed(at: number): AgentTranscriptMessage {
  return {
    id: "fixture-invites-review",
    role: MESSAGE_ROLE.USER,
    parts: [
      {
        type: "text",
        text: [
          `@${REVIEW.login} requested changes on your pull request [@#128](${REVIEW.url}).`,
          `<github-review>\n${REVIEW.words}\n</github-review>`,
          "Act on it as you judge best.",
        ].join("\n\n"),
      },
    ],
    metadata: {
      channel: MESSAGE_CHANNEL.GITHUB,
      event: "review",
      repository: "ada/relay",
      number: 128,
      url: REVIEW.url,
      by: REVIEW.login,
      verdict: "changes_requested",
      words: REVIEW.words,
      comments: REVIEW.comments,
    },
    sentAt: at,
    sentBy: { kind: AGENT_SENDER.GITHUB, name: REVIEW.login },
  };
}

function transcriptMessages(
  startedAt: number,
  reader: { readonly userId: string; readonly name: string },
): readonly AgentTranscriptMessage[] {
  return [
    asked(
      "fixture-invites-ask",
      startedAt,
      "Build teammate invitations from the description: a member invites by email, and the link joins the workspace.",
      reader,
    ),
    withChangedFiles(
      {
        id: "fixture-invites-work",
        role: MESSAGE_ROLE.ASSISTANT,
        parts: [
          { type: "step-start" },
          {
            type: "reasoning",
            text: "The description settles an invite as a pending membership, so removing a member already covers withdrawing one.",
          },
          {
            type: "text",
            text: "I'll model an invite as a **pending membership**, as the description settled, so removal covers both.",
          },
          toolPart(
            AGENT_TOOL.GREP,
            "fixture-invites-grep",
            { pattern: "memberships", path: "src" },
            { output: "src/db/schema/memberships.ts\nsrc/members/remove.ts\nsrc/members/list.ts" },
          ),
          toolPart(
            AGENT_TOOL.READ_FILE,
            "fixture-invites-read",
            { filePath: "src/db/schema/memberships.ts" },
            { content: 'export const memberships = pgTable("memberships", {…})' },
          ),
          toolPart(
            AGENT_TOOL.APPLY_PATCH,
            "fixture-invites-patch",
            {
              patchText:
                "*** Begin Patch\n*** Add File: src/members/invite.ts\n*** Add File: src/members/invite.test.ts\n*** End Patch",
            },
            { output: "Done." },
          ),
          toolPart(
            AGENT_TOOL.BASH,
            "fixture-invites-test",
            { command: "pnpm test src/members", description: "Run the members tests" },
            {
              stdout: " ✓ src/members/invite.test.ts (4 tests)\n\n Tests  4 passed",
              stderr: "",
              exitCode: 0,
            },
          ),
          { type: "step-start" },
          toolPart(
            AGENT_TOOL.SHOW_MEDIA,
            "fixture-invites-shots",
            {
              images: [
                {
                  path: "/vercel/sandbox/relay/shots/invite-dialog.png",
                  caption: "The invite dialog",
                },
                {
                  path: "/vercel/sandbox/relay/shots/invite-email.png",
                  caption: "The email it sends",
                },
              ],
            },
            { status: "accepted", pictures: [keptPicture(KEPT.DIALOG), keptPicture(KEPT.EMAIL)] },
          ),
          {
            type: "text",
            text: "The dialog takes an address and a role, and the email links back to the workspace.\n\n- An invite expires after **seven days**.\n- A used or withdrawn link reads *This invite is no longer valid*.",
          },
          toolPart(
            AGENT_TOOL.OPEN_PULL_REQUEST,
            "fixture-invites-pull-request",
            {
              head: "agent/invites",
              title: "Invite a teammate by email",
              body: "Invites by email.",
            },
            { url: "https://github.com/ada/relay/pull/128", number: 128 },
          ),
        ],
        startedAt,
        finishedAt: startedAt + 9 * MINUTE,
      },
      INVITES_TURN.BUILT,
    ),
    reviewed(startedAt + 20 * MINUTE),
    withChangedFiles(
      {
        id: "fixture-invites-review-answer",
        role: MESSAGE_ROLE.ASSISTANT,
        parts: [
          { type: "step-start" },
          toolPart(
            AGENT_TOOL.APPLY_PATCH,
            "fixture-invites-review-patch",
            {
              patchText:
                "*** Begin Patch\n*** Update File: src/members/invite.ts\n*** Update File: src/pages/invite.tsx\n*** End Patch",
            },
            { output: "Done." },
          ),
          {
            type: "text",
            text: "An invite to someone already in the workspace now answers *Already a member* and mints no link, and the dialog reads **Invite sent** once it lands.",
          },
        ],
        startedAt: startedAt + 20 * MINUTE,
        finishedAt: startedAt + 24 * MINUTE,
      },
      INVITES_TURN.REVIEWED,
    ),
    asked(
      "fixture-invites-funnel-ask",
      startedAt + 40 * MINUTE,
      "How many invites are accepted? Show me the funnel from [Picture 1], and record accepting one.",
      reader,
      [INVITE_PAGE],
    ),
    {
      id: "fixture-invites-funnel",
      role: MESSAGE_ROLE.ASSISTANT,
      parts: [
        { type: "step-start" },
        toolPart(
          AGENT_TOOL.BASH,
          "fixture-invites-count",
          {
            command: "psql -c 'select status, count(*) from invites group by status'",
            description: "Count the invites by status",
          },
          {
            stdout:
              " status   | count\n----------+------\n sent     |   120\n accepted |    71\n expired  |     9",
            stderr: "",
            exitCode: 0,
          },
        ),
        toolPart(
          AGENT_TOOL.SHOW_PAGE,
          "fixture-invites-page",
          { title: FIXTURE_PAGE.title, path: "/vercel/sandbox/relay/funnel.html" },
          {
            status: "accepted",
            page: { id: FIXTURE_PAGE.id, version: FIXTURE_PAGE.version, title: FIXTURE_PAGE.title },
          },
        ),
        toolPart(
          AGENT_TOOL.BROWSER,
          "fixture-invites-browser",
          {
            steps: [
              { action: "record" },
              { action: "click", target: "Accept invite" },
              { action: "stop_recording", caption: "Accepting an invite" },
            ],
          },
          {
            steps: [
              { action: "record" },
              { action: "click" },
              {
                action: "stop_recording",
                caption: "Accepting an invite",
                picture: {
                  id: KEPT.RECORDING,
                  mediaType: CONVERSATION_MEDIA_TYPE.WEBM,
                  width: 320,
                  height: 180,
                  byteCount: 5120,
                  marks: [
                    { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 0, text: "Open invite" },
                    { kind: RECORDING_MARK_KIND.STEP, timeMs: 0, text: "Open email link" },
                    {
                      kind: RECORDING_MARK_KIND.STEP,
                      timeMs: 900,
                      text: "Click Accept invite",
                      note: "Joins workspace",
                    },
                  ],
                },
              },
            ],
          },
        ),
        {
          type: "text",
          text: "71 of the 120 invites sent were accepted, and 9 expired. The funnel above has the rest, and the recording shows an invite accepted from its email.",
        },
      ],
      startedAt: startedAt + 40 * MINUTE,
      finishedAt: startedAt + 46 * MINUTE,
    },
    {
      id: "fixture-invites-migration",
      role: MESSAGE_ROLE.ASSISTANT,
      parts: [
        { type: "step-start" },
        {
          type: "text",
          text: "The memberships migration is ready for preview; it needs your go-ahead first.",
        },
        toolPart(
          AGENT_TOOL.POST_THREAD,
          "fixture-invites-migration-post",
          {
            key: PREVIEW_MIGRATION.key,
            title: PREVIEW_MIGRATION.title,
            body: "The migration adds `state` to `memberships`, defaulting every row to `active`. It's safe to rerun, and preview holds no real members.",
            ask: {
              type: INBOX_ASK.DECIDE,
              options: [
                { label: INBOX_APPROVAL_OPTION.APPROVE },
                { label: INBOX_APPROVAL_OPTION.DECLINE },
              ],
              recommended: INBOX_APPROVAL_OPTION.APPROVE,
            },
          },
          {
            status: "accepted",
            thread: { key: PREVIEW_MIGRATION.key, id: PREVIEW_MIGRATION.id },
            open: [],
          },
        ),
      ],
      startedAt: startedAt + 48 * MINUTE,
      finishedAt: startedAt + 49 * MINUTE,
    },
    asked(
      "fixture-invites-teammate",
      startedAt + 60 * MINUTE,
      "The digest should count pending invites separately from members.",
      TEAMMATE,
    ),
    agentMessage(
      "fixture-invites-triage-message",
      startedAt + 62 * MINUTE,
      "Grace's report says an expired invite fails with no way out. Can you take that next, and tell me once it's in review?",
    ),
    asked(
      "fixture-invites-resend-ask",
      startedAt + 70 * MINUTE,
      "Add a way to resend an invite that expired.",
      reader,
      [EXPIRED_INVITES],
    ),
    asked(
      "fixture-invites-resend-keep",
      startedAt + 71 * MINUTE,
      "Keep the old link working until the new one is sent.",
      reader,
    ),
    {
      id: "fixture-invites-resend",
      role: MESSAGE_ROLE.ASSISTANT,
      parts: [
        { type: "step-start" },
        {
          type: "text",
          text: "A resend mints a fresh link and keeps the pending membership, so the member list doesn't change.\n\n[@Grace Hopper](https://vespin.dev/personal/person/user-grace) asked for it.",
        },
        toolPart(
          AGENT_TOOL.READ_FILE,
          "fixture-invites-resend-read",
          { filePath: "src/members/invite.ts" },
          { content: "export async function invite(…)" },
        ),
        toolPart(
          AGENT_TOOL.APPLY_PATCH,
          "fixture-invites-resend-patch",
          {
            patchText: "*** Begin Patch\n*** Update File: src/members/invite.ts\n*** End Patch",
          },
          { output: "Done." },
        ),
        runningPart(AGENT_TOOL.BASH, "fixture-invites-resend-test", {
          command: "pnpm test src/members",
          description: "Run the members tests",
        }),
      ],
      startedAt: startedAt + 70 * MINUTE,
    },
  ];
}

export function fixtureAgentOlderMessages(
  startedAt: number,
  reader: { readonly userId: string; readonly name: string },
): readonly AgentTranscriptMessage[] {
  const asking = startedAt - DAY;

  return [
    asked(
      "fixture-invites-plan-ask",
      asking,
      "Before you build anything: what does the description already settle about invites?",
      reader,
    ),
    {
      id: "fixture-invites-plan",
      role: MESSAGE_ROLE.ASSISTANT,
      parts: [
        { type: "step-start" },
        toolPart(
          AGENT_TOOL.READ_FILE,
          "fixture-invites-plan-read",
          { filePath: "docs/invites.md" },
          { content: "# Invites\n\nA member invites a teammate by email…" },
        ),
        {
          type: "text",
          text: "It settles three things: an invite is a **pending membership**, its link expires after seven days, and only an owner may invite.",
        },
      ],
      startedAt: asking,
      finishedAt: asking + 2 * MINUTE,
    },
  ];
}

export function fixtureAgentTranscript(
  startedAt: number,
  reader: { readonly userId: string; readonly name: string },
  title: string,
): AppTranscript {
  return {
    messages: transcriptMessages(startedAt, reader),
    cursor: "3:0",
    word: { status: AGENT_STATUS.RUNNING, runStartedAt: startedAt, title, caughtUp: true },
    pages: 1,
  };
}

export function fixtureDigestTranscript(
  startedAt: number,
  reader: { readonly userId: string; readonly name: string },
  title: string,
): AppTranscript {
  const messages: readonly AgentTranscriptMessage[] = [
    asked(
      "fixture-digest-ask",
      startedAt,
      "Summarize what merged and what is still open this week, and post it to the team's digest.",
      reader,
    ),
    {
      id: "fixture-digest-work",
      role: MESSAGE_ROLE.ASSISTANT,
      parts: [
        { type: "step-start" },
        {
          type: "text",
          text: "Reading this week's merged pull requests before I write the digest.",
        },
        toolPart(
          AGENT_TOOL.BASH,
          "fixture-digest-merged",
          {
            command: "gh pr list --state merged --limit 50",
            description: "List this week's merged pull requests",
          },
          {
            stdout: "#131 Resend an expired invite\n#128 Invite a teammate by email",
            stderr: "",
            exitCode: 0,
          },
        ),
        { type: "text", text: "Checking the draft reads well in Mail before it goes out." },
        toolPart(
          AGENT_TOOL.COMPUTER,
          "fixture-digest-mail-read",
          { action: "get_app_state", app: MAIL_APP.name },
          {
            status: "ran",
            app: { ...MAIL_APP, icon: { picture: keptIcon(KEPT.MAIL_ICON) } },
            window: { title: "Weekly digest — Draft" },
            elements: "1 button Send\n2 text field Subject: Weekly digest\n3 text area",
            truncated: false,
            kept: { picture: keptPicture(KEPT.MAIL_WINDOW) },
            machine: readerMac(reader),
          },
        ),
        runningPart(AGENT_TOOL.COMPUTER, "fixture-digest-mail-click", {
          action: "click",
          app: MAIL_APP.name,
          target: { element_index: 2 },
        }),
      ],
      startedAt: startedAt + MINUTE,
    },
  ];

  return {
    messages,
    cursor: "1:0",
    word: { status: AGENT_STATUS.RUNNING, runStartedAt: startedAt, title, caughtUp: true },
    pages: 1,
  };
}

export function fixtureManagerTranscript(
  startedAt: number,
  reader: { readonly userId: string; readonly name: string },
  title: string,
): AppTranscript {
  const messages: readonly AgentTranscriptMessage[] = [
    asked(
      "fixture-manager-ask",
      startedAt,
      "Get the invitations work ready to ship this week, and tell me what's left.",
      reader,
    ),
    {
      id: "fixture-manager-turn",
      role: MESSAGE_ROLE.ASSISTANT,
      parts: [
        { type: "step-start" },
        {
          type: "reasoning",
          text: "Ada wants to know what stands between the invitations work and a release this week. The invitations agent opened its pull request an hour ago, so I'll check its checks and what the task still lists before I answer.",
        },
        { type: "text", text: "Reading the invitations task before I answer." },
        toolPart(
          AGENT_TOOL.READ_TASK,
          "fixture-manager-read-task",
          { taskId: "Teammate invitations" },
          { status: "accepted" },
        ),
        toolPart(
          AGENT_TOOL.SEND_TO_USER,
          "fixture-manager-said-plan",
          { text: "On it. The invitations agent has its pull request open and its tests pass." },
          { status: "accepted" },
        ),
        toolPart(
          AGENT_TOOL.SEND_TO_USER,
          "fixture-manager-said-left",
          {
            text: "Left before it ships: a Resend button on pending invites, and the audit log line. I'll tell you once both land.",
          },
          { status: "accepted" },
        ),
        {
          type: "reasoning",
          text: "Both items are small. I'll ask the invitations agent to take them on its branch and wake when its checks finish.",
        },
      ],
      startedAt: startedAt + MINUTE,
      finishedAt: startedAt + 4 * MINUTE,
    },
  ];

  return {
    messages,
    cursor: "1:0",
    word: { status: AGENT_STATUS.COMPLETED, runStartedAt: startedAt, title, caughtUp: true },
    pages: 1,
  };
}

const STREAMED_EXCHANGES = 25;

const CHANGES_PER_CALL = 30;

const WORDS_PER_CHANGE = 3;

const CALLS_PER_SEND = 3;

const STREAMED_SEQ = 100;

const STREAMED_WORDS =
  "Checking the invitations branch against main before the release goes out, then reading its checks, the task's open threads, and the audit log's line so nothing is left behind once it merges.".split(
    " ",
  );

const STREAMED_TURN = "fixture-manager-streamed-turn";

export interface StreamedManager {
  readonly transcript: AppTranscript;
  readonly chat: readonly ManagerChatLiveMessage[];
}

function streamedRow(
  seq: number,
  at: number,
  text: string,
  author: { readonly userId: string | null; readonly name: string },
  turnId: string | null,
): ManagerChatLiveMessage {
  return {
    id: `fixture-streamed-chat-${seq}`,
    clientKey: `fixture-streamed-chat-${seq}`,
    seq,
    authorKind: author.userId === null ? MANAGER_CHAT_AUTHOR.AGENT : MANAGER_CHAT_AUTHOR.PERSON,
    authorUserId: author.userId,
    authorName: author.name,
    text,
    attachments: [],
    threadRoot: null,
    broadcast: false,
    turnId,
    lineId: null,
    createdAt: at,
    editedAt: null,
  };
}

export function fixtureStreamedManager(
  held: AppTranscript,
  startedAt: number,
  reader: { readonly userId: string; readonly name: string },
  managerName: string,
  changes: number,
): StreamedManager {
  const manager = { userId: null, name: managerName };

  const exchanges = Array.from({ length: STREAMED_EXCHANGES }, (_, at) => {
    const askedAt = startedAt + (10 + at * 2) * MINUTE;
    const ask = `Where does item ${at + 1} of the release list stand?`;
    const answer = `Item ${at + 1} is done: its pull request merged, its checks passed on main, and **nothing** waits on you for it.`;
    const turnId = `fixture-streamed-turn-${at}`;

    const turn: AgentTranscriptMessage = {
      id: turnId,
      role: MESSAGE_ROLE.ASSISTANT,
      parts: [
        { type: "step-start" },
        { type: "text", text: `Reading item ${at + 1}'s task before I answer.` },
        toolPart(
          AGENT_TOOL.READ_TASK,
          `${turnId}-read`,
          { taskId: `Release item ${at + 1}` },
          { status: "accepted" },
        ),
        toolPart(
          AGENT_TOOL.SEND_TO_USER,
          `${turnId}-said`,
          { text: answer },
          { status: "accepted" },
        ),
      ],
      startedAt: askedAt + MINUTE / 2,
      finishedAt: askedAt + MINUTE,
    };

    return {
      messages: [asked(`fixture-streamed-ask-${at}`, askedAt, ask, reader), turn],
      rows: [
        streamedRow(STREAMED_SEQ + at * 2, askedAt, ask, reader, null),
        streamedRow(STREAMED_SEQ + at * 2 + 1, askedAt + MINUTE, answer, manager, turnId),
      ],
    };
  });

  const turnAt = startedAt + (10 + STREAMED_EXCHANGES * 2) * MINUTE;
  const calls = Math.floor(changes / CHANGES_PER_CALL);
  const within = (changes % CHANGES_PER_CALL) + 1;

  const landed = Array.from({ length: calls }, (_, call) => {
    const sends = call % CALLS_PER_SEND === CALLS_PER_SEND - 1;
    const said = `Step ${call + 1} of the release check is done.`;

    return {
      parts: [
        { type: "text", text: STREAMED_WORDS.join(" ") },
        sends
          ? toolPart(
              AGENT_TOOL.SEND_TO_USER,
              `${STREAMED_TURN}-${call}`,
              { text: said },
              { status: "accepted" },
            )
          : toolPart(
              AGENT_TOOL.READ_TASK,
              `${STREAMED_TURN}-${call}`,
              { taskId: `Release check ${call + 1}` },
              { status: "accepted" },
            ),
      ],
      row: sends
        ? [
            streamedRow(
              STREAMED_SEQ + STREAMED_EXCHANGES * 2 + call,
              turnAt + call * MINUTE,
              said,
              manager,
              STREAMED_TURN,
            ),
          ]
        : [],
    };
  });

  const growing = Array.from(
    { length: within * WORDS_PER_CHANGE },
    (_, at) => STREAMED_WORDS[at % STREAMED_WORDS.length],
  );

  const streaming: AgentTranscriptMessage = {
    id: STREAMED_TURN,
    role: MESSAGE_ROLE.ASSISTANT,
    parts: [
      { type: "step-start" },
      ...landed.flatMap((call) => call.parts),
      { type: "text", text: growing.join(" ") },
    ],
    startedAt: turnAt,
  };

  const messages = [
    ...held.messages,
    ...exchanges.flatMap((exchange) => exchange.messages),
    asked(
      "fixture-streamed-turn-ask",
      turnAt - MINUTE,
      "Run the release check end to end.",
      reader,
    ),
    streaming,
  ];

  const { word } = held;

  return {
    transcript: {
      ...held,
      messages,
      ...(word === undefined ? undefined : { word: { ...word, status: AGENT_STATUS.RUNNING } }),
    },
    chat: [
      ...exchanges.flatMap((exchange) => exchange.rows),
      ...landed.flatMap((call) => call.row),
    ].toReversed(),
  };
}

const FIXTURE_LONG_LATEST =
  "Rounding is settled: every total now rounds half-cents to even, as the bank's statements do.";

const LONG_ASKS = [
  "Where do totals round today?",
  "Compare with https://ledger.example.com/statements/2026/11/reconciliation?account=operating-usd&view=line-items&rounding=half-even&include=adjustments,fees,refunds",
  "Does ROUNDING_MODE_HALF_EVEN_FOR_EVERY_LEDGER_TOTAL_AND_EVERY_INVOICE_LINE need a flag of its own?",
  "Show me the cases the tests cover, side by side.",
  "What does the invoice's tax line do with a half cent?",
  "Which reports read the rounded totals?",
  "Can the old totals be recomputed without a migration?",
  "Write down what changes for a customer reading their statement.",
  "Run the whole ledger suite once more.",
  "Anything left before this is settled?",
] as const;

function briefPart(n: number): string {
  return [
    `## ${n}. Read the last 24 hours`,
    "- Pull requests opened in the last 24 hours, each read for its comments, reviews and check runs, and classed as reviewed by another bot, by ours, both, or neither; use a script, not one call per thought.",
    "- Our automation's runs, newest first: count the runs that reviewed, stopped at step 0 and why, were skipped and why, and failed.",
    "- How every bot's findings fared over the last 72 hours: whether a later commit fixed each, the author pushed back, or it was ignored.",
    "",
    "Never widen what it reviews without the numbers to back it; a false finding costs a round, since a merge waits on every thread.",
  ].join("\n");
}

const LONG_BRIEF = [
  "Long brief: check that every pull request gets a code review from someone, and tune the reviewer from how its findings fared.",
  ...Array.from({ length: 24 }, (_, n) => briefPart(n + 1)),
  "End of the long brief.",
].join("\n\n");

const LONG_ANSWERS = [
  "Totals round in `src/ledger/total.ts`, half-cents **up**, through one helper every report shares. Invoices call the same helper per line, then sum, so an invoice can come out a cent off the ledger's own total.",
  "That statement rounds half-cents to even. Here is the helper as it stands:\n\n```ts\nexport function roundCents(amountInMillicents: number, mode: RoundingMode = ROUNDING_MODE.HALF_UP): number { return mode === ROUNDING_MODE.HALF_UP ? Math.floor(amountInMillicents / 10 + 0.5) : roundHalfEven(amountInMillicents / 10); }\n```\n\nSwitching the default to half-even matches the bank.",
  "No flag: the ledger has one rounding rule, and a flag would let two reports disagree again. The mode stays a parameter for the tests alone.",
  "| Amount | Half up | Half even | Bank | Invoice line | Ledger total |\n| --- | --- | --- | --- | --- | --- |\n| 0.125 | 0.13 | 0.12 | 0.12 | 0.13 | 0.12 |\n| 0.135 | 0.14 | 0.14 | 0.14 | 0.14 | 0.14 |\n| 2.675 | 2.68 | 2.68 | 2.68 | 2.68 | 2.68 |\n| 1.005 | 1.01 | 1.00 | 1.00 | 1.01 | 1.00 |",
  "It rounds per line, then sums, so three lines can come to a cent more than the tax on the total. Once tax rounds once on the total, the two agree.",
  "The monthly statement, the revenue report, and the customer export. All three read `total.ts`, so they move together.",
  "Yes. Totals are computed on read from the stored millicents, so nothing stored changes; only what a report shows does.",
  "A customer may see a total one cent lower where a half cent used to round up. No balance changes, since balances are kept unrounded.",
  "All 412 ledger tests pass, with six new cases for half-cents at each boundary.",
] as const;

export function fixtureLongTranscript(
  startedAt: number,
  reader: { readonly userId: string; readonly name: string },
  title: string,
): AppTranscript {
  const turns = LONG_ASKS.flatMap((ask, turn): readonly AgentTranscriptMessage[] => {
    const at = startedAt + turn * 6 * MINUTE;
    const answer = LONG_ANSWERS[turn] ?? FIXTURE_LONG_LATEST;

    return [
      asked(`fixture-rounding-ask-${turn}`, at, ask, reader),
      {
        id: `fixture-rounding-answer-${turn}`,
        role: MESSAGE_ROLE.ASSISTANT,
        parts: [{ type: "step-start" }, { type: "text", text: answer }],
        startedAt: at + MINUTE,
        finishedAt: at + 2 * MINUTE,
      },
    ];
  });

  const messages = [
    asked("fixture-rounding-brief", startedAt - MINUTE, LONG_BRIEF, TEAMMATE),
    ...turns,
  ];

  return {
    messages,
    cursor: `${messages.length}:0`,
    word: { status: AGENT_STATUS.COMPLETED, runStartedAt: startedAt, title, caughtUp: true },
    pages: 1,
  };
}

export function fixtureAgentPicture(
  pictureId: string,
  playable: string | undefined,
): AgentInboxAttachmentView {
  if (pictureId === KEPT.DIALOG || pictureId === KEPT.EMAIL || pictureId === KEPT.MAIL_WINDOW) {
    return { contentType: AGENT_ATTACHMENT_TYPE.PNG, base64: FIXTURE_PICTURE_PNG };
  }

  if (pictureId === KEPT.MAIL_ICON) {
    return { contentType: AGENT_ATTACHMENT_TYPE.PNG, base64: FIXTURE_APP_ICON_PNG };
  }

  if (pictureId === KEPT.RECORDING) {
    return playable === MP4_TYPE
      ? { contentType: MP4_TYPE, base64: FIXTURE_VIDEO_MP4 }
      : { contentType: CONVERSATION_MEDIA_TYPE.WEBM, base64: FIXTURE_VIDEO_WEBM };
  }

  return { failure: AGENT_CALL_FAILURE.NOT_FOUND };
}
