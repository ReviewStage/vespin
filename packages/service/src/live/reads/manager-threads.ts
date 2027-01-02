import { liveKeysIn, liveStatementOf } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { threadMark } from "@repo/database/models/thread-reads";
import {
  agentVisibleTo,
  memberWorkspaceIds,
  visibleManagerIds,
} from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { attachment } from "@repo/database/schemas/attachment";
import { inboxItem } from "@repo/database/schemas/inbox";
import { chatColumns, inboxMessage } from "@repo/database/schemas/inbox-message";
import { laterItem } from "@repo/database/schemas/later-item";
import { managerChatPin } from "@repo/database/schemas/manager-chat-pin";
import { type SyncTopic, TOPIC } from "@repo/database/sync/notification";
import {
  agentSync,
  attachmentSync,
  inboxItemSync,
  inboxMessageSync,
  laterItemSync,
  managerChatPinSync,
  managerChatReactionSync,
  readStateSync,
  slackAgentThreadSync,
  userSync,
} from "@repo/database/sync/tables";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { presentedClient } from "@repo/features/client-identity";
import {
  MANAGER_CHAT_PINS_READ,
  MANAGER_CHAT_PINS_SHOWN,
  MANAGER_THREADS_CLAIMS,
  MANAGER_THREADS_PAGE,
  MANAGER_THREADS_READ,
} from "@repo/features/manager-threads-live";
import { MANAGER_CHAT_PIN_ROWS_READ, MANAGER_THREAD_ROWS_READ } from "@repo/features/messages-live";
import {
  and,
  desc,
  eq,
  exists,
  inArray,
  not,
  or,
  type SQL,
  type SQLWrapper,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect } from "effect";
import { filesStatement, markedThreadIds } from "../../inbox/inbox-store.js";
import {
  THREAD_LAST_ACTIVE,
  THREAD_LATEST_SEQ,
  THREAD_PINNED,
  THREAD_PINNED_AT,
  THREAD_READ_THROUGH,
  THREAD_REPLY_COUNT,
  THREAD_ROOT,
  THREAD_ROOT_MESSAGE_ID,
  THREAD_UNREAD,
  threadAsksReader,
  threadMentionsUnread,
  threadReminderFor,
  threadsMemberIsIn,
  threadsPinnedOn,
} from "../../inbox/manager-threads.js";
import type { SyncMoved } from "../../sync/live-query.js";
import { bindLiveRead, liveRowsStatement, outerJoined, ownOrder } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";
import { managerChatMessageColumns, SLACK_THREAD_COLUMNS } from "../manager-chat-rows.js";
import { inThreads, pinnedLeftOut, pinnedShown, shownInThread } from "../thread-shown.js";
import { managerChatTopics } from "./manager-chat.js";
import {
  movedMessageWays,
  standing,
  messagesStatement as threadMessagesStatement,
} from "./messages.js";
import { lostReachWhere } from "./task-reach.js";

const SEQ = /^\d{1,15}$/u;

const UNPINNED_TABLE = alias(inboxMessage, "unpinned_message");

const STILL_PINNED_TABLE = alias(inboxMessage, "still_pinned_message");

function beforeOf(before: string): SQL | undefined {
  if (before === "") return undefined;

  return SEQ.test(before) ? sql`${THREAD_LATEST_SEQ} < ${Number(before)}` : sql`false`;
}

function claimsFor(request: Request): string {
  const client = presentedClient(request.headers);

  return client !== undefined && client.apiVersion >= MANAGER_THREADS_CLAIMS.PINS_API_VERSION
    ? MANAGER_THREADS_CLAIMS.PINS
    : MANAGER_THREADS_CLAIMS.ASKS;
}

function claimsReader(userId: string, claims: string): SQL {
  return (
    or(
      threadMentionsUnread(userId),
      sql`${threadReminderFor(userId).remindAt} is not null`,
      threadAsksReader(userId),
      claims === MANAGER_THREADS_CLAIMS.PINS ? THREAD_PINNED : undefined,
    ) ?? sql`false`
  );
}

function pageOf(userId: string, before: string, claims: string): SQL {
  if (before !== "") {
    const newest = memberThreadsOf(userId, beforeOf(before))
      .orderBy(desc(THREAD_LATEST_SEQ), THREAD_ROOT.agentId, THREAD_ROOT.id)
      .limit(MANAGER_THREADS_PAGE + 1);

    return sql`${newest}`;
  }

  const candidates = threadsMemberIsIn(userId, {
    agentId: sql`${THREAD_ROOT.agentId}`.as("agent_id"),
    rootId: sql`${THREAD_ROOT.id}`.as("root_id"),
    place:
      sql`row_number() over (order by ${THREAD_LATEST_SEQ} desc, ${THREAD_ROOT.agentId}, ${THREAD_ROOT.id})`.as(
        "place",
      ),
    claimed: claimsReader(userId, claims).as("claimed"),
  });

  return sql`with candidate as (${candidates}) select agent_id, root_id from candidate where place <= ${MANAGER_THREADS_PAGE + 1} or claimed`;
}

