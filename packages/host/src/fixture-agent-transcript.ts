/**
 * fixture-agent-transcript.ts -- the transcripts the Inbox fixture's agents hold: the invitations agent's, long enough to scroll, with its words, its thinking, its calls, a thread it posted whose ask waits on the reader, a teammate's review GitHub steered in, a file the account sent, the pictures and the recording it showed, the page it showed, and the pull request it opened, still at work on its last turn; the rounding agent's, ten finished turns with wide words; the digest agent's short run, which reads its draft in an app on the reader's Mac, still at work; and the release Manager's short chat.
 *
 * The Inbox fixture lays it on the document where the host holds an
 * agent's transcript (`LIVE_READ.TRANSCRIPT`), so the panel's agent page
 * and the iPhone's draw it as they draw a live one, and answers the
 * pictures it names by their ids (`fixtureAgentPicture`). Its page is the
 * one the fixture stages for the task (`FIXTURE_PAGE`), which the host
 * answers in a fixture run. Every word, path, and number here is invented.
 */

import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_CALL_FAILURE, type AgentInboxAttachmentView } from "@repo/features/agent-view";
import {
  AGENT_ATTACHMENT_TYPE,
  AGENT_MESSAGE_LEAD,
  AGENT_SENDER,
  AGENT_STATUS,
  type AgentTranscriptMessage,
  agentMessageReplyLine,
} from "@repo/features/agent-wire";
import { CONVERSATION_MEDIA_TYPE } from "@repo/features/conversation-picture-wire";
import { INBOX_APPROVAL_OPTION, INBOX_ASK } from "@repo/features/inbox-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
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

/** The teammate whose line reaches the invitations agent, one of the fixture's workspace members. */
const TEAMMATE = { userId: "user-grace", name: "Grace Hopper" } as const;

/** The invitations agent's open thread asking whether to run the memberships migration on preview, by the key and the id `fixture-inbox.ts` gives it (`fixtureId(2)`), which this file cannot import, since that one imports it; a short turn's post of it, before the account's last lines, stands as the ask's own card while it waits on the reader. */
const PREVIEW_MIGRATION = {
  key: "preview-migration",
  id: "81e2a425-6d9f-4ab7-92df-000000000002",
  title: "Run the memberships migration on preview?",
} as const;

/** The agent that sends the invitations agent a message: the fixture's digest agent, by the id `fixture-inbox.ts` gives it (`AGENT.DIGEST`), which this file cannot import, since that one imports it. */
const MESSAGING_AGENT = { id: "6fc08203-4b7d-4e95-90bd-7c8d9eafb0c6", name: "Weekly digest email" };
const DAY = 24 * 60 * MINUTE;

/** The pictures and the recording the agent showed, by the ids the service kept them under. */
const KEPT = {
  DIALOG: "fixture-picture-invite-dialog",
  EMAIL: "fixture-picture-invite-email",
  RECORDING: "fixture-recording-accept",
  MAIL_WINDOW: "fixture-picture-mail-window",
  MAIL_ICON: "fixture-picture-mail-icon",
} as const;

/** The recording the fixture's agent showed, by the id the service kept it under, which a rig run may serve over HTTP (`-mediaOrigin`). */
export const FIXTURE_RECORDING_ID = KEPT.RECORDING;

/** The invite dialog's still the fixture's agent showed, by the id the service kept it under, which any agent's pictures serve in a fixture run (`fixtureAgentPicture`). */
export const FIXTURE_DIALOG_PICTURE_ID = KEPT.DIALOG;

/** The mail app the digest agent reads its draft in on the reader's Mac, as the Mac names it. */
const MAIL_APP = { name: "Mail", bundleId: "com.apple.mail" } as const;

/** The file the account sent with its ask to resend an expired invite: the invites that expired, as a short CSV sent as plain text as every text file is, so a sent line's file chip has a text file to count the lines of. */
const EXPIRED_INVITES = {
  type: "file",
  mediaType: AGENT_ATTACHMENT_TYPE.TEXT,
  filename: "expired-invites.csv",
  url: "data:text/plain;base64,ZW1haWwsZXhwaXJlZAprYXRoZXJpbmVAZXhhbXBsZS5jb20sMjAyNi0xMS0wMgptYXJjb0BleGFtcGxlLmNvbSwyMDI2LTExLTA1Cg==",
} as const;

