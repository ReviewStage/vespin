import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  AGENT_SENDER,
  AGENT_STATUS,
  type AgentSummary,
  type AgentTranscriptMessage,
} from "@repo/features/agent-wire";
import { INBOX_REPLY, inboxAnswerMessage, inboxThreadMessage } from "@repo/features/inbox-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  CARRY_ON_REASON,
  MESSAGE_CHANNEL,
  MESSAGE_ROLE,
  THREAD_LINE_EVENT,
  type WireRecord,
} from "@repo/wire";
import type { AppTranscript } from "./app-state.js";
import { FIXTURE_IDS, FIXTURE_PAGE } from "./fixture-stage.js";

const MINUTE = 60_000;

export const FIXTURE_STEERED_AGENT_ID = "9d3b6f21-4c8a-4e7d-b1f5-3a6c9e2d8b40";

const TITLE = "Sign the invite email";

const TEAMMATE = { userId: "user-charles", name: "Charles Pan" } as const;

const THREAD = {
  LIMITS: {
    id: "81e2a425-6d9f-4ab7-92df-000000000003",
    key: "invite-limits",
    title: "Invite limits",
  },
  EXPIRED: {
    id: "81e2a425-6d9f-4ab7-92df-000000000005",
    key: "expired-copy",
    title: "What the expired invite page says",
  },
} as const;

const COMMENT_THREAD = "fixture-steered-comment";

const WAKEUP_PROMPT = "Check the preview deploy and send a test invite.";

const CONFLICT_PROMPT = "Pull request #131 conflicts with main. Merge main in and push.";

const WORDS = {
  LIMITS: "Ten pending invites per member is plenty; owners can lift it.",
  COMMENT: "Nine expired is more than I expected. Is the seven-day window too short?",
  SLACK: "Can the invite email say who sent it? Ours read like spam.",
} as const;

const CARRY_ON_PROMPT = `From ${PRODUCT_NAME}: your previous turn was interrupted before it ended: your run stopped answering before the turn ended. Nothing was sent to you meanwhile. If your sandbox expired meanwhile, you are on a fresh one: files you had not pushed to your branch were lost with the old one, so rebuild what your branch lacks before you go on. Whatever that turn had under way may be half done: check the state of your work first, your files, your branch, and any command or background task it had running, then carry on from where it stopped. If it had finished, say so and end your turn.`;

type Sender = NonNullable<AgentTranscriptMessage["sentBy"]>;

function steered(
  id: string,
  at: number,
  text: string,
  metadata: WireRecord,
  sentBy: Sender,
): AgentTranscriptMessage {
  return {
    id,
    role: MESSAGE_ROLE.USER,
    parts: [{ type: "text", text }],
    metadata,
    sentAt: at,
    sentBy,
  };
}

function turn(id: string, from: number, to: number, parts: readonly WireRecord[]) {
  return {
    id,
    role: MESSAGE_ROLE.ASSISTANT,
    parts: [{ type: "step-start" }, ...parts],
    startedAt: from,
    finishedAt: to,
  } satisfies AgentTranscriptMessage;
}

export function fixtureSteeredAgent(base: AgentSummary): AgentSummary {
  return { ...base, id: FIXTURE_STEERED_AGENT_ID, title: TITLE, status: AGENT_STATUS.COMPLETED };
}

