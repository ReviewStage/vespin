import { randomUUID } from "node:crypto";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { storeWriter } from "@repo/database/models/writer";
import { agentTable } from "@repo/database/schemas/agent";
import { inboxItem } from "@repo/database/schemas/inbox";
import { dateTimeSchema } from "@repo/features/date-mention";
import { inboxRowOf, threadNeedsReader } from "@repo/features/inbox-digest";
import {
  INBOX_ASK,
  INBOX_BOUNDS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  INBOX_STATUS,
  type InboxAnswers,
  type InboxItem,
  type InboxMessage,
  inboxAnswerHeard,
  inboxAnswersReply,
  inboxAnswersSchema,
  inboxStartRequestSchema,
  inboxStartTitle,
  inboxWaitsOn,
  openAskOf,
} from "@repo/features/inbox-wire";
import { LATER_FILTER } from "@repo/features/later-model";
import { MEMBER_MCP_TOOL } from "@repo/features/member-mcp-tool";
import { describeWire } from "@repo/wire/effect";
import { and, eq } from "drizzle-orm";
import { Clock, Effect, Option, Schema } from "effect";
import { agentToolRejected, orStoreRefusal } from "../agents/agent-tools.js";
import { memberWriterOf, settledMessages, threadLineOf } from "../agents/coder-host/inbox.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import {
  ACTION_RESULT_STATUS,
  HOSTED_API_ERROR,
  type WireRecord,
  wireUuidSchema,
} from "../core.js";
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
  workspaceInboxItems,
} from "../inbox/inbox-store.js";
import { markInboxAndThreadsRead } from "../inbox/manager-threads.js";
import { listWorkspaces } from "../live/reads/workspaces.js";
import { settledTaskRefusal } from "../tasks/task-finish.js";
import { readAcrossWorkspaces } from "./across-workspaces.js";
import { AdmittedMember, type AdmittedMemberValues } from "./admission.js";
import { AgentIdInputSchema } from "./agents.js";
import { listLaterAsMember, remindMessageAsMember, saveMessageAsMember } from "./later.js";
import {
  ACROSS_WORKSPACES_REFUSAL,
  ADDITIVE,
  acrossWorkspacesWords,
  asMemberInWorkspace,
  DESTRUCTIVE,
  IDEMPOTENT_CHANGE,
  inListedWorkspace,
  memberMcpTool,
  READ_ONLY,
  WORKSPACE_INPUT,
  WORKSPACE_SLUG,
} from "./tool.js";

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

  const writer = memberWriterOf(message);

  return writer.userId === userId ? "you" : writer.name;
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
  { db, userId }: AdmittedMemberValues,
  reached: Effect.Effect<Option.Option<ReachedAgent>, StoreFailure, DatabaseServices>,
  call: Effect.Effect<WireRecord, never, R>,
) {
  return orStoreRefusal(
    Effect.gen(function* () {
      const target = yield* reached;

      if (Option.isNone(target)) return yield* call;
      const { agentId, wakes } = target.value;

      const [agent] = yield* db.selectAgents(
        { taskId: agentTable.taskId, archivedAt: agentTable.archivedAt },
        eq(agentTable.id, agentId),
      );

      if (agent === undefined) return yield* call;
      const { taskId, archivedAt } = agent;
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
    Effect.flatMap(memberDb(userId), (db) => readInboxItem(db, threadId)),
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

const MEMBER_INBOX_BOUNDS = {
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

function readMemberInbox(userId: string, workspaceId: string, asked: MemberInboxAsked) {
  return orStoreRefusal(
    Effect.gen(function* () {
      const items = yield* workspaceInboxItems(yield* memberDb(userId), workspaceId);
      const listed = listedOf(items, userId, asked);
      const offset = asked.offset ?? 0;
      const page = listed.slice(offset, offset + MEMBER_INBOX_BOUNDS.THREADS_PAGE);
      const next = offset + MEMBER_INBOX_BOUNDS.THREADS_PAGE;

      const agentNames = yield* inboxThreadAgentNames(
        yield* memberDb(userId),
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

function readMemberThread(
  { db, userId }: AdmittedMemberValues,
  namedWorkspaceId: string | undefined,
  asked: { readonly threadId: string; readonly before?: string | undefined },
) {
  const { threadId, before } = asked;

  return orStoreRefusal(
    Effect.gen(function* () {
      const [home] = yield* db.selectInboxItems(
        { workspaceId: inboxItem.organizationId, agentId: inboxItem.agentId },
        and(
          eq(inboxItem.id, threadId),
          namedWorkspaceId === undefined
            ? undefined
            : eq(inboxItem.organizationId, namedWorkspaceId),
        ),
      );

      if (home === undefined) return agentToolRejected(MEMBER_INBOX_REFUSAL.NO_THREAD);
      const { workspaceId, agentId } = home;

      const [stored, page, agentNames] = yield* Effect.all(
        [
          readInboxItem(yield* memberDb(userId), threadId),
          inboxThreadPage(yield* memberDb(userId), threadId, before),
          inboxThreadAgentNames(yield* memberDb(userId), workspaceId, [agentId]),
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

function answerAskAsMember(
  member: AdmittedMemberValues,
  asked: { readonly threadId: string; readonly note: string; readonly answers: InboxAnswers },
) {
  const { userId } = member;

  const sent = {
    text: asked.note,
    clientKey: randomUUID(),
    attachments: [],
    answers: asked.answers,
  };

  const reply = inboxAnswersReply(asked.answers, asked.note);
  const wakes = (item: InboxItem) => inboxAnswerHeard(item, reply);

  const answered = Effect.flatMap(memberDb(userId), (db) =>
    answerAsMember(WRITER, db, asked.threadId, sent),
  ).pipe(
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

  return unlessUnreachable(member, threadAgent(userId, asked.threadId, always, wakes), answered);
}

function acknowledgeThreadAsMember(
  member: AdmittedMemberValues,
  asked: { readonly threadId: string; readonly revision: number },
) {
  const { userId } = member;

  const sent = { revision: asked.revision, clientKey: randomUUID() };

  const acknowledged = Effect.flatMap(memberDb(userId), (db) =>
    acknowledgeAsMember(WRITER, db, asked.threadId, sent),
  ).pipe(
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
    member,
    threadAgent(userId, asked.threadId, heardBare, heardBare),
    acknowledged,
  );
}

function replyAsMember(
  member: AdmittedMemberValues,
  asked: { readonly threadId: string; readonly text: string },
) {
  const { userId } = member;

  const sent = { text: asked.text, clientKey: randomUUID(), attachments: [] };

  const replied = Effect.flatMap(memberDb(userId), (db) =>
    messageAsMember(WRITER, db, asked.threadId, sent),
  ).pipe(
    Effect.map(({ item }) => accepted(item, userId)),
    Effect.catch((refusal) => Effect.succeed(refusedAs(refusal))),
  );

  return unlessUnreachable(member, threadAgent(userId, asked.threadId, always, always), replied);
}

function closeThreadAsMember(
  member: AdmittedMemberValues,
  asked: { readonly threadId: string; readonly revision: number },
) {
  const { userId } = member;

  const sent = { revision: asked.revision, clientKey: randomUUID() };

  const closed = Effect.flatMap(memberDb(userId), (db) =>
    closeAsMember(WRITER, db, asked.threadId, sent),
  ).pipe(
    Effect.map(({ item, taken }) =>
      taken ? accepted(item, userId) : agentToolRejected(MEMBER_INBOX_REFUSAL.MOVED),
    ),
    Effect.catch((refusal) => Effect.succeed(refusedAs(refusal))),
  );

  return unlessUnreachable(
    member,
    threadAgent(userId, asked.threadId, heardBare, heardBare),
    closed,
  );
}

function startThreadAsMember(
  member: AdmittedMemberValues,
  asked: { readonly agentId: string; readonly title?: string; readonly text: string },
) {
  const { userId } = member;

  const sent = {
    agentId: asked.agentId,
    title: inboxStartTitle(asked),
    titled: asked.title !== undefined,
    text: asked.text,
    clientKey: randomUUID(),
    attachments: [],
  };

  const started = Effect.flatMap(memberDb(userId), (db) =>
    startAsMember({}, WRITER, db, sent),
  ).pipe(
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
    member,
    Effect.succeed(Option.some({ agentId: asked.agentId, wakes: true })),
    started,
  );
}

function markThreadReadAsMember(
  userId: string,
  asked: { readonly threadId: string; readonly read: boolean },
) {
  return Effect.flatMap(memberDb(userId), (db) =>
    markReadAsMember(db, asked.threadId, !asked.read),
  ).pipe(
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

function markInboxReadAsMember(userId: string, workspaceId: string) {
  return orStoreRefusal(
    Effect.map(
      Effect.flatMap(memberDb(userId), (db) => markInboxAndThreadsRead(db, workspaceId)),
      ({ marked }): WireRecord => ({ status: ACTION_RESULT_STATUS.ACCEPTED, marked }),
    ),
  );
}

function remindThreadAsMember(
  userId: string,
  asked: { readonly threadId: string; readonly at: number | null },
) {
  const set = Effect.flatMap(memberDb(userId), (db) =>
    remindAsMember(db, asked.threadId, asked.at),
  ).pipe(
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

const THREAD_ID = describeWire(
  wireUuidSchema,
  `The thread's id, from ${MEMBER_MCP_TOOL.READ_INBOX}.`,
);

const READ_INBOX_REFUSAL = {
  BEFORE_WITHOUT_THREAD:
    "Not read: before pages one thread's messages, so name its threadId with it, and before only as a page's older answered it.",
} as const;

const ReadInboxInputSchema = Schema.Struct({
  workspace: Schema.optionalKey(
    describeWire(
      WORKSPACE_SLUG,
      "The workspace's slug; leave " +
        "it out to list every workspace the member belongs to in one answer, or to read a " +
        "threadId in whichever of them it stands.",
    ),
  ),
  threadId: Schema.optionalKey(
    describeWire(
      wireUuidSchema,
      "One thread to read in full, by its id as a list answered it; leave it out to list " +
        "threads.",
    ),
  ),
  before: Schema.optionalKey(
    describeWire(
      wireUuidSchema,
      "With threadId, the older a page of its messages answered, to read the page before it; " +
        "leave it out for the latest.",
    ),
  ),
  waitingOnMe: Schema.optionalKey(
    describeWire(
      Schema.Boolean,
      "true for only the open asks that wait on the member (waitsOnMember); leave it out for " +
        "every open thread.",
    ),
  ),
  settled: Schema.optionalKey(
    describeWire(
      Schema.Boolean,
      `true to list the latest ${INBOX_BOUNDS.MAX_SETTLED_TOLD} settled threads after the open ` +
        "ones; leave it out for open threads alone.",
    ),
  ),
  offset: Schema.optionalKey(
    describeWire(
      Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
      "How many of the listed threads to pass over: the nextOffset an earlier list answered, to " +
        "read the next page; leave it out for the first.",
    ),
  ),
});

export const READ_INBOX_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.READ_INBOX,
  description:
    "Read what waits on the member you act for in a workspace's inbox, where its coding agents " +
    "and Managers ask them things in threads. It lists the open threads they may read, " +
    "whichever member's agent posted them: those whose ask waits on the member first, then every other open ask, " +
    "then the open notices, each the latest changed first; waitingOnMe true keeps only the asks " +
    `waiting on the member, and settled true adds the latest ${INBOX_BOUNDS.MAX_SETTLED_TOLD} ` +
    `settled. It lists at most ${MEMBER_INBOX_BOUNDS.THREADS_PAGE} a page, with nextOffset ` +
    "where more stand, which offset reads the next page by. Each thread has its id, which the " +
    "other inbox tools take, its title, where it stands " +
    `(${Object.values(INBOX_STATUS).join(", ")}) and its revision, the agent that posted it ` +
    "(agentId, and agentTitle, how the member sees it named), who an open thread waits on by " +
    "name and whether its open ask waits on the member now (waitsOnMember), whether it is unread for " +
    "them, the type of its open ask where it holds one, and when it last changed " +
    "(lastActivityAt). Name a threadId to read that one thread in full: the same, with its " +
    "messages oldest first, each with its id, who wrote it (agent, `you` for the member, or " +
    "another member by name, with fromUserId to link a member by), its words, its files by " +
    "name, the ask it ends with and where that stands, and the answer a member's message " +
    "carries. An open ask reads whole: " +
    `a ${INBOX_ASK.DECIDE}'s options, those recommended, and whether several may be picked; a ` +
    `${INBOX_ASK.DO}'s steps, which the member does by hand; or an ${INBOX_ASK.ANSWER}'s ` +
    "fields, or none where words are the answer; and askId names the message it stands on, " +
    `which ${MEMBER_MCP_TOOL.ANSWER_ASK} takes, with openAsk holding it where it is older than ` +
    `the page. A page holds the latest messages up to about ${MEMBER_INBOX_BOUNDS.THREAD_CHARS} ` +
    "characters, and older, where earlier messages stand, is the before that reads the page " +
    `before it. ${acrossWorkspacesWords("threads")} A threadId read with workspace left out ` +
    "finds the thread in whichever of the member's workspaces it stands.",
  input: ReadInboxInputSchema,
  annotations: READ_ONLY,
  run: ({ workspace, threadId, before, ...asked }) =>
    workspace === undefined
      ? Effect.gen(function* () {
          const member = yield* AdmittedMember;

          if (threadId !== undefined) {
            return yield* readMemberThread(member, undefined, { threadId, before });
          }

          if (before !== undefined) {
            return agentToolRejected(READ_INBOX_REFUSAL.BEFORE_WITHOUT_THREAD);
          }

          if (asked.offset !== undefined) {
            return agentToolRejected(ACROSS_WORKSPACES_REFUSAL.OFFSET);
          }

          const workspaces = yield* listWorkspaces(member.userId);

          return yield* readAcrossWorkspaces(workspaces, "threads", (workspaceId) =>
            readMemberInbox(member.userId, workspaceId, asked),
          );
        })
      : inListedWorkspace(workspace, (member, workspaceId) => {
          if (threadId !== undefined) {
            return readMemberThread(member, workspaceId, { threadId, before });
          }

          if (before !== undefined) {
            return Effect.succeed(agentToolRejected(READ_INBOX_REFUSAL.BEFORE_WITHOUT_THREAD));
          }

          return readMemberInbox(member.userId, workspaceId, asked);
        }),
});

const ANSWER_FIELD_MISSING =
  `Not answered: answer.reply "${INBOX_REPLY.CHOSE}" takes choices (the option labels); ` +
  `"${INBOX_REPLY.SUBMITTED}" takes values (each field by its label); "${INBOX_REPLY.DONE}" ` +
  `and "${INBOX_REPLY.NOT_DONE}" take steps (the places of the steps done, from 0); ` +
  `"${INBOX_REPLY.ANSWERED}" takes none, its words in note.`;

const answerField = <S extends Schema.Top>(schema: S, description: string) =>
  describeWire(schema, description).pipe(
    Schema.annotateKey({ messageMissingKey: ANSWER_FIELD_MISSING }),
  );

const DONE_STEPS = (words: string) =>
  answerField(
    inboxAnswersSchema.fields.steps.schema,
    `The steps of the ${INBOX_ASK.DO} the member did, by their places from 0: ${words}`,
  );

const AskAnswerSchema = Schema.Union([
  Schema.Struct({
    reply: Schema.Literal(INBOX_REPLY.CHOSE),
    choices: answerField(
      inboxAnswersSchema.fields.choices.schema,
      "The labels of the options the member picks: one, or several where the ask lets several " +
        "be picked.",
    ),
  }),
  Schema.Struct({ reply: Schema.Literal(INBOX_REPLY.ANSWERED) }),
  Schema.Struct({
    reply: Schema.Literal(INBOX_REPLY.SUBMITTED),
    values: answerField(
      inboxAnswersSchema.fields.values.schema,
      "The fields the member fills: each by its field's label, with words, a number, one of a " +
        "select's options, or true or false, as its type asks; every required field filled.",
    ),
  }),
  Schema.Struct({
    reply: Schema.Literal(INBOX_REPLY.DONE),
    steps: DONE_STEPS("every one."),
  }),
  Schema.Struct({
    reply: Schema.Literal(INBOX_REPLY.NOT_DONE),
    steps: DONE_STEPS("those they did, or none."),
  }),
]);

const AnswerAskInputSchema = Schema.Struct({
  threadId: THREAD_ID,
  askId: describeWire(
    wireUuidSchema,
    `The id of the message whose ask you answer: the thread's askId, as ` +
      `${MEMBER_MCP_TOOL.READ_INBOX} answered it.`,
  ),
  answer: describeWire(
    AskAnswerSchema,
    `How the member answers, by its reply: ${INBOX_REPLY.CHOSE}, with choices, for a ` +
      `${INBOX_ASK.DECIDE}; ${INBOX_REPLY.ANSWERED}, with their words in note, where no option ` +
      `of a ${INBOX_ASK.DECIDE} fits or an ${INBOX_ASK.ANSWER} asks no fields; ` +
      `${INBOX_REPLY.SUBMITTED}, with values, for an ${INBOX_ASK.ANSWER}'s fields; and ` +
      `${INBOX_REPLY.DONE} or ${INBOX_REPLY.NOT_DONE}, with steps, for a ${INBOX_ASK.DO}.`,
  ),
  note: Schema.optionalKey(
    describeWire(
      Schema.Trim.check(Schema.isMaxLength(INBOX_BOUNDS.MAX_MESSAGE_CHARS)),
      `The member's words with the answer, in Markdown: the answer itself for ` +
        `${INBOX_REPLY.ANSWERED}, and otherwise anything they add; none where left out.`,
    ),
  ),
});

export const ANSWER_ASK_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.ANSWER_ASK,
  description:
    "Answer the open ask of a thread in the member's inbox as the member, as they would in the " +
    `window. Name the thread and its askId as ` +
    `${MEMBER_MCP_TOOL.READ_INBOX} answered them, and the member's answer. A ` +
    `${INBOX_ASK.DO}'s steps are things the member does by hand, such as a setting on GitHub ` +
    `or a secret: answer ${INBOX_REPLY.DONE}, with every step's place, only once every step is ` +
    `really done, and ${INBOX_REPLY.NOT_DONE} where they could not or would not; never mark one ` +
    "done to clear it away. Answer only what the member decided or told you to, and ask them " +
    "where you do not know their answer.",
  input: AnswerAskInputSchema,
  annotations: IDEMPOTENT_CHANGE,
  run: ({ threadId, askId, answer, note }) =>
    Effect.flatMap(AdmittedMember, (member) =>
      answerAskAsMember(member, {
        threadId,
        note: note ?? "",
        answers: { ask: askId, ...answer },
      }),
    ),
});

const AcknowledgeThreadInputSchema = Schema.Struct({
  threadId: THREAD_ID,
  revision: describeWire(
    Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
    `The thread's revision, as ${MEMBER_MCP_TOOL.READ_INBOX} answered it.`,
  ),
});

export const ACKNOWLEDGE_THREAD_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.ACKNOWLEDGE_THREAD,
  description:
    "Acknowledge a notice in the member's inbox, an open thread that holds no ask, as the " +
    "member's Got it in the window does, at the revision " +
    `${MEMBER_MCP_TOOL.READ_INBOX} answered, so a thread its agent changed since is not ` +
    "settled unseen. It tells the thread's agent the member saw it, where the agent waits to " +
    `hear; unlike ${MEMBER_MCP_TOOL.CLOSE_THREAD}, which tells it the member does not want ` +
    `what it asked. A thread that holds an ask is refused: answer it with ` +
    `${MEMBER_MCP_TOOL.ANSWER_ASK}. Acknowledge only what the member has seen or told you ` +
    "to.",
  input: AcknowledgeThreadInputSchema,
  annotations: IDEMPOTENT_CHANGE,
  run: (asked) =>
    Effect.flatMap(AdmittedMember, (member) => acknowledgeThreadAsMember(member, asked)),
});

const ReplyToThreadInputSchema = Schema.Struct({
  threadId: THREAD_ID,
  text: describeWire(
    Schema.Trim.check(Schema.isNonEmpty(), Schema.isMaxLength(INBOX_BOUNDS.MAX_MESSAGE_CHARS)),
    "The member's message, in Markdown, short and complete.",
  ),
});

export const REPLY_TO_THREAD_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.REPLY_TO_THREAD,
  description:
    "Write a message on a thread in the member's inbox as the member, open or settled. " +
    `It answers no ask, even one standing open: answer that with ` +
    `${MEMBER_MCP_TOOL.ANSWER_ASK}.`,
  input: ReplyToThreadInputSchema,
  annotations: ADDITIVE,
  run: (asked) => Effect.flatMap(AdmittedMember, (member) => replyAsMember(member, asked)),
});

const CloseThreadInputSchema = Schema.Struct({
  threadId: THREAD_ID,
  revision: describeWire(
    Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
    `The thread's revision, as ${MEMBER_MCP_TOOL.READ_INBOX} answered it.`,
  ),
});

export const CLOSE_THREAD_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.CLOSE_THREAD,
  description:
    "Close an open thread in the member's inbox without answering it, as the member, at the " +
    `revision ${MEMBER_MCP_TOOL.READ_INBOX} answered, so a thread its agent changed since is ` +
    "not closed unseen. An agent waiting on its answer is told at once that the member closed " +
    "it, which it takes as their not wanting what it asked; any other reads the close in its " +
    `own time. Close only what the member does not want.`,
  input: CloseThreadInputSchema,
  annotations: DESTRUCTIVE,
  run: (asked) => Effect.flatMap(AdmittedMember, (member) => closeThreadAsMember(member, asked)),
});

const MarkThreadReadInputSchema = Schema.Struct({
  threadId: THREAD_ID,
  read: describeWire(
    Schema.Boolean,
    "true to mark it read, as opening it does; false to mark it unread, which holds until the " +
      "member reads it again.",
  ),
});

export const MARK_THREAD_READ_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.MARK_THREAD_READ,
  description:
    "Mark a thread in the member's inbox read or unread for them alone, as they would in the " +
    "window: no other member's read moves, and no agent hears of it.",
  input: MarkThreadReadInputSchema,
  annotations: IDEMPOTENT_CHANGE,
  run: (asked) =>
    Effect.flatMap(AdmittedMember, (member) => markThreadReadAsMember(member.userId, asked)),
});

const MarkInboxReadInputSchema = Schema.Struct({ workspace: WORKSPACE_INPUT });

export const MARK_INBOX_READ_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.MARK_INBOX_READ,
  description:
    "Mark every thread of a workspace's inbox read for the member you act for, open or " +
    "settled, as Mark all read does in the window: no other member's read moves, and no agent " +
    "hears of it.",
  input: MarkInboxReadInputSchema,
  annotations: IDEMPOTENT_CHANGE,
  run: ({ workspace }) => asMemberInWorkspace(workspace, markInboxReadAsMember),
});

const RemindThreadInputSchema = Schema.Struct({
  threadId: THREAD_ID,
  at: describeWire(
    Schema.NullOr(dateTimeSchema),
    "When the thread comes back, as a time with its offset, such as 2026-10-20T09:00-07:00, " +
      "in the member's own zone where you know it; null to end a reminder set before.",
  ),
});

export const REMIND_THREAD_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.REMIND_THREAD,
  description:
    "Set a reminder on a thread in the member's inbox for them alone, as Remind me does in the " +
    "window: it stays out of their inbox until the time named, and comes back then, read or " +
    "unread as it stands. A reminder set again replaces the one before, and null ends it. No " +
    "agent hears of it.",
  input: RemindThreadInputSchema,
  annotations: IDEMPOTENT_CHANGE,
  run: ({ threadId, at }) =>
    Effect.flatMap(AdmittedMember, (member) =>
      remindThreadAsMember(member.userId, {
        threadId,
        at: at === null ? null : Date.parse(at),
      }),
    ),
});

const LATER_MESSAGE_ID_CHARS = 200;

const LaterMessageInputFields = {
  messageId: describeWire(
    Schema.Trim.check(Schema.isNonEmpty(), Schema.isMaxLength(LATER_MESSAGE_ID_CHARS)),
    `The message's id, as ${MEMBER_MCP_TOOL.READ_INBOX} answers it on each message of a thread.`,
  ),
  threadId: Schema.optionalKey(
    describeWire(
      wireUuidSchema,
      `The inbox thread the message is in, as ${MEMBER_MCP_TOOL.READ_INBOX} answered it; ` +
        "leave it out for a message of a Manager's chat.",
    ),
  ),
  agentId: Schema.optionalKey(
    describeWire(
      wireUuidSchema,
      "The Manager whose chat holds the message; leave it out for a message of an inbox thread.",
    ),
  ),
};

const RemindMessageInputSchema = Schema.Struct({
  ...LaterMessageInputFields,
  at: describeWire(
    Schema.NullOr(dateTimeSchema),
    "When the reminder comes due, as a time with its offset, such as 2026-10-20T09:00-07:00, " +
      "in the member's own zone where you know it; null to end a reminder set before, leaving " +
      "the message saved.",
  ),
});

export const REMIND_MESSAGE_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.REMIND_MESSAGE,
  description:
    "Set a reminder on one message for the member alone, as Remind me about this does in the " +
    "window: the message joins their Later list, and once the time comes it stands overdue " +
    "there until they complete it, change it, or end it. Reading the message settles nothing. " +
    "A reminder set again replaces the one before. Name the message by its id and either its " +
    "inbox thread or its Manager. No agent hears of it.",
  input: RemindMessageInputSchema,
  annotations: IDEMPOTENT_CHANGE,
  run: ({ at, ...message }) =>
    Effect.flatMap(AdmittedMember, (member) =>
      remindMessageAsMember(member.userId, {
        ...message,
        at: at === null ? null : Date.parse(at),
      }),
    ),
});

const SaveMessageInputSchema = Schema.Struct({
  ...LaterMessageInputFields,
  saved: describeWire(
    Schema.Boolean,
    "true to save it for later; false to take it out of Later, its reminder with it.",
  ),
});

export const SAVE_MESSAGE_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.SAVE_MESSAGE,
  description:
    "Save one message for later for the member alone, as Save for later does in the window, " +
    "or take it out of their Later list. A message already in Later stays as it stands, its " +
    "reminder kept. Name the message by its id and either its inbox thread or its Manager. No " +
    "agent hears of it.",
  input: SaveMessageInputSchema,
  annotations: DESTRUCTIVE,
  run: (asked) =>
    Effect.flatMap(AdmittedMember, (member) => saveMessageAsMember(member.userId, asked)),
});

const ListLaterInputSchema = Schema.Struct({
  filter: Schema.optionalKey(
    describeWire(
      Schema.Literals(Object.values(LATER_FILTER)),
      "Only the items that stand so: overdue, upcoming, no-reminder (saved with none), or " +
        "completed. Leave it out for every item not completed.",
    ),
  ),
});

export const LIST_LATER_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.LIST_LATER,
  description:
    "The member's Later list, across their workspaces: the messages they saved or set a " +
    "reminder on, overdue first, then upcoming by due time, then saved with none. Each " +
    "answers its id, where it stands, its times, and its message: its id, thread or " +
    "Manager, writer, and opening words.",
  input: ListLaterInputSchema,
  annotations: READ_ONLY,
  run: ({ filter }) =>
    Effect.flatMap(AdmittedMember, (member) => listLaterAsMember(member.userId, filter)),
});

const StartThreadInputSchema = Schema.Struct({
  agentId: AgentIdInputSchema.fields.agentId,
  title: Schema.optionalKey(
    describeWire(
      inboxStartRequestSchema.fields.title.schema,
      "The thread's subject; leave it out to have it titled from the message.",
    ),
  ),
  text: ReplyToThreadInputSchema.fields.text,
});

export const START_THREAD_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.START_THREAD,
  description:
    "Start a thread in the member's inbox with a coding agent they may message, as the member, " +
    "as a new mail is written: its subject and first message. " +
    `The agent answers on the thread, which ${MEMBER_MCP_TOOL.READ_INBOX} ` +
    "reads.",
  input: StartThreadInputSchema,
  annotations: ADDITIVE,
  run: (asked) => Effect.flatMap(AdmittedMember, (member) => startThreadAsMember(member, asked)),
});
