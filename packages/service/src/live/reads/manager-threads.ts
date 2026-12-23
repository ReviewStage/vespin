import { liveKeysIn, liveStatementOf } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import {
  memberWorkspaceIds,
  visibleManagerIds,
  workspaceReachableBy,
} from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { attachment } from "@repo/database/schemas/attachment";
import { inboxItem } from "@repo/database/schemas/inbox";
import { chatColumns, chatColumnsOf, inboxMessage } from "@repo/database/schemas/inbox-message";
import { laterItem } from "@repo/database/schemas/later-item";
import { managerChatPin } from "@repo/database/schemas/manager-chat-pin";
import { threadRead } from "@repo/database/schemas/thread-read";
import { type SyncTopic, TOPIC } from "@repo/database/sync/notification";
import {
  agentSync,
  attachmentSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  inboxItemSync,
  inboxMessageSync,
  laterItemSync,
  managerChatPinSync,
  managerChatReactionSync,
  managerMemberSync,
  memberSync,
  slackAgentThreadSync,
  taskSync,
  threadReadSync,
  userSync,
} from "@repo/database/sync/tables";
import { presentedClient } from "@repo/features/client-identity";
import { INBOX_STATUS } from "@repo/features/inbox-wire";
import {
  MANAGER_CHAT_PINS_READ,
  MANAGER_CHAT_PINS_SHOWN,
  MANAGER_THREAD_REPLIES_SHOWN,
  MANAGER_THREADS_CLAIMS,
  MANAGER_THREADS_PAGE,
  MANAGER_THREADS_READ,
} from "@repo/features/manager-threads-live";
import { MANAGER_CHAT_PIN_ROWS_READ, MANAGER_THREAD_ROWS_READ } from "@repo/features/messages-live";
import { and, desc, eq, exists, inArray, isNull, not, or, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect } from "effect";
import {
  THREAD_COLUMNS,
  THREAD_LAST_ACTIVE,
  THREAD_LATEST_SEQ,
  THREAD_MENTIONS_UNREAD,
  THREAD_PINNED_AT,
  THREAD_REPLY_COUNT,
  THREAD_ROOT,
  THREAD_ROOT_MESSAGE_ID,
  THREAD_UNREAD,
  threadAsksReader,
  threadReminderFor,
  threadsMemberIsIn,
  threadsPinnedOn,
} from "../../inbox/manager-threads.js";
import type { SyncMoved } from "../../sync/live-query.js";
import { bindLiveRead, liveRowsStatement, outerJoined, ownOrder } from "../live-read-binding.js";
import {
  managerChatMessageColumns,
  SLACK_THREAD_COLUMNS,
  settlesAsk,
} from "../manager-chat-rows.js";
import { admitManagerTopics, managerChatTopics } from "./manager-chat.js";
import {
  movedMessages,
  standing,
  filesStatement as threadFilesStatement,
  messagesStatement as threadMessagesStatement,
} from "./messages.js";
import { lostReach, lostReachWhere, TASK_ADMISSION_TABLES } from "./task-reach.js";

const SEQ = /^\d{1,15}$/u;

const RELEASED_THREADS_PAGE = 50;

const LATER_REPLY_TABLE = alias(inboxMessage, "later_reply");

const LATER_REPLY = chatColumnsOf(LATER_REPLY_TABLE);

const UNPINNED_TABLE = alias(inboxMessage, "unpinned_message");

const STILL_PINNED_TABLE = alias(inboxMessage, "still_pinned_message");

const OPEN_ASKED_TABLE = alias(inboxMessage, "open_asked_message");

const SINCE_ASKED_TABLE = alias(inboxMessage, "since_asked_message");

function beforeOf(before: string): SQL | undefined {
  if (before === "") return undefined;

  return SEQ.test(before) ? sql`${THREAD_LATEST_SEQ} < ${Number(before)}` : sql`false`;
}

function claimsFor(request: Request): string {
  const client = presentedClient(request.headers);

  if (client === undefined || client.apiVersion < MANAGER_THREADS_CLAIMS.API_VERSION) {
    return MANAGER_THREADS_CLAIMS.UNSERVED;
  }

  return client.apiVersion >= MANAGER_THREADS_CLAIMS.ASKS_API_VERSION
    ? MANAGER_THREADS_CLAIMS.ASKS
    : MANAGER_THREADS_CLAIMS.LOADED;
}

