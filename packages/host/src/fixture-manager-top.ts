import {
  MANAGER_CHAT_AUTHOR,
  type ManagerChatLiveMessage,
  type ManagerChatThreadSummary,
} from "@repo/features/manager-chat-live";
import type { AppHostRead, AppManagerChat, AppManagerChatThread } from "./app-state.js";

const MINUTE = 60_000;

const LONG_THREAD = { REPLIES: 37, PAGE: 12, FIRST_AT: 6 * MINUTE, LAST_AT: 30 * MINUTE } as const;

const OLD_THREAD = { ID: "fixture-top-old-root", REPLIES: 6, BACK: 6 * 24 * 60 * MINUTE } as const;

const CHIEF_THREAD_REPLIES = [
  1, 37, 9, 4, 1, 3, 2, 8, 5, 8, 0, 0, 5, 8, 16, 9, 41, 47, 2, 2, 12, 0, 1, 6, 30, 7, 11, 98, 23,
  22,
] as const;

const CHIEF_WORDS = [
  "The invitations Manager merged its pull request; the release notes are next.",
  "Ledger's nightly import failed twice; I asked its Manager to look.",
  "Relay's flaky test is quarantined until its fix lands.",
  "Three tasks wait on your review this morning.",
  "The rounding Manager wants a decision on half-cent totals.",
  "I moved the audit log work under the release Manager.",
] as const;

type ChatThreadReads = Readonly<Record<string, AppHostRead<AppManagerChatThread>>>;

export interface TopReleaseManager {
  readonly chat: AppManagerChat;
  readonly kept: ChatThreadReads;
  readonly landing: {
    readonly root: string;
    readonly read: AppHostRead<AppManagerChatThread>;
    readonly whole: AppHostRead<AppManagerChatThread>;
  };
}

export interface TopChiefOfStaff {
  readonly kept: AppManagerChat;
  readonly live: AppManagerChat;
}

interface Person {
  readonly userId: string;
  readonly name: string;
}

const DERIVED = new WeakMap<AppManagerChat, ChatThreadReads>();

function bare(message: ManagerChatLiveMessage): ManagerChatLiveMessage {
  const { thread: _summary, ...rest } = message;

  return rest;
}

function longReplies(root: ManagerChatLiveMessage, teammate: Person): ManagerChatLiveMessage[] {
  const span = LONG_THREAD.LAST_AT - LONG_THREAD.FIRST_AT;

  return Array.from({ length: LONG_THREAD.REPLIES }, (_, at): ManagerChatLiveMessage => {
    const person = at % 2 === 0;
    const id = `fixture-top-reply-${String(at + 1)}`;

    return {
      ...bare(root),
      id,
      clientKey: id,
      seq: 1_000 + at,
      authorKind: person ? MANAGER_CHAT_AUTHOR.PERSON : MANAGER_CHAT_AUTHOR.AGENT,
      authorUserId: person ? teammate.userId : null,
      authorName: person ? teammate.name : root.authorName,
      text: `Audit log step ${String(at + 1)} of ${String(LONG_THREAD.REPLIES)}.`,
      attachments: [],
      threadRoot: root.id,
      turnId: null,
      lineId: null,
      createdAt:
        root.createdAt + LONG_THREAD.FIRST_AT + Math.round((span * at) / (LONG_THREAD.REPLIES - 1)),
      editedAt: null,
      reactions: [],
    };
  }).toReversed();
}

function oldThread(
  root: ManagerChatLiveMessage,
  reader: Person,
): AppHostRead<AppManagerChatThread> {
  const startedAt = root.createdAt - OLD_THREAD.BACK;

  const old: ManagerChatLiveMessage = {
    ...bare(root),
    id: OLD_THREAD.ID,
    clientKey: OLD_THREAD.ID,
    seq: -1,
    text: "Last week's invites: 412 sent, 388 opened, 9 bounced.",
    createdAt: startedAt,
    editedAt: null,
    reactions: [],
  };

  const replies = Array.from({ length: OLD_THREAD.REPLIES }, (_, at): ManagerChatLiveMessage => {
    const person = at % 2 === 0;
    const id = `${OLD_THREAD.ID}-reply-${String(at + 1)}`;

    return {
      ...old,
      id,
      clientKey: id,
      seq: 2_000 + at,
      authorKind: person ? MANAGER_CHAT_AUTHOR.PERSON : MANAGER_CHAT_AUTHOR.AGENT,
      authorUserId: person ? reader.userId : null,
      authorName: person ? reader.name : root.authorName,
      text: `Bounce note ${String(at + 1)} of ${String(OLD_THREAD.REPLIES)}.`,
      threadRoot: old.id,
      createdAt: startedAt + (at + 1) * MINUTE,
    };
  }).toReversed();

  return { rows: { messages: replies, root: old }, kept: true };
}

