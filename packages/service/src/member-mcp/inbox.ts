import { randomUUID } from "node:crypto";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { readVisibleAgent } from "@repo/database/models/agent-store";
import { storeWriter } from "@repo/database/models/writer";
import { inboxRowOf, threadNeedsReader } from "@repo/features/inbox-digest";
import {
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  INBOX_STATUS,
  type InboxAnswers,
  type InboxItem,
  type InboxMessage,
  inboxAnswerHeard,
  inboxAnswersReply,
  inboxStartTitle,
  inboxWaitsOn,
  openAskOf,
} from "@repo/features/inbox-wire";
import { MEMBER_MCP_TOOL } from "@repo/features/member-mcp-tool";
import { Clock, Effect, Option } from "effect";
import { agentToolRejected, orStoreRefusal } from "../agents/agent-tools.js";
import { settledMessages, threadLineOf, UNNAMED_WRITER } from "../agents/coder-host/inbox.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import { ACTION_RESULT_STATUS, HOSTED_API_ERROR, type WireRecord } from "../core.js";
import type { HostedRefusal } from "../http/http-effect.js";
import {
  acknowledgeAsMember,
  answerAsMember,
  closeAsMember,
  markReadAsMember,
  messageAsMember,
  remindAsMember,
  startAsMember,
} from "../inbox/inbox-procedures.js";
import {
  INBOX_ASK_ANSWER,
  inboxThreadAgentNames,
  inboxThreadPage,
  readInboxItem,
  readInboxItemHome,
  workspaceInboxItems,
} from "../inbox/inbox-store.js";
import { markInboxAndThreadsRead } from "../inbox/manager-threads.js";
import { settledTaskRefusal } from "../tasks/task-finish.js";

const MEMBER_INBOX_TOOL = {
  READ: MEMBER_MCP_TOOL.READ_INBOX,
  ANSWER: MEMBER_MCP_TOOL.ANSWER_ASK,
  ACKNOWLEDGE: MEMBER_MCP_TOOL.ACKNOWLEDGE_THREAD,
  REPLY: MEMBER_MCP_TOOL.REPLY_TO_THREAD,
  CLOSE: MEMBER_MCP_TOOL.CLOSE_THREAD,
  MARK_READ: MEMBER_MCP_TOOL.MARK_THREAD_READ,
  MARK_ALL_READ: MEMBER_MCP_TOOL.MARK_INBOX_READ,
  REMIND: MEMBER_MCP_TOOL.REMIND_THREAD,
  START: MEMBER_MCP_TOOL.START_THREAD,
} as const;

const MEMBER_INBOX_REFUSAL = {
  NO_THREAD: `Not done: the member reaches no such thread, or its agent no longer stands to hear it; ${MEMBER_INBOX_TOOL.READ} names their threads.`,
  NOT_OPEN: `Not answered: that ask no longer stands open, since it was answered, replaced by a newer ask, or withdrawn; ${MEMBER_INBOX_TOOL.READ} reads the thread as it stands.`,
  NOT_FITTING: (why: string) => `Not answered: ${why}`,
  ASKING: `Not acknowledged: the thread holds an open ask, which only an answer settles; answer it with ${MEMBER_INBOX_TOOL.ANSWER}.`,
  UNSEEN: `Not acknowledged: the thread's agent changed it since that revision, or it was answered or closed already; ${MEMBER_INBOX_TOOL.READ} reads it as it stands.`,
  MOVED: `Not closed: the thread's agent changed it since that revision, or it was answered or closed already; ${MEMBER_INBOX_TOOL.READ} reads it as it stands.`,
  NOT_PERMITTED:
    "Not done: the thread's agent runs on its starter's own GitHub token or plan, so only its starter's words reach it.",
  UNTOLD:
    "Not done: it could not be handed to the thread's agent just now, so nothing was kept; try again in a moment.",
  ARCHIVED: (agentId: string) =>
    `Not done: the thread's agent ${agentId} is archived, and a tool never brings an agent back. ` +
    `Bring it back first with ${MEMBER_MCP_TOOL.UPDATE_AGENT} (agentId ${agentId}, archived: false), then call again.`,
  NO_AGENT: `Not started: the member reaches no such agent, or it no longer stands to hear them; ${MEMBER_MCP_TOOL.LIST_AGENTS} names their agents.`,
  UNMARKED: "Not done: it could not be written just now; try again in a moment.",
  PAST: "Not set: that time is not after now; name a time to come, or null to end the reminder.",
} as const;

