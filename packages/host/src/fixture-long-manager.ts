/**
 * fixture-long-manager.ts -- a Manager days into its work, as the long Manager fixture stages it (`RUN_PROFILE.INBOX_MANAGER_LONG`): its chat's newest page held, with older pages past it, and its transcript's newest window, each turn dozens of calls deep, so opening its page is timed at a busy Manager's size.
 *
 * The host holds a Manager's chat a page at a time (`MANAGER_CHAT_PAGE`) and
 * its transcript as the live window's newest messages (`TRANSCRIPT_WINDOW`),
 * so this stages exactly that much: a page that opens its page as a real
 * busy one does, never more than a reader holds before scrolling back. Each
 * turn reads agents, messages them, runs a command on the Mac, and notes
 * what it did, between its words and its thoughts, as an orchestrating
 * Manager's turns do, and ends on a message to the chat; the lines between
 * the turns are the reader's chat messages and the other agents' reports.
 * Every word here is invented.
 */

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

/** How far apart the Manager's turns began, so its window spans about a day and a half. */
const TURN_EVERY = 20 * MINUTE;

/** How many calls each turn makes, each a read, a message, or a command, as a busy Manager's turns do. */
const CALLS_PER_TURN = 24;

/** The turns the window holds: one line, then its turn, to every two of the window's messages. */
const TURNS = TRANSCRIPT_WINDOW / 2;

/** The workers the Manager reads and messages in turn, each by an id and a title of its own. */
const WORKERS = [
  { id: "0d1f6a52-7c41-4b0e-9d8a-3e5f7a9b1c20", title: "Picture load speed" },
  { id: "1e2a7b63-8d52-4c1f-ae9b-4f6a8b0c2d31", title: "Paged reads and catch-up" },
  { id: "2f3b8c74-9e63-4d2a-bf0c-5a7b9c1d3e42", title: "iPad menu bar polish" },
  { id: "3a4c9d85-af74-4e3b-80d1-6b8c0d2e4f53", title: "Simulator queue" },
] as const;

/** What the reader writes in the chat, by turn. */
const ASKS = [
  "Where does the release stand? Anything blocked on me?",
  "The Tasks list froze for a second after launch on the last build. Can someone look at it?",
  "Which of the open pull requests can merge tonight?",
  "Please hold the native builds until the disk check passes.",
  "What did the picture timing run show?",
] as const;

/** What the other agents report back, by turn. */
const REPORTS = [
  "The timing run finished: the first page drew in 410 ms on the quiet account, against 1.9 s with catch-up running beside it. Frames and traces are on the branch's assets, under the run's own folder.",
  "Rebased onto main and pushed. Checks are running; the only change since the last head is the review fix to the provider, which wraps the composer too now.",
  "The native build failed at the signing step: the profile on the build machine expired overnight. Nothing in the branch changed. I need someone with access to renew it.",
  "Merged. The queue took it on the first try. I closed the follow-up issue it fixed and moved the task to Done.",
] as const;

/** What the Manager thinks over a turn, long enough to fold as a thought does. */
const THOUGHT =
  "Three things are moving at once: the timing run, the rebuild, and the review on the picture work. The run's numbers decide whether the rebuild is worth its place in the queue, so I'll read where each agent stands before I move anything, then answer the reader with what is settled and what still waits on someone.";

/** What the Manager says between its calls. */
const WORDS = [
  "Reading where each agent stands first.",
  "The run has landed; checking its numbers against the last one.",
  "Asking the queue where the rebuild sits now.",
  "Noting what changed in the task's description.",
] as const;

/** What a read of an agent answers: a page of its transcript, as long as a real one's first page runs. */
const READ_PAGE = Array.from(
  { length: 12 },
  (_, n) =>
    `Said: step ${n + 1} of the run is done. The frames for it are under its folder, and the timing for each flow is in its log, with the slowest flow first and the build it ran on named at its head.`,
).join("\n");

/** What a command on the Mac printed. */
const MAC_OUTPUT = Array.from(
  { length: 30 },
  (_, n) => `vq  job-${String(n + 1).padStart(3, "0")}  queued   js     ~${(n + 1) * 5}m`,
).join("\n");

/** A tool's call as the transcript stores it, answered. */
function toolPart(tool: string, callId: string, input: WireRecord, output: WireRecord): WireRecord {
  return { type: `tool-${tool}`, toolCallId: callId, state: "output-available", input, output };
}

/** The `n`th call of turn `turn`: a read of a worker, a message to one, a command on the Mac, or a note in the description, in that rotation. */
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

/** The id of turn `turn`'s journal, which the chat's messages it sent name. */
function turnId(turn: number): string {
  return `fixture-long-manager-turn-${turn}`;
}

/** When turn `turn` began, counted from `startedAt`. */
function turnAt(startedAt: number, turn: number): number {
  return startedAt + turn * TURN_EVERY;
}

/** What the Manager sends the chat at the end of turn `turn`, as long as a busy Manager's reports run: a lead, a few points in bold with links among them, and what comes next. */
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

/** The line that opened turn `turn`: the reader's chat message on every even turn, another agent's report on every odd one. */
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

/** Turn `turn`'s journal: a thought, then its calls between its words, each in a step of its own, then its message to the chat. */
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

/** The long Manager's transcript as the live window holds it: its newest `TRANSCRIPT_WINDOW` messages, each turn after the line that opened it. */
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

/** The long Manager's chat as the host holds its newest page, newest first: each turn's message, and before every even turn's the reader's ask, with older pages past them. */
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

  // Note that every message is numbered in the chat's order, a few hundred past the first, so the page reads as the newest of a long chat.
  const numbered = oldestFirst.map((message, index) => ({ ...message, seq: 300 + index }));
  const page = numbered.toReversed().slice(0, MANAGER_CHAT_PAGE);
  const oldest = page.at(-1);

  return oldest === undefined ? { messages: page } : { messages: page, before: oldest.seq };
}

/** How many of the chat's newest messages stand under its gap, and how many messages the gap holds, in the gap Manager fixture (`fixtureGapManagerChat`). */
const GAP_RUN = { NEWER: 2, MISSING: 6 } as const;

/**
 * The long Manager's chat as a launch after it wrote more than a page
 * leaves it (`RUN_PROFILE.INBOX_MANAGER_GAP`): its two newest messages, a
 * gap where the six before them were not read, and the messages held from
 * before them, with the whole `chat` as the gap's one page fills it.
 */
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