/** The picture the account sent with its ask for the funnel, named by its marker in the words, so a sent line's picture chip has a picture to draw. */
const INVITE_PAGE = {
  type: "file",
  mediaType: AGENT_ATTACHMENT_TYPE.PNG,
  filename: "Picture 1",
  url: `data:image/png;base64,${FIXTURE_PICTURE_PNG}`,
} as const;

/** The fixture's picture as the service keeps one: a screenshot-sized PNG. */
function keptPicture(id: string): WireRecord {
  return { id, mediaType: AGENT_ATTACHMENT_TYPE.PNG, width: 320, height: 180, byteCount: 7549 };
}

/** The app's icon as the service keeps one: a 64 by 64 PNG. */
function keptIcon(id: string): WireRecord {
  return { id, mediaType: AGENT_ATTACHMENT_TYPE.PNG, width: 64, height: 64, byteCount: 695 };
}

/** The reader's Mac, as a computer call's answer names the machine it ran on. */
function readerMac(reader: { readonly userId: string; readonly name: string }): WireRecord {
  return { id: "fixture-machine-mac", name: "MacBook Pro", owner: { ...reader } };
}

/** A tool's call as the transcript stores it, answered. */
function toolPart(tool: string, callId: string, input: WireRecord, output: WireRecord): WireRecord {
  return { type: `tool-${tool}`, toolCallId: callId, state: "output-available", input, output };
}

/** A tool's call as the transcript stores it while it still runs. */
function runningPart(tool: string, callId: string, input: WireRecord): WireRecord {
  return { type: `tool-${tool}`, toolCallId: callId, state: "input-available", input };
}

/** The account's line asking for a turn, `at` milliseconds into the run, with the files it sent after its words. */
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

/** Another agent's message to this one, `at` milliseconds into the run, as `message_agent` writes it: its head naming who sent it, its words, and the line telling the agent how to answer. */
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

/** The review a teammate left on the agent's pull request, as GitHub's line steers it into the agent: their words and two inline comments, which the transcript folds under the card's head. */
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

/** The review as the agent read it, `at` milliseconds into the run: what GitHub said, fenced, under the line that names it, as the service words a wake. */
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

/**
 * The transcript, its instants counted from `startedAt`, its turns written
 * by `reader`, the account the fixture signs in as: the ask that began the
 * run and the agent's work on it, the dialog and its email shown and its
 * pull request opened; a teammate's review of it, which GitHub's line
 * steers in, and the agent's answer; a second
 * ask, answered with the funnel's page and a recording of an invite
 * accepted; a teammate's line and another agent's message, which a
 * transcript stands at its leading edge under their senders, the reader's
 * own alone trailing; and a third ask, sent as two lines a minute apart,
 * the agent is still working on, its last call running.
 */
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
        // Note that the pull request is the one the fixture's task list holds for this agent (`fixture-inbox.ts`'s `INVITES_PULL_REQUEST`).
        toolPart(
          AGENT_TOOL.OPEN_PULL_REQUEST,
          "fixture-invites-pull-request",
          { head: "agent/invites", title: "Invite a teammate by email", body: "Invites by email." },
          { url: "https://github.com/ada/relay/pull/128", number: 128 },
        ),
      ],
      startedAt,
      finishedAt: startedAt + 9 * MINUTE,
    },
    reviewed(startedAt + 20 * MINUTE),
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
      "fixture-invites-digest-message",
      startedAt + 62 * MINUTE,
      "I'm adding pending invites to the weekly digest. Does an invite keep its id when it's resent?",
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
          // Note that a person's chip leads the reply's last line, so `person.yaml` holds it inside a message the agent page wraps in its own long-press menu.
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

/**
 * The page older than the transcript's first, as a read below it answers:
 * the account's ask that came before the run, a day earlier, and the agent's
 * answer, which settled what an invite is before the work began.
 */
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

/** The transcript as the host holds it once read, every turn caught up, the last still running. */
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

/**
 * The digest agent's transcript, its instants counted from `startedAt`: the
 * weekly digest automation's prompt, which began the run, and the agent's
 * turn on it, which reads its draft in Mail on the reader's Mac, still at
 * work on its last call there, so the page an automation's run opens draws
 * a transcript, and a computer call's row, icon, and window stand drawn.
 */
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
        // Note that the read keeps the app's icon and its window, which a computer call's row wears and its body holds, and the click after it, still running, kept none, so its row wears the icon the read kept.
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