const WRITER = storeWriter({ tools: CODER_TOOL_SET });

const THREAD_ORDER = {
  NEEDS_MEMBER: 0,
  ASKING: 1,
  NOTICE: 2,
  SETTLED: 3,
} as const;

type ThreadOrder = (typeof THREAD_ORDER)[keyof typeof THREAD_ORDER];

function writerOf(message: InboxMessage, userId: string): string {
  if (message.author === INBOX_MESSAGE_AUTHOR.AGENT) return "agent";

  if (message.member === undefined) return UNNAMED_WRITER;

  return message.member.userId === userId ? "you" : message.member.name;
}

function orderOf(item: InboxItem, userId: string): ThreadOrder {
  if (item.status !== INBOX_STATUS.OPEN) return THREAD_ORDER.SETTLED;

  if (waitsOnReader(item, userId)) return THREAD_ORDER.NEEDS_MEMBER;

  return openAskOf(item.thread ?? []) === undefined ? THREAD_ORDER.NOTICE : THREAD_ORDER.ASKING;
}

function threadOf(item: InboxItem, userId: string): WireRecord {
  const messages = item.thread ?? [];
  const open = item.status === INBOX_STATUS.OPEN;
  const told = open ? messages : settledMessages(messages);
  const earlier = messages.length - told.length;
  const waitsOn = inboxWaitsOn(item);
  const asking = open ? openAskOf(messages) : undefined;

  return {
    id: item.id,
    title: item.title,
    status: item.status,
    revision: item.revision,
    agentId: item.agentId,
    waitsOn: waitsOn?.name ?? null,
    waitsOnMember: waitsOnReader(item, userId),
    unread: item.unread === true,
    ...(asking === undefined ? undefined : { askId: asking.message.id }),
    ...(earlier > 0 ? { earlier } : undefined),
    thread: told.map((message) => ({
      id: message.id,
      ...threadLineOf(message, writerOf(message, userId)),
    })),
    ...(item.answeredBy === undefined
      ? undefined
      : { answeredBy: item.answeredBy.name, answeredByUserId: item.answeredBy.userId }),
    ...(item.closedBy === undefined
      ? undefined
      : { closedBy: item.closedBy.name, closedByUserId: item.closedBy.userId }),
    ...(item.closedReason === undefined ? undefined : { closedReason: item.closedReason }),
  };
}

function accepted(item: InboxItem, userId: string): WireRecord {
  return { status: ACTION_RESULT_STATUS.ACCEPTED, thread: threadOf(item, userId) };
}

interface ReachedAgent {
  readonly agentId: string;
  readonly wakes: boolean;
}

function unlessUnreachable<R>(
  userId: string,
  reached: Effect.Effect<Option.Option<ReachedAgent>, StoreFailure, DatabaseServices>,
  call: Effect.Effect<WireRecord, never, R>,
) {
  return orStoreRefusal(
    Effect.gen(function* () {
      const target = yield* reached;

      if (Option.isNone(target)) return yield* call;
      const { agentId, wakes } = target.value;
      const agent = yield* readVisibleAgent(userId, agentId);

      if (Option.isNone(agent)) return yield* call;
      const { taskId, archivedAt } = agent.value;
      const settled = wakes ? yield* settledTaskRefusal(userId, taskId) : Option.none<string>();

      if (Option.isSome(settled)) return agentToolRejected(settled.value);

      if (archivedAt !== null) return agentToolRejected(MEMBER_INBOX_REFUSAL.ARCHIVED(agentId));

      return yield* call;
    }),
  );
}

function threadAgent(
  userId: string,
  threadId: string,
  reaches: (item: InboxItem) => boolean,
  wakes: (item: InboxItem) => boolean,
) {
  return Effect.map(
    readInboxItem(userId, threadId),
    Option.flatMap(({ item }) =>
      reaches(item) ? Option.some({ agentId: item.agentId, wakes: wakes(item) }) : Option.none(),
    ),
  );
}

const heardBare = (item: InboxItem) => inboxAnswerHeard(item, { reply: INBOX_REPLY.ACKNOWLEDGED });