function claimedBeside(userId: string, before: string, claims: string): SQL | undefined {
  if (before !== "") return undefined;

  return sql`(${THREAD_ROOT.agentId}, ${THREAD_ROOT.id}) in (${pageOf(userId, before, claims)})`;
}

function threadColumns(userId: string) {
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
      mentionsUnread: threadMentionsUnread(userId),
      asksReader: threadAsksReader(userId),
      pinned: THREAD_PINNED,
      markedUnread: sql<boolean>`coalesce(${threadMark.markedUnread}, false)`,
      remindMessageId: threadReminderFor(userId).chatId,
      setAside: threadReminderFor(userId).setAside,
    },
    instants: {
      lastActivityAt: THREAD_LAST_ACTIVE,
      readThrough: THREAD_READ_THROUGH,
      remindAt: threadReminderFor(userId).remindAt,
      remindThrough: sql<Date | null>`null::timestamptz`,
      doneThrough: outerJoined(threadMark.doneThrough),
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

      return ownOrder(claimed === undefined ? threads.limit(MANAGER_THREADS_PAGE + 1) : threads);
    },
  );
}

function shownTo(userId: string): SQL | undefined {
  const managers = queryBuilder
    .select({ id: agentTable.id })
    .from(agentTable)
    .where(and(eq(agentTable.kind, AGENT_KIND.MANAGER), agentVisibleTo(userId)));

  return shownInThread(sql`${managers}`);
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
        .where(and(inPage, shownTo(userId))),
  );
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
        .where(pinnedShownIn(agentId, sql`${pinnedPageOf(userId, agentId)}`)),
  );
}

function topicsOf(userId: string) {
  return Effect.map(memberWorkspaceIds(userId), (workspaceIds): readonly SyncTopic[] => [
    [TOPIC.ACCOUNT, userId],
    [TOPIC.ACCOUNT_THREAD_READ, userId],
    ...workspaceIds.map((workspaceId): SyncTopic => [TOPIC.WORKSPACE_MANAGER_CHATS, workspaceId]),
  ]);
}

export const managerThreadsRead = bindLiveRead(MANAGER_THREADS_READ, {
  scope: { of: LIVE_SCOPE.MANAGERS },
  reads: [
    inboxMessageSync,
    managerChatReactionSync,
    managerChatPinSync,
    slackAgentThreadSync,
    attachmentSync,
    userSync,
    readStateSync,
    laterItemSync,
    inboxItemSync,
  ],
  topics: ({ userId }) => topicsOf(userId),
  statements: ({ userId, before, claims }) => ({
    threads: threadsStatement(userId, before, claims),
    messages: messagesStatement(userId, before, claims),
  }),
  serve: (_params, _query, request) => Effect.succeed({ claims: claimsFor(request) }),
});