/**
 * The release Manager's transcript, its instants counted from `startedAt`:
 * the account's ask, then a turn that thought, read a task, wrote words of
 * its own, and sent the account two messages (`chat_send`), which its
 * page draws as its chat, the rest a press away under each message
 * (`@repo/features/manager-chat`).
 */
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

/** How many exchanges a streamed Manager's chat holds before its turn, each the account's ask and the Manager's answer: a chat's whole first page, as a Manager that has worked a while opens on (`MANAGER_CHAT_PAGE`). */
const STREAMED_EXCHANGES = 25;

/** How many changes of the streamed turn each of its calls spans: its words grow a few at a time, then the call lands and the next words start. */
const CHANGES_PER_CALL = 30;

/** How many words each change of the streamed turn adds, as a model's text delta carries a few. */
const WORDS_PER_CHANGE = 3;

/** Every how many calls of the streamed turn one is a message to the account, which lands in its chat as a row. */
const CALLS_PER_SEND = 3;

/** Where the streamed chat's rows number from, past every row the fixture stages, so each stands newer. */
const STREAMED_SEQ = 100;

/** The words the streamed turn writes before each call, a few at a time. */
const STREAMED_WORDS =
  "Checking the invitations branch against main before the release goes out, then reading its checks, the task's open threads, and the audit log's line so nothing is left behind once it merges.".split(
    " ",
  );

/** The id the streamed turn is kept under, which its messages to the account name. */
const STREAMED_TURN = "fixture-manager-streamed-turn";

/** A Manager's transcript and chat as a fixture run that streams its turn stands them. */
export interface StreamedManager {
  readonly transcript: AppTranscript;
  /** The chat's rows the stream adds, newest first, as a chat's page holds them. */
  readonly chat: readonly ManagerChatLiveMessage[];
}

/** One row of the streamed Manager's chat. */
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

/**
 * A Manager at work, its instants counted from `startedAt`, as a fixture run
 * that streams its turn stands it after `changes` changes: `held`'s
 * transcript, then a chat's first page of exchanges, each the account's ask
 * and a turn that read a task and answered in the chat, then its newest
 * turn still running, whose words grow a few at a time, a call landing every
 * `CHANGES_PER_CALL` changes and every third call a message to the account,
 * which lands in the chat, as the service's deltas move a turn. Note that
 * each change is a new transcript, as each delta the host lays is.
 */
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

  // Note that the words run on past the sentence, from its start again, so every change of a call's thirty grows them and none is the document as it stood, which the store would drop.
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
    // Note that the rows are laid oldest first and then turned newest first, so a message the turn sends lands at the chat's end, under the exchanges, as a live one does.
    chat: [
      ...exchanges.flatMap((exchange) => exchange.rows),
      ...landed.flatMap((call) => call.row),
    ].toReversed(),
  };
}

/** The rounding agent's last words, which its page opens on. */
const FIXTURE_LONG_LATEST =
  "Rounding is settled: every total now rounds half-cents to even, as the bank's statements do.";

/** What the account asked the rounding agent, turn by turn, before its last turn: words long enough to wrap, a link no line holds, and a name with no break in it. */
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

/** One part of the teammate's brief that opens the rounding agent's run, numbered `n`: a heading, its points, and a closing line. */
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

/** The teammate's brief that opens the rounding agent's run, as long as an automation's prompt runs (about 13,000 characters), which stands thousands of points tall far above the page's newest row. */
const LONG_BRIEF = [
  "Long brief: check that every pull request gets a code review from someone, and tune the reviewer from how its findings fared.",
  ...Array.from({ length: 24 }, (_, n) => briefPart(n + 1)),
  "End of the long brief.",
].join("\n\n");

/** What the rounding agent answered each ask, in Markdown as an agent writes: some of it a code block whose lines run long, and a table wider than a phone. */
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

/** The rounding agent's run, a teammate's long brief and then ten turns, finished, its last words its last row: a transcript long enough that its page opens far below its first row, with a row thousands of points tall at its head, long links, a wide code block, and a wide table among its words. */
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

/** A picture or the recording the transcript names, by its id, as the host answers one read, the recording as its MP4 copy to a reader that plays MP4, as the service answers one it keeps a copy of; that it is not found for any other. */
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