const always = () => true;

function refusedAs(refusal: HostedRefusal): WireRecord {
  switch (refusal.error) {
    case HOSTED_API_ERROR.NOT_FOUND:
      return agentToolRejected(MEMBER_INBOX_REFUSAL.NO_THREAD);
    case HOSTED_API_ERROR.NOT_PERMITTED:
      return agentToolRejected(MEMBER_INBOX_REFUSAL.NOT_PERMITTED);
    default:
      return agentToolRejected(MEMBER_INBOX_REFUSAL.UNTOLD);
  }
}

function unmarkedAs(refusal: HostedRefusal): WireRecord {
  return agentToolRejected(
    refusal.error === HOSTED_API_ERROR.NOT_FOUND
      ? MEMBER_INBOX_REFUSAL.NO_THREAD
      : MEMBER_INBOX_REFUSAL.UNMARKED,
  );
}

export const MEMBER_INBOX_BOUNDS = {
  THREADS_PAGE: 50,
  THREAD_CHARS: 60_000,
} as const;

export interface MemberInboxAsked {
  readonly waitingOnMe?: boolean;
  readonly settled?: boolean;
  readonly offset?: number;
}

function waitsOnReader(item: InboxItem, userId: string): boolean {
  return item.status === INBOX_STATUS.OPEN && threadNeedsReader(inboxRowOf(item), userId);
}

function isoOf(at: number): string {
  return new Date(at).toISOString();
}

function headerOf(item: InboxItem, userId: string, agentNames: AgentNames): WireRecord {
  const open = item.status === INBOX_STATUS.OPEN;
  const asking = open ? openAskOf(item.thread ?? []) : undefined;

  return {
    id: item.id,
    title: item.title,
    status: item.status,
    revision: item.revision,
    agentId: item.agentId,
    agentTitle: agentNames.get(item.agentId) ?? null,
    ...(open ? { waitsOn: inboxWaitsOn(item)?.name ?? null } : undefined),
    waitsOnMember: waitsOnReader(item, userId),
    unread: item.unread === true,
    ...(asking === undefined ? undefined : { ask: asking.ask.type }),
    lastActivityAt: isoOf(item.updatedAt),
  };
}

type AgentNames = ReadonlyMap<string, string>;

function listedOf(items: readonly InboxItem[], userId: string, asked: MemberInboxAsked) {
  const kept = items.filter((item) => {
    if (asked.waitingOnMe === true) return waitsOnReader(item, userId);

    return asked.settled === true || item.status === INBOX_STATUS.OPEN;
  });

  return Object.values(THREAD_ORDER).flatMap((order) =>
    kept.filter((item) => orderOf(item, userId) === order),
  );
}

export function readMemberInbox(userId: string, workspaceId: string, asked: MemberInboxAsked) {
  return orStoreRefusal(
    Effect.gen(function* () {
      const items = yield* workspaceInboxItems(userId, workspaceId);
      const listed = listedOf(items, userId, asked);
      const offset = asked.offset ?? 0;
      const page = listed.slice(offset, offset + MEMBER_INBOX_BOUNDS.THREADS_PAGE);
      const next = offset + MEMBER_INBOX_BOUNDS.THREADS_PAGE;

      const agentNames = yield* inboxThreadAgentNames(
        userId,
        workspaceId,
        page.map((item) => item.agentId),
      );

      return {
        threads: page.map((item) => headerOf(item, userId, agentNames)),
        ...(next < listed.length ? { nextOffset: next } : undefined),
      };
    }),
  );
}

function messageLineOf(message: InboxMessage, userId: string): WireRecord {
  return {
    id: message.id,
    at: isoOf(message.createdAt),
    ...threadLineOf(message, writerOf(message, userId)),
  };
}

function charsOf(line: WireRecord): number {
  return JSON.stringify(line).length;
}

function boundedMessages(
  messages: readonly InboxMessage[],
  userId: string,
  budget: number,
): readonly InboxMessage[] {
  const kept: InboxMessage[] = [];
  let left = budget;

  for (const message of messages.toReversed()) {
    const chars = charsOf(messageLineOf(message, userId));

    if (kept.length > 0 && chars > left) break;
    kept.unshift(message);
    left -= chars;
  }

  return kept;
}