function summaryOf(
  root: ManagerChatLiveMessage,
  replies: readonly ManagerChatLiveMessage[],
  asked: readonly string[],
): ManagerChatThreadSummary {
  const firsts = new Map<string, ManagerChatThreadSummary["repliers"][number]>();

  for (const reply of replies.toSorted((one, other) => one.createdAt - other.createdAt)) {
    const who = reply.authorKind === MANAGER_CHAT_AUTHOR.AGENT ? "" : (reply.authorUserId ?? "");

    if (firsts.has(who)) continue;

    firsts.set(
      who,
      reply.authorKind === MANAGER_CHAT_AUTHOR.AGENT
        ? { kind: MANAGER_CHAT_AUTHOR.AGENT, name: reply.authorName, firstAt: reply.createdAt }
        : {
            kind: MANAGER_CHAT_AUTHOR.PERSON,
            userId: reply.authorUserId,
            name: reply.authorName,
            firstAt: reply.createdAt,
          },
    );
  }

  return {
    count: replies.length,
    lastAt: replies.length === 0 ? null : Math.max(...replies.map((each) => each.createdAt)),
    repliers: [...firsts.values()],
    asked: asked.filter((id) => id !== root.id),
  };
}

export function fixtureTopReleaseManager(
  chat: AppManagerChat,
  roots: { readonly answered: string; readonly asked: readonly string[]; readonly long: string },
  people: { readonly reader: Person; readonly teammate: Person },
): TopReleaseManager {
  const { reader, teammate } = people;
  const top = chat.messages.filter((message) => message.threadRoot === null);
  const answered = top.find((message) => message.id === roots.answered);
  const long = top.find((message) => message.id === roots.long);

  if (answered === undefined || long === undefined)
    throw new Error("The release Manager's chat holds neither thread the top page summarizes.");

  const answeredReplies = chat.messages.filter((message) => message.threadRoot === answered.id);

  const countedReplies = answeredReplies.filter(
    (message) => (message.answers ?? undefined) === undefined,
  );

  const replies = longReplies(long, teammate);
  const newest = replies.slice(0, LONG_THREAD.PAGE);
  const oldest = newest.at(-1);

  const summarized = top.map((message) =>
    message.id === answered.id
      ? { ...message, thread: summaryOf(answered, countedReplies, roots.asked) }
      : message.id === long.id
        ? { ...message, thread: summaryOf(long, replies, []) }
        : message,
  );

  const answeredRead: AppHostRead<AppManagerChatThread> = {
    rows: { messages: answeredReplies, root: bare(answered) },
    kept: true,
  };

  const longRead: AppHostRead<AppManagerChatThread> = {
    rows: {
      messages: newest,
      root: bare(long),
      ...(oldest === undefined ? undefined : { before: oldest.seq }),
    },
  };

  return {
    chat: { ...chat, messages: summarized },
    kept: {
      [answered.id]: answeredRead,
      ...Object.fromEntries(answeredReplies.map(({ id }) => [id, answeredRead])),
      [OLD_THREAD.ID]: oldThread(answered, reader),
    },
    landing: {
      root: long.id,
      read: longRead,
      whole: { rows: { messages: replies, root: bare(long) } },
    },
  };
}

export function fixtureTopChiefOfStaff(
  startedAt: number,
  turnId: string,
  teammate: Person,
): TopChiefOfStaff {
  const messages = CHIEF_THREAD_REPLIES.map((count, at): ManagerChatLiveMessage => {
    const seq = CHIEF_THREAD_REPLIES.length - at;
    const id = `fixture-chief-top-${String(seq)}`;
    const createdAt = startedAt + seq * 20 * MINUTE;

    const message: ManagerChatLiveMessage = {
      id,
      clientKey: id,
      seq,
      authorKind: MANAGER_CHAT_AUTHOR.AGENT,
      authorUserId: null,
      authorName: "Chief of Staff",
      text: `Check-in ${String(seq)}: ${CHIEF_WORDS[seq % CHIEF_WORDS.length] ?? ""}`,
      attachments: [],
      threadRoot: null,
      broadcast: false,
      turnId,
      lineId: null,
      createdAt,
      editedAt: null,
    };

    if (count === 0) return message;

    return {
      ...message,
      thread: {
        count,
        lastAt: createdAt + 5 * MINUTE,
        repliers: [{ kind: MANAGER_CHAT_AUTHOR.PERSON, ...teammate, firstAt: createdAt + MINUTE }],
        asked: [],
      },
    };
  });

  const [, freshened] = messages;

  const live =
    freshened?.thread === undefined
      ? messages
      : messages.map((message) =>
          message === freshened && freshened.thread !== undefined
            ? {
                ...freshened,
                thread: {
                  ...freshened.thread,
                  count: freshened.thread.count + 1,
                  lastAt: (freshened.thread.lastAt ?? freshened.createdAt) + MINUTE,
                },
              }
            : message,
        );

  return { kept: { messages }, live: { messages: live } };
}

export function fixtureChatThreads(chat: AppManagerChat): ChatThreadReads {
  const held = DERIVED.get(chat);

  if (held !== undefined) return held;
  const replies = new Map<string, ManagerChatLiveMessage[]>();

  for (const message of chat.messages) {
    if (message.threadRoot !== null)
      replies.set(message.threadRoot, [...(replies.get(message.threadRoot) ?? []), message]);
  }

  const reads = Object.fromEntries(
    chat.messages.flatMap((root) => {
      const thread = replies.get(root.id) ?? [];

      if (root.threadRoot !== null || (root.thread !== undefined && thread.length === 0)) return [];
      const read = { rows: { messages: thread, root } };

      return [root.id, ...thread.map((reply) => reply.id)].map((id) => [id, read] as const);
    }),
  );

  DERIVED.set(chat, reads);

  return reads;
}