function claimsServed(claims: string): boolean {
  return claims === MANAGER_THREADS_CLAIMS.LOADED || claims === MANAGER_THREADS_CLAIMS.ASKS;
}

function claimsReader(userId: string, claims: string): SQL {
  return (
    or(
      THREAD_MENTIONS_UNREAD,
      sql`${threadReminderFor(userId).remindAt} is not null`,
      claims === MANAGER_THREADS_CLAIMS.ASKS ? threadAsksReader(userId) : undefined,
    ) ?? sql`false`
  );
}

function threadsShown(claims: string): number {
  return claimsServed(claims) ? MANAGER_THREADS_PAGE : RELEASED_THREADS_PAGE;
}

function newestOf(userId: string, before: string, claims: string) {
  return threadsMemberIsIn(
    userId,
    { agentId: THREAD_ROOT.agentId, rootId: THREAD_ROOT.id },
    { before: beforeOf(before) },
  )
    .orderBy(desc(THREAD_LATEST_SEQ), THREAD_ROOT.agentId, THREAD_ROOT.id)
    .limit(threadsShown(claims) + 1);
}

function claimsLoaded(before: string, claims: string): boolean {
  return claimsServed(claims) && before === "";
}

const PAGED = {
  THREADS: "paged_thread",
  AGENT_ID: "agent_id",
  ROOT_ID: "root_id",
  PLACE: "place",
  CLAIMS_READER: "claims_reader",
} as const;

function paged(field: Exclude<(typeof PAGED)[keyof typeof PAGED], typeof PAGED.THREADS>): SQL {
  return sql`${sql.identifier(PAGED.THREADS)}.${sql.identifier(field)}`;
}

function pageOf(userId: string, before: string, claims: string): SQL {
  if (!claimsLoaded(before, claims)) return sql`${newestOf(userId, before, claims)}`;

  const threads = threadsMemberIsIn(userId, {
    agentId: sql`${THREAD_ROOT.agentId}`.as(PAGED.AGENT_ID),
    rootId: sql`${THREAD_ROOT.id}`.as(PAGED.ROOT_ID),
    place:
      sql`row_number() over (order by ${THREAD_LATEST_SEQ} desc, ${THREAD_ROOT.agentId}, ${THREAD_ROOT.id})`.as(
        PAGED.PLACE,
      ),
    claimsReader: sql`${claimsReader(userId, claims)}`.as(PAGED.CLAIMS_READER),
  });

  return sql`select ${paged(PAGED.AGENT_ID)}, ${paged(PAGED.ROOT_ID)} from (${threads}) as ${sql.identifier(PAGED.THREADS)} where ${paged(PAGED.PLACE)} <= ${threadsShown(claims) + 1} or ${paged(PAGED.CLAIMS_READER)}`;
}

function claimedBeside(userId: string, before: string, claims: string): SQL | undefined {
  if (!claimsLoaded(before, claims)) return undefined;

  return sql`(${THREAD_ROOT.agentId}, ${THREAD_ROOT.id}) in (${pageOf(userId, before, claims)})`;
}

function threadColumns(userId: string) {
  const { readThrough } = THREAD_COLUMNS;

  return {
    columns: {
      agentId: THREAD_ROOT.agentId,
      rootId: THREAD_ROOT.id,
      rootSeq: sql<number>`(${THREAD_ROOT.seq})::float8`,
      latestSeq: THREAD_LATEST_SEQ,
      replyCount: THREAD_REPLY_COUNT,
      managerTitle: agentTable.title,
      managerFace: agentTable.face,
      unread: THREAD_UNREAD,
      mentionsUnread: THREAD_MENTIONS_UNREAD,
      asksReader: threadAsksReader(userId),
      markedUnread: sql<boolean>`coalesce(${threadRead.markedUnread}, false)`,
      remindMessageId: threadReminderFor(userId).chatId,
      setAside: threadReminderFor(userId).setAside,
    },
    instants: {
      lastActivityAt: THREAD_LAST_ACTIVE,
      readThrough,
      remindAt: threadReminderFor(userId).remindAt,
      remindThrough: sql<Date | null>`null::timestamptz`,
      doneThrough: outerJoined(threadRead.doneThrough),
    },
  };
}