export function readMemberThread(
  userId: string,
  workspaceIds: readonly string[],
  asked: { readonly threadId: string; readonly before?: string | undefined },
) {
  const { threadId, before } = asked;

  return orStoreRefusal(
    Effect.gen(function* () {
      const home = yield* readInboxItemHome(userId, threadId);

      if (Option.isNone(home) || !workspaceIds.includes(home.value.workspaceId)) {
        return agentToolRejected(MEMBER_INBOX_REFUSAL.NO_THREAD);
      }

      const { workspaceId } = home.value;

      const [stored, page, agentNames] = yield* Effect.all(
        [
          readInboxItem(userId, threadId),
          inboxThreadPage(userId, threadId, before),
          inboxThreadAgentNames(userId, workspaceId, [home.value.agentId]),
        ],
        { concurrency: 3 },
      );

      if (Option.isNone(stored) || Option.isNone(page)) {
        return agentToolRejected(MEMBER_INBOX_REFUSAL.NO_THREAD);
      }

      const { item } = stored.value;
      const open = item.status === INBOX_STATUS.OPEN;
      const asking = open ? openAskOf(item.thread ?? []) : undefined;
      const first = before === undefined;
      const openAsk = first ? asking?.message : undefined;
      const askLine = openAsk === undefined ? undefined : messageLineOf(openAsk, userId);
      const reserved = askLine === undefined ? 0 : charsOf(askLine);

      const messages = boundedMessages(
        page.value.messages,
        userId,
        MEMBER_INBOX_BOUNDS.THREAD_CHARS - reserved,
      );

      const pinned = messages.some((message) => message.id === openAsk?.id);
      const oldest = messages[0];
      const older = page.value.older || messages.length < page.value.messages.length;

      return {
        status: ACTION_RESULT_STATUS.ACCEPTED,
        thread: {
          ...headerOf(item, userId, agentNames),
          postedAt: isoOf(item.postedAt),
          ...(item.settledAt === undefined ? undefined : { settledAt: isoOf(item.settledAt) }),
          ...(asking === undefined ? undefined : { askId: asking.message.id }),
          ...(item.answeredBy === undefined
            ? undefined
            : { answeredBy: item.answeredBy.name, answeredByUserId: item.answeredBy.userId }),
          ...(item.closedBy === undefined
            ? undefined
            : { closedBy: item.closedBy.name, closedByUserId: item.closedBy.userId }),
          ...(item.closedReason === undefined ? undefined : { closedReason: item.closedReason }),
          ...(askLine === undefined || pinned ? undefined : { openAsk: askLine }),
          messages: messages.map((message) => messageLineOf(message, userId)),
          ...(older && oldest !== undefined ? { older: oldest.id } : undefined),
        },
      };
    }),
  );
}

export function answerAskAsMember(
  userId: string,
  asked: { readonly threadId: string; readonly note: string; readonly answers: InboxAnswers },
) {
  const sent = {
    text: asked.note,
    clientKey: randomUUID(),
    attachments: [],
    answers: asked.answers,
  };

  const reply = inboxAnswersReply(asked.answers, asked.note);
  const wakes = (item: InboxItem) => inboxAnswerHeard(item, reply);

  const answered = answerAsMember(WRITER, userId, asked.threadId, sent).pipe(
    Effect.map((answered) => {
      if (answered.outcome === INBOX_ASK_ANSWER.NOT_OPEN) {
        return agentToolRejected(MEMBER_INBOX_REFUSAL.NOT_OPEN);
      }

      if (answered.outcome === INBOX_ASK_ANSWER.REFUSED) {
        return agentToolRejected(MEMBER_INBOX_REFUSAL.NOT_FITTING(answered.refusal ?? ""));
      }

      return accepted(answered.item, userId);
    }),
    Effect.catch((refusal) => Effect.succeed(refusedAs(refusal))),
  );

  return unlessUnreachable(userId, threadAgent(userId, asked.threadId, always, wakes), answered);
}