export const managerChatPinsRead = bindLiveRead(MANAGER_CHAT_PINS_READ, {
  scope: { of: LIVE_SCOPE.MANAGER, id: "id" },
  reads: [
    inboxMessageSync,
    managerChatReactionSync,
    managerChatPinSync,
    slackAgentThreadSync,
    attachmentSync,
    userSync,
    readStateSync,
    laterItemSync,
    inboxItemSync,
  ],
  homeTopics: managerChatTopics,
  statements: ({ userId, id }) => ({
    threads: pinnedThreadsStatement(userId, id),
    messages: pinnedMessagesStatement(userId, id),
  }),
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
        shownIds: shownIdsOf(shownTo(userId)),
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

function amongRoots(roots: readonly SQLWrapper[]): SQL {
  const union = sql.join(
    roots.map((each) => sql`(${each})`),
    sql` union `,
  );

  return sql`(${THREAD_ROOT.agentId}, ${THREAD_ROOT.id}) in (${union})`;
}

function repliedRootsOf(moved: SyncMoved) {
  const filed = queryBuilder
    .select({ id: attachment.inboxMessageId })
    .from(attachment)
    .where(liveKeysIn(attachment.id, moved.keys(attachmentSync, attachment.id)));

  const asked = queryBuilder
    .select({ agentId: inboxItem.agentId, key: inboxItem.key })
    .from(inboxItem)
    .where(liveKeysIn(inboxItem.id, moved.keys(inboxItemSync, inboxItem.id)));

  return [
    ...movedMessageWays(moved),
    inArray(inboxMessage.id, filed),
    sql`(${inboxMessage.agentId}, ${inboxMessage.chatId}) in (${asked})`,
  ].map(rootsOf);
}

function touchedRootsOf(moved: SyncMoved) {
  const marked = [
    liveKeysIn(inboxMessage.id, moved.keys(laterItemSync, laterItem.messageId)),
    sql`(${inboxMessage.threadRoot} is null and ${liveKeysIn(inboxMessage.chatId, markedThreadIds(moved))})`,
    sql`(${inboxMessage.threadRoot} is null and ${liveKeysIn(inboxMessage.agentId, moved.keys(agentSync, agentTable.id))})`,
  ];

  return [...repliedRootsOf(moved), ...marked.map(rootsOf)];
}

function shownIn(userId: string, threads: SQL): SQL {
  return and(inThreads(threads), shownTo(userId)) ?? sql`false`;
}

function threadRowsParts(userId: string, before: string, claims: string) {
  const claimed = claimedBeside(userId, before, claims);
  const shown = shownIn(userId, pageOf(userId, before, claims));

  return {
    threads: threadRowsStatement(
      userId,
      claimed ?? beforeOf(before),
      claimed === undefined ? MANAGER_THREADS_PAGE : undefined,
    ),
    messages: threadMessagesStatement(userId, shown),
    files: filesStatement(shown),
  };
}

function threadRowsDelta(userId: string, before: string, claims: string, moved: SyncMoved) {
  const replied = amongRoots(repliedRootsOf(moved));
  const touched = and(beforeOf(before), amongRoots(touchedRootsOf(moved)));

  const drawn =
    before === ""
      ? and(touched, or(replied, claimsReader(userId, claims)))
      : and(beforeOf(before), replied);

  const shown = shownIn(userId, sql`${memberThreadsOf(userId, drawn)}`);

  return {
    threads: threadRowsStatement(userId, touched, undefined),
    messages: threadMessagesStatement(userId, shown),
    files: filesStatement(shown),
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
      [TOPIC.ACCOUNT_THREAD_READ, userId],
      ...workspaceIds.flatMap((workspaceId): readonly SyncTopic[] => [
        [TOPIC.WORKSPACE, workspaceId],
        [TOPIC.WORKSPACE_PEOPLE, workspaceId],
      ]),
      ...managerIds.map((agentId): SyncTopic => [TOPIC.AGENT, agentId]),
    ],
  );
}

export const managerThreadRowsRead = bindLiveRead(MANAGER_THREAD_ROWS_READ, {
  scope: { of: LIVE_SCOPE.MANAGERS },
  reads: [
    inboxMessageSync,
    managerChatReactionSync,
    managerChatPinSync,
    slackAgentThreadSync,
    attachmentSync,
    userSync,
    readStateSync,
    laterItemSync,
    inboxItemSync,
  ],
  topics: ({ userId }) => threadRowsTopics(userId),
  statements: ({ userId, before, claims }) => threadRowsParts(userId, before, claims),
  delta: {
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
        shownIds: shownIdsOf(pinnedShown(agentId)),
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

function pinnedShownIn(agentId: string, threads: SQL): SQL {
  return (
    and(eq(chatColumns.agentId, agentId), inThreads(threads), pinnedShown(agentId)) ?? sql`false`
  );
}

function inPinnedPage(userId: string, agentId: string): SQL {
  return sql`(${THREAD_ROOT.agentId}, ${THREAD_ROOT.id}) in (${pinnedPageOf(userId, agentId)})`;
}

function pinRowsParts(userId: string, agentId: string) {
  const shown = pinnedShownIn(agentId, sql`${pinnedPageOf(userId, agentId)}`);

  return {
    threads: pinnedThreadRowsStatement(userId, agentId, undefined),
    messages: threadMessagesStatement(userId, shown),
    files: filesStatement(shown),
  };
}

function pinRowsDelta(userId: string, agentId: string, moved: SyncMoved) {
  const page = inPinnedPage(userId, agentId);
  const replied = and(page, amongRoots(repliedRootsOf(moved)));
  const touched = and(page, amongRoots(touchedRootsOf(moved)));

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
          pinnedShownIn(agentId, sql`${pinnedPageOf(userId, agentId)}`),
        );

  const shown = or(pinnedShownIn(agentId, sql`${repliedThreads}`), repinned) ?? sql`false`;

  return {
    threads: pinnedThreadRowsStatement(userId, agentId, touched),
    messages: threadMessagesStatement(userId, shown),
    files: filesStatement(shown),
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
        pinnedLeftOut(agentId),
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

export const managerChatPinRowsRead = bindLiveRead(MANAGER_CHAT_PIN_ROWS_READ, {
  scope: {
    of: LIVE_SCOPE.MANAGER,
    id: "id",
    alsoLost: ({ userId, id }, moved) =>
      or(lostReachWhere(userId, moved), unpinnedWhere(userId, id, moved)),
  },
  reads: [
    inboxMessageSync,
    managerChatReactionSync,
    managerChatPinSync,
    slackAgentThreadSync,
    attachmentSync,
    userSync,
    readStateSync,
    laterItemSync,
    inboxItemSync,
  ],
  homeTopics: managerChatTopics,
  statements: ({ userId, id }) => pinRowsParts(userId, id),
  delta: {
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
    statements: ({ userId, id }, moved) => pinRowsDelta(userId, id, moved),
  },
});
