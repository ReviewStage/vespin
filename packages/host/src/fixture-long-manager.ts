import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  AGENT_MESSAGE_LEAD,
  AGENT_SENDER,
  AGENT_STATUS,
  type AgentTranscriptMessage,
  agentMessageReplyLine,
} from "@repo/features/agent-wire";
import {
  MANAGER_CHAT_AUTHOR,
  MANAGER_CHAT_PAGE,
  type ManagerChatLiveMessage,
} from "@repo/features/manager-chat-live";
import { TRANSCRIPT_WINDOW } from "@repo/features/transcript-window";
import { MESSAGE_CHANNEL, MESSAGE_ROLE, type WireRecord } from "@repo/wire";
import type { AppManagerChat, AppTranscript } from "./app-state.js";

const MINUTE = 60_000;

const TURN_EVERY = 20 * MINUTE;

const CALLS_PER_TURN = 24;

const TURNS = TRANSCRIPT_WINDOW / 2;

const WORKERS = [
  { id: "0d1f6a52-7c41-4b0e-9d8a-3e5f7a9b1c20", title: "Picture load speed" },
  { id: "1e2a7b63-8d52-4c1f-ae9b-4f6a8b0c2d31", title: "Paged reads and catch-up" },
  { id: "2f3b8c74-9e63-4d2a-bf0c-5a7b9c1d3e42", title: "iPad menu bar polish" },
  { id: "3a4c9d85-af74-4e3b-80d1-6b8c0d2e4f53", title: "Simulator queue" },
] as const;

const ASKS = [
  "Where does the release stand? Anything blocked on me?",
  "The Tasks list froze for a second after launch on the last build. Can someone look at it?",
  "Which of the open pull requests can merge tonight?",
  "Please hold the native builds until the disk check passes.",
  "What did the picture timing run show?",
] as const;

const REPORTS = [
  "The timing run finished: the first page drew in 410 ms on the quiet account, against 1.9 s with catch-up running beside it. Frames and traces are on the branch's assets, under the run's own folder.",
  "Rebased onto main and pushed. Checks are running; the only change since the last head is the review fix to the provider, which wraps the composer too now.",
  "The native build failed at the signing step: the profile on the build machine expired overnight. Nothing in the branch changed. I need someone with access to renew it.",
  "Merged. The queue took it on the first try. I closed the follow-up issue it fixed and moved the task to Done.",
] as const;

const THOUGHT =
  "Three things are moving at once: the timing run, the rebuild, and the review on the picture work. The run's numbers decide whether the rebuild is worth its place in the queue, so I'll read where each agent stands before I move anything, then answer the reader with what is settled and what still waits on someone.";

const WORDS = [
  "Reading where each agent stands first.",
  "The run has landed; checking its numbers against the last one.",
  "Asking the queue where the rebuild sits now.",
  "Noting what changed in the task's description.",
] as const;

const READ_PAGE = Array.from(
  { length: 12 },
  (_, n) =>
    `Said: step ${n + 1} of the run is done. The frames for it are under its folder, and the timing for each flow is in its log, with the slowest flow first and the build it ran on named at its head.`,
).join("\n");

const MAC_OUTPUT = Array.from(
  { length: 30 },
  (_, n) => `vq  job-${String(n + 1).padStart(3, "0")}  queued   js     ~${(n + 1) * 5}m`,
).join("\n");

function toolPart(tool: string, callId: string, input: WireRecord, output: WireRecord): WireRecord {
  return { type: `tool-${tool}`, toolCallId: callId, state: "output-available", input, output };
}

function callPart(turn: number, n: number): WireRecord {
  const worker = WORKERS[(turn + n) % WORKERS.length] ?? WORKERS[0];
  const callId = `fixture-long-manager-call-${turn}-${n}`;
  const agent = { status: "accepted", agent: { ...worker, onYourTask: false } };

  switch (n % 4) {
    case 0:
      return toolPart(
        AGENT_TOOL.READ_AGENT,
        callId,
        { agentId: worker.id },
        {
          ...agent,
          transcript: READ_PAGE,
        },
      );
    case 1:
      return toolPart(
        AGENT_TOOL.MESSAGE_AGENT,
        callId,
        { agentId: worker.id, text: REPORTS[(turn + n) % REPORTS.length] ?? "" },
        agent,
      );
    case 2:
      return toolPart(
        AGENT_TOOL.RUN_ON_MAC,
        callId,
        { command: "vq list --mine" },
        { exitCode: 0, output: MAC_OUTPUT },
      );
    default:
      return toolPart(
        AGENT_TOOL.EDIT_DESCRIPTION,
        callId,
        { notes: [{ kind: "add", section: "Decided", text: THOUGHT }] },
        { status: "accepted" },
      );
  }
}

function turnId(turn: number): string {
  return `fixture-long-manager-turn-${turn}`;
}

function turnAt(startedAt: number, turn: number): number {
  return startedAt + turn * TURN_EVERY;
}