export function acknowledgeThreadAsMember(
  userId: string,
  asked: { readonly threadId: string; readonly revision: number },
) {
  const sent = { revision: asked.revision, clientKey: randomUUID() };

  const acknowledged = acknowledgeAsMember(WRITER, userId, asked.threadId, sent).pipe(
    Effect.map(({ item, taken }) =>
      taken ? accepted(item, userId) : agentToolRejected(MEMBER_INBOX_REFUSAL.UNSEEN),
    ),
    Effect.catch((refusal) =>
      Effect.succeed(
        refusal.error === HOSTED_API_ERROR.INVALID_REQUEST
          ? agentToolRejected(MEMBER_INBOX_REFUSAL.ASKING)
          : refusedAs(refusal),
      ),
    ),
  );

  return unlessUnreachable(
    userId,
    threadAgent(userId, asked.threadId, heardBare, heardBare),
    acknowledged,
  );
}

export function replyAsMember(
  userId: string,
  asked: { readonly threadId: string; readonly text: string },
) {
  const sent = { text: asked.text, clientKey: randomUUID(), attachments: [] };

  const replied = messageAsMember(WRITER, userId, asked.threadId, sent).pipe(
    Effect.map(({ item }) => accepted(item, userId)),
    Effect.catch((refusal) => Effect.succeed(refusedAs(refusal))),
  );

  return unlessUnreachable(userId, threadAgent(userId, asked.threadId, always, always), replied);
}

export function closeThreadAsMember(
  userId: string,
  asked: { readonly threadId: string; readonly revision: number },
) {
  const sent = { revision: asked.revision, clientKey: randomUUID() };

  const closed = closeAsMember(WRITER, userId, asked.threadId, sent).pipe(
    Effect.map(({ item, taken }) =>
      taken ? accepted(item, userId) : agentToolRejected(MEMBER_INBOX_REFUSAL.MOVED),
    ),
    Effect.catch((refusal) => Effect.succeed(refusedAs(refusal))),
  );

  return unlessUnreachable(
    userId,
    threadAgent(userId, asked.threadId, heardBare, heardBare),
    closed,
  );
}

export function startThreadAsMember(
  userId: string,
  asked: { readonly agentId: string; readonly title?: string; readonly text: string },
) {
  const sent = {
    agentId: asked.agentId,
    title: inboxStartTitle(asked),
    titled: asked.title !== undefined,
    text: asked.text,
    clientKey: randomUUID(),
    attachments: [],
  };

  const started = startAsMember({}, WRITER, userId, sent).pipe(
    Effect.map(({ item }) => accepted(item, userId)),
    Effect.catch((refusal) =>
      Effect.succeed(
        refusal.error === HOSTED_API_ERROR.NOT_FOUND
          ? agentToolRejected(MEMBER_INBOX_REFUSAL.NO_AGENT)
          : refusedAs(refusal),
      ),
    ),
  );

  return unlessUnreachable(
    userId,
    Effect.succeed(Option.some({ agentId: asked.agentId, wakes: true })),
    started,
  );
}

export function markThreadReadAsMember(
  userId: string,
  asked: { readonly threadId: string; readonly read: boolean },
) {
  return markReadAsMember(userId, asked.threadId, !asked.read).pipe(
    Effect.map(
      ({ id, unread }): WireRecord => ({
        status: ACTION_RESULT_STATUS.ACCEPTED,
        threadId: id,
        unread,
      }),
    ),
    Effect.catch((refusal) => Effect.succeed(unmarkedAs(refusal))),
  );
}

export function markInboxReadAsMember(userId: string, workspaceId: string) {
  return orStoreRefusal(
    Effect.map(
      markInboxAndThreadsRead(userId, workspaceId),
      ({ marked }): WireRecord => ({ status: ACTION_RESULT_STATUS.ACCEPTED, marked }),
    ),
  );
}

export function remindThreadAsMember(
  userId: string,
  asked: { readonly threadId: string; readonly at: number | null },
) {
  const set = remindAsMember(userId, asked.threadId, asked.at).pipe(
    Effect.map(
      ({ id, unread }): WireRecord => ({
        status: ACTION_RESULT_STATUS.ACCEPTED,
        threadId: id,
        remindAt: asked.at === null ? null : new Date(asked.at).toISOString(),
        unread,
      }),
    ),
    Effect.catch((refusal) => Effect.succeed(unmarkedAs(refusal))),
  );

  return Effect.flatMap(Clock.currentTimeMillis, (now) =>
    asked.at !== null && asked.at <= now
      ? Effect.succeed(agentToolRejected(MEMBER_INBOX_REFUSAL.PAST))
      : set,
  );
}