function threadsStatement(userId: string, before: string, claims: string) {
  const claimed = claimedBeside(userId, before, claims);

  return liveRowsStatement(
    MANAGER_THREADS_READ.parts.threads,
    { ordered: false, ...threadColumns(userId) },
    (selection) => {
      const threads = threadsMemberIsIn(userId, selection, {
        before: claimed ?? beforeOf(before),
      }).orderBy(desc(THREAD_LATEST_SEQ), THREAD_ROOT.agentId, THREAD_ROOT.id);

      return ownOrder(claimed === undefined ? threads.limit(threadsShown(claims) + 1) : threads);
    },
  );
}

const LATER_SHOWN_REPLIES = queryBuilder
  .select({ one: sql`1` })
  .from(LATER_REPLY_TABLE)
  .where(
    and(
      eq(LATER_REPLY.agentId, chatColumns.agentId),
      eq(LATER_REPLY.threadRoot, chatColumns.threadRoot),
      sql`${LATER_REPLY.seq} > ${chatColumns.seq}`,
      sql`not ${settlesAsk(LATER_REPLY_TABLE)}`,
    ),
  )
  .limit(MANAGER_THREAD_REPLIES_SHOWN);

const AMONG_LATEST_REPLIES = sql`(select count(*) from (${LATER_SHOWN_REPLIES}) as later_shown) < ${MANAGER_THREAD_REPLIES_SHOWN}`;

const ASK_KEYED = exists(
  queryBuilder
    .select({ one: sql`1` })
    .from(inboxItem)
    .where(and(eq(inboxItem.agentId, chatColumns.agentId), eq(inboxItem.key, chatColumns.id))),
);

function fromOpenAsk(userId: string): SQL {
  const saidSince = queryBuilder
    .select({ id: SINCE_ASKED_TABLE.id })
    .from(inboxItem)
    .innerJoin(
      OPEN_ASKED_TABLE,
      and(
        eq(OPEN_ASKED_TABLE.id, inboxItem.openAskMessageId),
        eq(OPEN_ASKED_TABLE.agentId, inboxItem.agentId),
      ),
    )
    .innerJoin(
      SINCE_ASKED_TABLE,
      and(
        eq(SINCE_ASKED_TABLE.agentId, OPEN_ASKED_TABLE.agentId),
        eq(SINCE_ASKED_TABLE.threadRoot, OPEN_ASKED_TABLE.threadRoot),
        sql`${SINCE_ASKED_TABLE.seq} >= ${OPEN_ASKED_TABLE.seq}`,
      ),
    )
    .where(
      and(
        eq(inboxItem.status, INBOX_STATUS.OPEN),
        workspaceReachableBy(userId, inboxItem.organizationId),
      ),
    );

  return inArray(inboxMessage.id, saidSince);
}

function shownInThread(userId: string): SQL | undefined {
  return and(
    sql`not ${settlesAsk(inboxMessage)}`,
    or(isNull(chatColumns.threadRoot), AMONG_LATEST_REPLIES, ASK_KEYED, fromOpenAsk(userId)),
  );
}

const THREAD_MESSAGE_TABLE = alias(inboxMessage, "thread_message");

const THREAD_MESSAGE = chatColumnsOf(THREAD_MESSAGE_TABLE);

function inThreads(threads: SQL): SQL {
  const agentId = sql`shown_thread.agent_id`;
  const rootId = sql`shown_thread.root_id`;

  const root = queryBuilder
    .select({ id: THREAD_MESSAGE_TABLE.id })
    .from(THREAD_MESSAGE_TABLE)
    .where(
      and(
        eq(THREAD_MESSAGE.agentId, agentId),
        eq(THREAD_MESSAGE.id, rootId),
        isNull(THREAD_MESSAGE.threadRoot),
      ),
    );

  const replies = queryBuilder
    .select({ id: THREAD_MESSAGE_TABLE.id })
    .from(THREAD_MESSAGE_TABLE)
    .where(and(eq(THREAD_MESSAGE.agentId, agentId), eq(THREAD_MESSAGE.threadRoot, rootId)));

  return sql`${inboxMessage.id} in (select said.id from (${threads}) as shown_thread(agent_id, root_id) cross join lateral ((${root}) union all (${replies})) as said)`;
}