export function fixtureSteeredTranscript(
  startedAt: number,
  reader: { readonly userId: string; readonly name: string },
): AppTranscript {
  const at = (minutes: number) => startedAt + minutes * MINUTE;
  const own: Sender = { kind: AGENT_SENDER.MEMBER, userId: reader.userId, name: reader.name };
  const teammate: Sender = { kind: AGENT_SENDER.MEMBER, ...TEAMMATE };
  const self: Sender = { name: TITLE, agent: true, agentId: FIXTURE_STEERED_AGENT_ID };

  const messages: readonly AgentTranscriptMessage[] = [
    steered(
      "fixture-steered-ask",
      at(0),
      "Make the invite email say who sent it.",
      { channel: MESSAGE_CHANNEL.TYPED },
      own,
    ),
    turn("fixture-steered-answer", at(0), at(4), [
      { type: "text", text: "The email now opens on who invited them, by name and workspace." },
    ]),
    steered(
      "fixture-steered-thread",
      at(10),
      inboxThreadMessage(THREAD.LIMITS, WORDS.LIMITS),
      {
        channel: MESSAGE_CHANNEL.THREAD,
        event: THREAD_LINE_EVENT.MESSAGE,
        item_id: THREAD.LIMITS.id,
      },
      teammate,
    ),
    steered(
      "fixture-steered-answer-line",
      at(11),
      inboxAnswerMessage(THREAD.EXPIRED, {
        reply: INBOX_REPLY.CHOSE,
        choices: ["Offer a resend"],
        note: "And name who invited them.",
      }),
      {
        channel: MESSAGE_CHANNEL.THREAD,
        event: THREAD_LINE_EVENT.ANSWER,
        item_id: THREAD.EXPIRED.id,
      },
      own,
    ),
    steered(
      "fixture-steered-comment",
      at(12),
      [
        `${reader.name} sent you a comment thread on the page "${FIXTURE_PAGE.title}" of the task "Teammate invitations" to answer (thread ${COMMENT_THREAD}).`,
        "",
        `${reader.name}: ${WORDS.COMMENT}`,
        "",
        "Answer it on the thread.",
      ].join("\n"),
      {
        channel: MESSAGE_CHANNEL.COMMENT,
        thread_id: COMMENT_THREAD,
        task_id: FIXTURE_IDS.TASK,
        quote: "Expired 9",
        words: WORDS.COMMENT,
        page_id: FIXTURE_IDS.PAGE,
        page_title: FIXTURE_PAGE.title,
      },
      own,
    ),
    steered(
      "fixture-steered-slack",
      at(13),
      `${TEAMMATE.name} wrote to you in Slack:\n\n${WORDS.SLACK}`,
      {
        channel: MESSAGE_CHANNEL.SLACK,
        words: WORDS.SLACK,
        url: "https://reviewstage.slack.com/archives/C0FIXTURE/p1760000000000100",
      },
      teammate,
    ),
    turn("fixture-steered-wait", at(13), at(14), [
      { type: "text", text: "I'll look again once preview has deployed the sender line." },
      {
        type: `tool-${AGENT_TOOL.SCHEDULE_WAKEUP}`,
        toolCallId: "fixture-steered-wakeup",
        state: "output-available",
        input: { delaySeconds: 300, prompt: WAKEUP_PROMPT },
        output: { status: "accepted", wakeup: { delaySeconds: 300 } },
      },
    ]),
    steered("fixture-steered-woke", at(19), WAKEUP_PROMPT, { channel: MESSAGE_CHANNEL.APP }, self),
    turn("fixture-steered-cut", at(19), at(20), [
      { type: "text", text: "Preview has the sender line. Sending a test invite now." },
    ]),
    steered(
      "fixture-steered-carry-on",
      at(21),
      CARRY_ON_PROMPT,
      { channel: MESSAGE_CHANNEL.CARRY_ON, reason: CARRY_ON_REASON.RUNNER_LOST },
      { kind: AGENT_SENDER.APP, name: PRODUCT_NAME },
    ),
    turn("fixture-steered-carried", at(21), at(23), [
      { type: "text", text: "The test invite went out on preview, signed by who sent it." },
    ]),
    steered(
      "fixture-steered-conflict",
      at(30),
      CONFLICT_PROMPT,
      { channel: MESSAGE_CHANNEL.APP },
      { kind: AGENT_SENDER.APP, name: PRODUCT_NAME },
    ),
    turn("fixture-steered-merged", at(30), at(32), [
      { type: "text", text: "Merged main in, and the sender line still reads right." },
    ]),
  ];

  return {
    messages,
    cursor: `${messages.length}:0`,
    word: { status: AGENT_STATUS.COMPLETED, runStartedAt: startedAt, title: TITLE, caughtUp: true },
    pages: 1,
  };
}