function said(turn: number): string {
  const worker = WORKERS[turn % WORKERS.length] ?? WORKERS[0];

  return [
    `**${worker.title}:** ${REPORTS[turn % REPORTS.length] ?? ""}`,
    [
      `- **Where it stands:** turn ${turn + 1} of the rollout. [@${worker.title}](https://vespin.dev/ada/agent/${worker.id}) has the next step, and nothing on the release path moves.`,
      "- **What changed:** the run's numbers came in under the last build's, so the rebuild keeps its place in the queue.",
      "- **What waits on you:** nothing yet. I'll ask in a thread if a merge needs your review.",
    ].join("\n"),
    "Next check in about an hour: the timing results, then the frames as they land.",
  ].join("\n\n");
}

function lineOf(
  startedAt: number,
  turn: number,
  reader: { readonly userId: string; readonly name: string },
): AgentTranscriptMessage {
  const at = turnAt(startedAt, turn) - MINUTE;
  const worker = WORKERS[turn % WORKERS.length] ?? WORKERS[0];

  if (turn % 2 === 0) {
    return {
      id: `fixture-long-manager-line-${turn}`,
      role: MESSAGE_ROLE.USER,
      parts: [{ type: "text", text: ASKS[(turn / 2) % ASKS.length] ?? "" }],
      sentAt: at,
      sentBy: { kind: AGENT_SENDER.MEMBER, userId: reader.userId, name: reader.name },
    };
  }

  return {
    id: `fixture-long-manager-line-${turn}`,
    role: MESSAGE_ROLE.USER,
    parts: [
      {
        type: "text",
        text: [
          `${AGENT_MESSAGE_LEAD} · ${worker.title} to you:`,
          REPORTS[turn % REPORTS.length] ?? "",
          agentMessageReplyLine(worker.id),
        ].join("\n\n"),
      },
    ],
    metadata: { channel: MESSAGE_CHANNEL.AGENT_MESSAGE },
    sentAt: at,
    sentBy: { name: worker.title, agent: true, agentId: worker.id },
  };
}

function turnOf(startedAt: number, turn: number): AgentTranscriptMessage {
  const at = turnAt(startedAt, turn);

  const calls = Array.from({ length: CALLS_PER_TURN }, (_, n): readonly WireRecord[] => [
    { type: "step-start" },
    ...(n % 4 === 0 ? [{ type: "text", text: WORDS[(n / 4) % WORDS.length] ?? "" }] : []),
    callPart(turn, n),
  ]).flat();

  return {
    id: turnId(turn),
    role: MESSAGE_ROLE.ASSISTANT,
    parts: [
      { type: "step-start" },
      { type: "reasoning", text: THOUGHT },
      ...calls,
      { type: "step-start" },
      toolPart(
        AGENT_TOOL.SEND_TO_USER,
        `fixture-long-manager-said-${turn}`,
        { text: said(turn) },
        { status: "accepted" },
      ),
    ],
    startedAt: at,
    finishedAt: at + 6 * MINUTE,
  };
}

export function fixtureLongManagerTranscript(
  startedAt: number,
  reader: { readonly userId: string; readonly name: string },
  title: string,
): AppTranscript {
  const messages = Array.from({ length: TURNS }, (_, turn) => [
    lineOf(startedAt, turn, reader),
    turnOf(startedAt, turn),
  ]).flat();

  return {
    messages,
    cursor: `${messages.length}:0`,
    word: { status: AGENT_STATUS.COMPLETED, runStartedAt: startedAt, title, caughtUp: true },
    pages: 1,
  };
}

export function fixtureLongManagerChat(
  startedAt: number,
  reader: { readonly userId: string; readonly name: string },
  managerName: string,
): AppManagerChat {
  const oldestFirst = Array.from(
    { length: TURNS },
    (_, turn): readonly ManagerChatLiveMessage[] => {
      const at = turnAt(startedAt, turn);

      const sent: ManagerChatLiveMessage = {
        id: `fixture-long-manager-said-${turn}`,
        clientKey: `fixture-long-manager-said-${turn}`,
        seq: 0,
        authorKind: MANAGER_CHAT_AUTHOR.AGENT,
        authorUserId: null,
        authorName: managerName,
        text: said(turn),
        attachments: [],
        threadRoot: null,
        broadcast: false,
        turnId: turnId(turn),
        lineId: null,
        createdAt: at + 5 * MINUTE,
        editedAt: null,
      };

      if (turn % 2 !== 0) return [sent];

      const asked: ManagerChatLiveMessage = {
        ...sent,
        id: `fixture-long-manager-ask-${turn}`,
        clientKey: `fixture-long-manager-ask-${turn}`,
        authorKind: MANAGER_CHAT_AUTHOR.PERSON,
        authorUserId: reader.userId,
        authorName: reader.name,
        text: ASKS[(turn / 2) % ASKS.length] ?? "",
        turnId: null,
        lineId: `fixture-long-manager-line-${turn}`,
        createdAt: at - MINUTE,
      };

      return [asked, sent];
    },
  ).flat();

  const numbered = oldestFirst.map((message, index) => ({ ...message, seq: 300 + index }));
  const page = numbered.toReversed().slice(0, MANAGER_CHAT_PAGE);
  const oldest = page.at(-1);

  return oldest === undefined ? { messages: page } : { messages: page, before: oldest.seq };
}