function messagesStatement(userId: string, before: string, claims: string) {
  const { columns, instants } = managerChatMessageColumns(userId);
  const inPage = inThreads(pageOf(userId, before, claims));

  return liveRowsStatement(
    MANAGER_THREADS_READ.parts.messages,
    {
      columns: { agentId: chatColumns.agentId, ...columns, ...SLACK_THREAD_COLUMNS },
      instants,
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(inboxMessage)
        .where(and(inPage, shownInThread(userId))),
  );
}

const PINNED = exists(
  queryBuilder
    .select({ one: sql`1` })
    .from(managerChatPin)
    .where(
      and(
        eq(managerChatPin.agentId, chatColumns.agentId),
        eq(managerChatPin.messageId, chatColumns.id),
      ),
    ),
);

function pinnedOrShown(userId: string): SQL | undefined {
  return or(
    isNull(chatColumns.threadRoot),
    AMONG_LATEST_REPLIES,
    ASK_KEYED,
    fromOpenAsk(userId),
    PINNED,
  );
}

function pinnedShown(userId: string): SQL | undefined {
  return and(sql`not ${settlesAsk(inboxMessage)}`, pinnedOrShown(userId));
}

function pinnedPageOf(userId: string, agentId: string) {
  return threadsPinnedOn(userId, agentId, {
    agentId: THREAD_ROOT.agentId,
    rootId: THREAD_ROOT.id,
  })
    .orderBy(desc(THREAD_PINNED_AT), desc(THREAD_ROOT.seq))
    .limit(MANAGER_CHAT_PINS_SHOWN);
}

function pinnedThreadsStatement(userId: string, agentId: string) {
  const { columns, instants } = threadColumns(userId);

  return liveRowsStatement(
    MANAGER_CHAT_PINS_READ.parts.threads,
    { ordered: false, columns, instants: { ...instants, pinnedAt: THREAD_PINNED_AT } },
    (selection) =>
      ownOrder(
        threadsPinnedOn(userId, agentId, selection)
          .orderBy(desc(THREAD_PINNED_AT), desc(THREAD_ROOT.seq))
          .limit(MANAGER_CHAT_PINS_SHOWN),
      ),
  );
}

function pinnedMessagesStatement(userId: string, agentId: string) {
  const { columns, instants } = managerChatMessageColumns(userId);
  const inPage = inThreads(sql`${pinnedPageOf(userId, agentId)}`);

  return liveRowsStatement(
    MANAGER_CHAT_PINS_READ.parts.messages,
    {
      columns: { agentId: chatColumns.agentId, ...columns, ...SLACK_THREAD_COLUMNS },
      instants,
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(inboxMessage)
        .where(and(eq(chatColumns.agentId, agentId), inPage, pinnedShown(userId))),
  );
}

function topicsOf(userId: string) {
  return Effect.map(memberWorkspaceIds(userId), (workspaceIds): readonly SyncTopic[] => [
    [TOPIC.ACCOUNT, userId],
    ...workspaceIds.map((workspaceId): SyncTopic => [TOPIC.WORKSPACE_MANAGER_CHATS, workspaceId]),
  ]);
}

export const managerThreadsRead = bindLiveRead(MANAGER_THREADS_READ, {
  reads: [
    inboxMessageSync,
    managerChatReactionSync,
    managerChatPinSync,
    agentSync,
    memberSync,
    userSync,
    threadReadSync,
    laterItemSync,
    inboxItemSync,
    taskSync,
    githubPersonalTokenSync,
    githubRepositoryReadSync,
    managerMemberSync,
  ],
  topics: ({ userId }) => topicsOf(userId),
  statements: ({ userId, before, claims }) => ({
    threads: threadsStatement(userId, before, claims),
    messages: messagesStatement(userId, before, claims),
  }),
  serve: (_params, _query, request) => Effect.succeed({ claims: claimsFor(request) }),
});

export const managerChatPinsRead = bindLiveRead(MANAGER_CHAT_PINS_READ, {
  reads: [
    inboxMessageSync,
    managerChatReactionSync,
    managerChatPinSync,
    slackAgentThreadSync,
    attachmentSync,
    agentSync,
    memberSync,
    userSync,
    threadReadSync,
    laterItemSync,
    inboxItemSync,
    taskSync,
    githubPersonalTokenSync,
    githubRepositoryReadSync,
    managerMemberSync,
  ],
  topics: managerChatTopics,
  statements: ({ userId, id }) => ({
    threads: pinnedThreadsStatement(userId, id),
    messages: pinnedMessagesStatement(userId, id),
  }),
  admitTopics: admitManagerTopics,
});

function shownIdsOf(shown: SQL | undefined) {
  const replies = queryBuilder
    .select({ id: inboxMessage.id })
    .from(inboxMessage)
    .where(
      and(
        eq(chatColumns.agentId, THREAD_ROOT.agentId),
        eq(chatColumns.threadRoot, THREAD_ROOT.id),
        shown,
      ),
    )
    .orderBy(chatColumns.seq);

  return sql<readonly string[]>`array(${replies})`;
}

function threadRowsStatement(userId: string, narrowed: SQL | undefined, shown: number | undefined) {
  const { columns, instants } = threadColumns(userId);

  return liveRowsStatement(
    MANAGER_THREAD_ROWS_READ.parts.threads,
    {
      ordered: false,
      columns: {
        ...columns,
        rootMessageId: THREAD_ROOT_MESSAGE_ID,
        shownIds: shownIdsOf(shownInThread(userId)),
      },
      instants,
    },
    (selection) => {
      const threads = threadsMemberIsIn(userId, selection, { before: narrowed }).orderBy(
        desc(THREAD_LATEST_SEQ),
        THREAD_ROOT.agentId,
        THREAD_ROOT.id,
      );

      return ownOrder(shown === undefined ? threads : threads.limit(shown + 1));
    },
  );
}

function memberThreadsOf(userId: string, narrowed: SQL | undefined) {
  return threadsMemberIsIn(
    userId,
    { agentId: THREAD_ROOT.agentId, rootId: THREAD_ROOT.id },
    { before: narrowed },
  );
}

function rootsOf(where: SQL) {
  return queryBuilder
    .select({
      agentId: inboxMessage.agentId,
      rootId: sql`coalesce(${inboxMessage.threadRoot}, ${inboxMessage.chatId})`,
    })
    .from(inboxMessage)
    .where(where);
}

function rootsAmong(where: SQL): SQL {
  return sql`(${THREAD_ROOT.agentId}, ${THREAD_ROOT.id}) in (${rootsOf(where)})`;
}

function repliedThreadsOf(moved: SyncMoved): SQL {
  const filed = queryBuilder
    .select({ id: attachment.inboxMessageId })
    .from(attachment)
    .where(liveKeysIn(attachment.id, moved.keys(attachmentSync, attachment.id)));

  const asked = queryBuilder
    .select({ agentId: inboxItem.agentId, key: inboxItem.key })
    .from(inboxItem)
    .where(liveKeysIn(inboxItem.id, moved.keys(inboxItemSync, inboxItem.id)));

  return rootsAmong(
    or(
      movedMessages(moved),
      inArray(inboxMessage.id, filed),
      sql`(${inboxMessage.agentId}, ${inboxMessage.chatId}) in (${asked})`,
    ) ?? sql`false`,
  );
}

function markedThreadsOf(moved: SyncMoved): SQL {
  return (
    or(
      rootsAmong(liveKeysIn(inboxMessage.id, moved.keys(laterItemSync, laterItem.messageId))),
      liveKeysIn(THREAD_ROOT.id, moved.keys(threadReadSync, threadRead.threadId)),
      liveKeysIn(THREAD_ROOT.agentId, moved.keys(agentSync, agentTable.id)),
    ) ?? sql`false`
  );
}

function shownIn(userId: string, threads: SQL): SQL {
  return and(inThreads(threads), shownInThread(userId)) ?? sql`false`;
}

function threadRowsParts(userId: string, before: string, claims: string) {
  const claimed = claimedBeside(userId, before, claims);
  const shown = shownIn(userId, pageOf(userId, before, claims));

  return {
    threads: threadRowsStatement(
      userId,
      claimed ?? beforeOf(before),
      claimed === undefined ? threadsShown(claims) : undefined,
    ),
    messages: threadMessagesStatement(userId, shown),
    files: threadFilesStatement(shown),
  };
}

function threadRowsDelta(userId: string, before: string, claims: string, moved: SyncMoved) {
  const replied = and(beforeOf(before), repliedThreadsOf(moved));
  const touched = and(beforeOf(before), or(repliedThreadsOf(moved), markedThreadsOf(moved)));

  const drawn = claimsLoaded(before, claims)
    ? or(replied, and(touched, claimsReader(userId, claims)))
    : replied;

  const shown = shownIn(userId, sql`${memberThreadsOf(userId, drawn)}`);

  return {
    threads: threadRowsStatement(userId, touched, undefined),
    messages: threadMessagesStatement(userId, shown),
    files: threadFilesStatement(shown),
  };
}

function rootsStanding(userId: string, keys: readonly string[]) {
  const stillThreads = memberThreadsOf(userId, liveKeysIn(THREAD_ROOT_MESSAGE_ID, keys));

  return liveStatementOf(
    queryBuilder
      .select({ id: sql<string>`${inboxMessage.id}::text`.as("id") })
      .from(inboxMessage)
      .where(
        and(
          liveKeysIn(inboxMessage.id, keys),
          sql`not (${inboxMessage.threadRoot} is null and ${inboxMessage.agentId} is not null and (${inboxMessage.agentId}, ${inboxMessage.chatId}) not in (${stillThreads}))`,
        ),
      ),
  );
}

function threadRowsTopics(userId: string) {
  return Effect.map(
    Effect.all([memberWorkspaceIds(userId), visibleManagerIds(userId)]),
    ([workspaceIds, managerIds]): readonly SyncTopic[] => [
      [TOPIC.ACCOUNT, userId],
      ...workspaceIds.flatMap((workspaceId): readonly SyncTopic[] => [
        [TOPIC.WORKSPACE, workspaceId],
        [TOPIC.WORKSPACE_PEOPLE, workspaceId],
      ]),
      ...managerIds.map((agentId): SyncTopic => [TOPIC.AGENT, agentId]),
    ],
  );
}

export const managerThreadRowsRead = bindLiveRead(MANAGER_THREAD_ROWS_READ, {
  reads: [
    inboxMessageSync,
    managerChatReactionSync,
    managerChatPinSync,
    slackAgentThreadSync,
    attachmentSync,
    agentSync,
    memberSync,
    userSync,
    threadReadSync,
    laterItemSync,
    inboxItemSync,
    taskSync,
    githubPersonalTokenSync,
    githubRepositoryReadSync,
    managerMemberSync,
  ],
  topics: ({ userId }) => threadRowsTopics(userId),
  statements: ({ userId, before, claims }) => threadRowsParts(userId, before, claims),
  delta: {
    whole: TASK_ADMISSION_TABLES,
    anyTopic: [],
    own: {
      threads: { table: inboxMessageSync, column: inboxMessage.id },
      messages: inboxMessageSync,
      files: { table: attachmentSync, column: attachment.id },
    },
    withheld: ({ userId }, moved) => ({
      threads: rootsStanding(userId, moved.keys(inboxMessageSync, inboxMessage.id)),
      messages: standing(inboxMessage, moved.keys(inboxMessageSync, inboxMessage.id)),
      files: standing(attachment, moved.keys(attachmentSync, attachment.id)),
    }),
    lost: ({ userId }, moved) => lostReach(userId, moved),
    statements: ({ userId, before, claims }, moved) =>
      threadRowsDelta(userId, before, claims, moved),
  },
  serve: (_params, _query, request) => Effect.succeed({ claims: claimsFor(request) }),
});

function pinnedThreadRowsStatement(userId: string, agentId: string, narrowed: SQL | undefined) {
  const { columns, instants } = threadColumns(userId);

  return liveRowsStatement(
    MANAGER_CHAT_PIN_ROWS_READ.parts.threads,
    {
      ordered: false,
      columns: {
        ...columns,
        rootMessageId: THREAD_ROOT_MESSAGE_ID,
        shownIds: shownIdsOf(pinnedShown(userId)),
      },
      instants: { ...instants, pinnedAt: THREAD_PINNED_AT },
    },
    (selection) =>
      ownOrder(
        threadsPinnedOn(userId, agentId, selection, narrowed)
          .orderBy(desc(THREAD_PINNED_AT), desc(THREAD_ROOT.seq))
          .limit(MANAGER_CHAT_PINS_SHOWN),
      ),
  );
}

function pinnedShownIn(userId: string, agentId: string, threads: SQL): SQL {
  return (
    and(eq(chatColumns.agentId, agentId), inThreads(threads), pinnedShown(userId)) ?? sql`false`
  );
}

function inPinnedPage(userId: string, agentId: string): SQL {
  return sql`(${THREAD_ROOT.agentId}, ${THREAD_ROOT.id}) in (${pinnedPageOf(userId, agentId)})`;
}

function pinRowsParts(userId: string, agentId: string) {
  const shown = pinnedShownIn(userId, agentId, sql`${pinnedPageOf(userId, agentId)}`);

  return {
    threads: pinnedThreadRowsStatement(userId, agentId, undefined),
    messages: threadMessagesStatement(userId, shown),
    files: threadFilesStatement(shown),
  };
}

function pinRowsDelta(userId: string, agentId: string, moved: SyncMoved) {
  const page = inPinnedPage(userId, agentId);
  const replied = and(page, repliedThreadsOf(moved));
  const touched = and(page, or(repliedThreadsOf(moved), markedThreadsOf(moved)));

  const repliedThreads = threadsPinnedOn(
    userId,
    agentId,
    { agentId: THREAD_ROOT.agentId, rootId: THREAD_ROOT.id },
    replied,
  );

  const pins = moved.keys(managerChatPinSync, managerChatPin.messageId);

  const repinned =
    pins.length === 0
      ? undefined
      : and(
          liveKeysIn(inboxMessage.chatId, pins),
          pinnedShownIn(userId, agentId, sql`${pinnedPageOf(userId, agentId)}`),
        );

  const shown = or(pinnedShownIn(userId, agentId, sql`${repliedThreads}`), repinned) ?? sql`false`;

  return {
    threads: pinnedThreadRowsStatement(userId, agentId, touched),
    messages: threadMessagesStatement(userId, shown),
    files: threadFilesStatement(shown),
  };
}

function pinnedRootsStanding(userId: string, agentId: string, keys: readonly string[]) {
  return liveStatementOf(
    queryBuilder
      .select({ id: sql<string>`${inboxMessage.id}::text`.as("id") })
      .from(inboxMessage)
      .where(
        and(
          liveKeysIn(inboxMessage.id, keys),
          sql`not (${inboxMessage.threadRoot} is null and (${inboxMessage.agentId}, ${inboxMessage.chatId}) not in (${pinnedPageOf(userId, agentId)}))`,
        ),
      ),
  );
}

function movedPinWhere(pins: readonly string[], where: SQL): SQL {
  return sql`exists (select 1 from jsonb_array_elements_text(${JSON.stringify([...new Set(pins)])}::jsonb) as moved_pin(chat_id) where ${where})`;
}

function unpinnedWhere(userId: string, agentId: string, moved: SyncMoved): SQL | undefined {
  const pins = moved.keys(managerChatPinSync, managerChatPin.messageId);

  if (pins.length === 0) return undefined;

  const stillPinned = queryBuilder
    .select({ one: sql`1` })
    .from(managerChatPin)
    .innerJoin(
      STILL_PINNED_TABLE,
      and(
        eq(STILL_PINNED_TABLE.agentId, managerChatPin.agentId),
        eq(STILL_PINNED_TABLE.chatId, managerChatPin.messageId),
      ),
    )
    .where(
      and(
        eq(managerChatPin.agentId, agentId),
        sql`coalesce(${STILL_PINNED_TABLE.threadRoot}, ${STILL_PINNED_TABLE.chatId}) = coalesce(${UNPINNED_TABLE.threadRoot}, ${UNPINNED_TABLE.chatId})`,
      ),
    );

  const unpinned = exists(
    queryBuilder
      .select({ one: sql`1` })
      .from(UNPINNED_TABLE)
      .where(
        and(
          eq(UNPINNED_TABLE.agentId, agentId),
          liveKeysIn(UNPINNED_TABLE.chatId, pins),
          not(exists(stillPinned)),
        ),
      ),
  );

  const pinMessage = queryBuilder
    .select({ one: sql`1` })
    .from(inboxMessage)
    .where(and(eq(inboxMessage.agentId, agentId), sql`${inboxMessage.chatId} = moved_pin.chat_id`));

  const pinStanding = queryBuilder
    .select({ one: sql`1` })
    .from(managerChatPin)
    .where(
      and(
        eq(managerChatPin.agentId, agentId),
        sql`${managerChatPin.messageId} = moved_pin.chat_id`,
      ),
    );

  const unshown = queryBuilder
    .select({ one: sql`1` })
    .from(inboxMessage)
    .where(
      and(
        eq(inboxMessage.agentId, agentId),
        sql`${inboxMessage.chatId} = moved_pin.chat_id`,
        inThreads(sql`${pinnedPageOf(userId, agentId)}`),
        sql`not ${settlesAsk(inboxMessage)}`,
        not(pinnedOrShown(userId) ?? sql`false`),
      ),
    );

  const atCap = sql`(${queryBuilder
    .select({
      threads: sql`count(distinct coalesce(${STILL_PINNED_TABLE.threadRoot}, ${STILL_PINNED_TABLE.chatId}))`,
    })
    .from(managerChatPin)
    .innerJoin(
      STILL_PINNED_TABLE,
      and(
        eq(STILL_PINNED_TABLE.agentId, managerChatPin.agentId),
        eq(STILL_PINNED_TABLE.chatId, managerChatPin.messageId),
      ),
    )
    .where(eq(managerChatPin.agentId, agentId))}) >= ${MANAGER_CHAT_PINS_SHOWN}`;

  return or(
    unpinned,
    movedPinWhere(pins, sql`not exists (${pinMessage})`),
    movedPinWhere(pins, sql`exists (${unshown})`),
    and(movedPinWhere(pins, sql`not exists (${pinStanding})`), atCap),
  );
}

function pinsLost(userId: string, agentId: string, moved: SyncMoved) {
  const lost = or(lostReachWhere(userId, moved), unpinnedWhere(userId, agentId, moved));

  if (lost === undefined) return undefined;

  return liveStatementOf(
    queryBuilder
      .select({ id: sql<string>`${userId}::text` })
      .from(sql`(select 1) as "one"`)
      .where(lost),
  );
}

export const managerChatPinRowsRead = bindLiveRead(MANAGER_CHAT_PIN_ROWS_READ, {
  reads: [
    inboxMessageSync,
    managerChatReactionSync,
    managerChatPinSync,
    slackAgentThreadSync,
    attachmentSync,
    agentSync,
    memberSync,
    userSync,
    threadReadSync,
    laterItemSync,
    inboxItemSync,
    taskSync,
    githubPersonalTokenSync,
    githubRepositoryReadSync,
    managerMemberSync,
  ],
  topics: managerChatTopics,
  statements: ({ userId, id }) => pinRowsParts(userId, id),
  delta: {
    whole: TASK_ADMISSION_TABLES,
    anyTopic: [],
    own: {
      threads: { table: inboxMessageSync, column: inboxMessage.id },
      messages: inboxMessageSync,
      files: { table: attachmentSync, column: attachment.id },
    },
    withheld: ({ userId, id }, moved) => ({
      threads: pinnedRootsStanding(userId, id, moved.keys(inboxMessageSync, inboxMessage.id)),
      messages: standing(inboxMessage, moved.keys(inboxMessageSync, inboxMessage.id)),
      files: standing(attachment, moved.keys(attachmentSync, attachment.id)),
    }),
    lost: ({ userId, id }, moved) => pinsLost(userId, id, moved),
    statements: ({ userId, id }, moved) => pinRowsDelta(userId, id, moved),
  },
  admitTopics: admitManagerTopics,
});