const GAP_RUN = { NEWER: 2, MISSING: 6 } as const;

export function fixtureGapManagerChat(chat: AppManagerChat): AppManagerChat {
  const newer = chat.messages.slice(0, GAP_RUN.NEWER);
  const older = chat.messages.slice(GAP_RUN.NEWER + GAP_RUN.MISSING);
  const above = newer.at(-1)?.seq;
  const below = older[0]?.seq;

  if (above === undefined || below === undefined) return chat;

  return { ...chat, messages: [...newer, ...older], gaps: [{ above, below }] };
}

/** How many replied in the long thread, how many replies its read holds as it opens and each read of its gap lays, and which reply a link names, in the gap's second page with a page still over it, in the threads-apart fixture (`fixtureApartManagerThread`). */
const APART_THREAD = { REPLIES: 40, PAGE: 12, LINKED: 5 } as const;

/** What the reader and the Manager say in the long thread, in turn. */
const THREAD_WORDS = [
  "Is the rebuild still on track for tonight's cut?",
  "Yes. The queue moved again, and the picture timing run finished in the last hour.",
  "Can you post the numbers from the simulator queue here?",
  "Posted. Cold opens are under the last build's on every device in the run.",
] as const;

/** The threads-apart fixture's chat and its long thread (`fixtureApartManagerThread`). */
export interface ApartManagerThread {
  readonly chat: AppManagerChat;
  readonly root: ManagerChatLiveMessage;
  /** The thread's read after each read of its gap, from none: its newest replies, the replies under them as each page lands, and the whole thread once the last one does. */
  readonly pages: readonly AppManagerChat[];
  readonly linked: string;
}

/**
 * The long Manager's chat read by its own messages, its threads apart
 * (`RUN_PROFILE.INBOX_MANAGER_APART`): its newest message stands on a long
 * thread, whose summary its row carries, and the thread's read holds its
 * root apart and its newest replies, the earlier ones a gap read a page at a
 * time (`pages`). `linked` is a reply inside that gap, which a link to it
 * lands on once the page holding it is read, a page still standing over it.
 * None for a chat with no message.
 */
export function fixtureApartManagerThread(
  chat: AppManagerChat,
  reader: { readonly userId: string; readonly name: string },
): ApartManagerThread | undefined {
  const [first, ...rest] = chat.messages;

  if (first === undefined) return undefined;

  const replies = Array.from({ length: APART_THREAD.REPLIES }, (_, at): ManagerChatLiveMessage => {
    const person = at % 2 === 0;
    const id = `fixture-apart-reply-${String(at + 1)}`;

    return {
      ...first,
      id,
      clientKey: id,
      seq: first.seq + 1 + at,
      authorKind: person ? MANAGER_CHAT_AUTHOR.PERSON : MANAGER_CHAT_AUTHOR.AGENT,
      authorUserId: person ? reader.userId : null,
      authorName: person ? reader.name : first.authorName,
      text: `Reply ${String(at + 1)}: ${THREAD_WORDS[at % THREAD_WORDS.length] ?? ""}`,
      threadRoot: first.id,
      turnId: null,
      lineId: null,
      createdAt: first.createdAt + (at + 1) * MINUTE,
    };
  }).toReversed();

  const pages = Array.from(
    { length: Math.ceil(APART_THREAD.REPLIES / APART_THREAD.PAGE) },
    (_, read): AppManagerChat => {
      const held = replies.slice(0, APART_THREAD.PAGE * (read + 1));
      const oldest = held.at(-1);

      return held.length < replies.length && oldest !== undefined
        ? { messages: held, before: oldest.seq }
        : { messages: held };
    },
  );

  const lastAt = replies[0]?.createdAt ?? null;

  const root: ManagerChatLiveMessage = {
    ...first,
    thread: {
      count: replies.length,
      lastAt,
      repliers: [
        {
          kind: MANAGER_CHAT_AUTHOR.PERSON,
          userId: reader.userId,
          name: reader.name,
          firstAt: first.createdAt + MINUTE,
        },
        {
          kind: MANAGER_CHAT_AUTHOR.AGENT,
          name: first.authorName,
          firstAt: first.createdAt + 2 * MINUTE,
        },
      ],
      asked: [],
    },
  };

  const { thread: _summary, ...bare } = root;

  return {
    chat: { ...chat, messages: [root, ...rest] },
    root: bare,
    pages,
    linked: `fixture-apart-reply-${String(APART_THREAD.LINKED)}`,
  };
}
