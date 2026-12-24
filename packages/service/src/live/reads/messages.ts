import { liveKeysBound, liveKeysIn, liveStatementOf } from "@repo/database/core/live-statement";
import { type DatabaseServices, queryBuilder, type StoreFailure } from "@repo/database/core/query";
import { agentReachableBy, itemVisibleTo } from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { attachment } from "@repo/database/schemas/attachment";
import { user } from "@repo/database/schemas/auth";
import { inboxItem } from "@repo/database/schemas/inbox";
import {
  chatColumns,
  inboxMessage,
  SHOWN_AUTHOR_USER_ID,
  SLACK_AUTHOR_NAME,
} from "@repo/database/schemas/inbox-message";
import { managerChatPin } from "@repo/database/schemas/manager-chat-pin";
import { managerChatReaction } from "@repo/database/schemas/manager-chat-reaction";
import { slackAgentThread } from "@repo/database/schemas/slack-installation";
import { task } from "@repo/database/schemas/task";
import { type SyncTopic, TOPIC } from "@repo/database/sync/notification";
import {
  agentSync,
  attachmentSync,
  inboxItemSync,
  inboxMessageSync,
  managerChatPinSync,
  managerChatReactionSync,
  slackAgentThreadSync,
  taskSync,
  userSync,
} from "@repo/database/sync/tables";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { SCOPE_INBOX_PARTS } from "@repo/features/inbox-live";
import type { InboxItemHome } from "@repo/features/inbox-wire";
import { ORDER } from "@repo/features/live-read";
import {
  MANAGER_CHAT_AUTHOR,
  MANAGER_CHAT_THREAD_REPLIERS,
} from "@repo/features/manager-chat-live";
import {
  MESSAGES_PAGE,
  MESSAGES_PINNED,
  MESSAGES_READ,
  THREAD_KEY,
  type ThreadKeyKind,
} from "@repo/features/messages-live";
import { isUuid } from "@repo/wire";
import {
  and,
  desc,
  eq,
  exists,
  inArray,
  isNotNull,
  isNull,
  lt,
  not,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect, Option } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import {
  itemWindowMessages,
  NOT_A_PAIRED_BEFORE,
  readInboxItemHome,
  WAITS_ON,
  WAITS_ON_NAME,
} from "../../inbox/inbox-store.js";
import type { SyncMoved } from "../../sync/live-query.js";
import { answerSpanAnnotated } from "../answer-span.js";
import { bindLiveRead, columnAs, liveRowsStatement } from "../live-read-binding.js";
import {
  managerChatMessageColumns,
  replierNameOf,
  replierPictureOf,
  SLACK_THREAD_COLUMNS,
  settlesAsk,
} from "../manager-chat-rows.js";
import { PINNED, SHOWN_IN_THREAD } from "../thread-shown.js";
import { admitManagerTopics, managerChatTopics } from "./manager-chat.js";
import { ITEM_GATES } from "./scope-inbox.js";

const SEQ = /^\d{1,15}$/u;

interface ThreadKey {
  readonly userId: string;
  readonly kind: ThreadKeyKind;
  readonly id: string;
  readonly root: string;
  readonly before: string;
}

function keyOf(params: {
  readonly userId: string;
  readonly kind: string;
  readonly id: string;
  readonly root: string;
  readonly before: string;
}): ThreadKey {
  const kind = Object.values(THREAD_KEY).find((known) => known === params.kind);

  if (kind === undefined) throw new Error(`the messages read names no thread key ${params.kind}`);

  return { ...params, kind };
}

function managerReached(userId: string, agentId: string): SQL {
  return exists(
    queryBuilder
      .select({ one: agentTable.id })
      .from(agentTable)
      .where(
        and(
          eq(agentTable.id, agentId),
          eq(agentTable.kind, AGENT_KIND.MANAGER),
          agentReachableBy(userId),
        ),
      ),
  );
}

function itemReached(userId: string, itemId: string): SQL {
  return exists(
    queryBuilder
      .select({ one: inboxItem.id })
      .from(inboxItem)
      .where(and(eq(inboxItem.id, itemId), itemVisibleTo(userId))),
  );
}

function homeOf({ userId, kind, id }: ThreadKey): SQL {
  return kind === THREAD_KEY.ITEM
    ? sql`(${eq(inboxMessage.itemId, id)} and ${itemReached(userId, id)})`
    : sql`(${eq(inboxMessage.agentId, id)} and ${managerReached(userId, id)})`;
}

const PINNED_MESSAGE = alias(inboxMessage, "pinned_message");

const THREAD_OF_MESSAGE = sql`coalesce(${inboxMessage.threadRoot}, ${inboxMessage.chatId})`;

const THREAD_OF_PINNED = sql`coalesce(${PINNED_MESSAGE.threadRoot}, ${PINNED_MESSAGE.chatId})`;

function pinnedRootsOf(agentId: string, narrowed?: SQL) {
  return queryBuilder
    .select({ root: THREAD_OF_PINNED })
    .from(managerChatPin)
    .innerJoin(
      PINNED_MESSAGE,
      and(
        eq(PINNED_MESSAGE.agentId, managerChatPin.agentId),
        eq(PINNED_MESSAGE.chatId, managerChatPin.messageId),
      ),
    )
    .where(and(eq(managerChatPin.agentId, agentId), narrowed))
    .groupBy(THREAD_OF_PINNED)
    .orderBy(desc(sql`max(${managerChatPin.pinnedAt})`))
    .limit(MESSAGES_PINNED);
}

function shownPinned(agentId: string, narrowed?: SQL): SQL | undefined {
  return and(
    inArray(THREAD_OF_MESSAGE, pinnedRootsOf(agentId, narrowed)),
    or(PINNED, SHOWN_IN_THREAD),
  );
}

function chosenOf({ kind, id, root }: ThreadKey): SQL | undefined {
  switch (kind) {
    case THREAD_KEY.ITEM:
      return undefined;
    case THREAD_KEY.PINNED:
      return shownPinned(id);
    case THREAD_KEY.CHAT:
      return root === ""
        ? or(isNull(inboxMessage.threadRoot), eq(inboxMessage.broadcast, true))
        : or(eq(inboxMessage.chatId, root), eq(inboxMessage.threadRoot, root));
  }
}

function beforeOf({ before }: ThreadKey): SQL | undefined {
  return before === "" ? undefined : lt(inboxMessage.seq, Number(before));
}

function keyRows(key: ThreadKey): SQL {
  return and(homeOf(key), chosenOf(key), beforeOf(key)) ?? sql`true`;
}

function anchorsOf({ kind, id, root, before }: ThreadKey): SQL | undefined {
  if (before !== "") return undefined;

  if (kind === THREAD_KEY.CHAT) return root === "" ? undefined : eq(inboxMessage.chatId, root);

  if (kind === THREAD_KEY.PINNED) return undefined;

  const first = queryBuilder
    .select({ id: inboxMessage.id })
    .from(inboxMessage)
    .where(eq(inboxMessage.itemId, id))
    .orderBy(inboxMessage.seq)
    .limit(1);

  const openAsk = queryBuilder
    .select({ id: inboxItem.openAskMessageId })
    .from(inboxItem)
    .where(eq(inboxItem.id, id));

  return or(inArray(inboxMessage.id, first), inArray(inboxMessage.id, openAsk));
}

type MessageRowEncoded = (typeof MESSAGES_READ.parts.messages.row)["Encoded"];

type HeldThread = MessageRowEncoded["thread"];

type AskedItemEncoded = NonNullable<MessageRowEncoded["item"]>;

const HELD = sql.identifier("held");

const SUMMARY = sql.identifier("summary");

const THREAD = sql<HeldThread>`(
  select case when ${SUMMARY}.${HELD} is null then null else jsonb_build_object(
    'count', coalesce((${SUMMARY}.${HELD} ->> 'count')::int, 0),
    'lastAt', floor(extract(epoch from (((${SUMMARY}.${HELD} ->> 'lastAt')::timestamptz) at time zone 'UTC')) * 1000)::float8,
    'repliers', coalesce((
      select jsonb_agg(
        replier.value || jsonb_strip_nulls(jsonb_build_object('picture', ${replierPictureOf(sql`replier.value`)})) || jsonb_build_object('name', ${replierNameOf(sql`replier.value`)})
        order by replier.place
      )
      from jsonb_array_elements(${SUMMARY}.${HELD} -> 'repliers') with ordinality as replier(value, place)
      where replier.place <= ${sql.raw(String(MANAGER_CHAT_THREAD_REPLIERS))}
    ), '[]'::jsonb),
    'asked', coalesce(${SUMMARY}.${HELD} -> 'asked', '[]'::jsonb)
  ) end
  from (
    select case when ${inboxMessage.chatId} is not null and ${inboxMessage.threadRoot} is null
      then ${inboxMessage.threadSummary} end as ${HELD}
  ) as ${SUMMARY}
)`;

function nameOf(userId: SQL | typeof inboxMessage.userId): SQL<string | null> {
  return sql<string | null>`(select ${user.name} from ${user} where ${user.id} = ${userId})`;
}

const latestAsk = alias(inboxMessage, "latest_ask");

const LATEST_ASK = queryBuilder
  .select({ id: latestAsk.id })
  .from(latestAsk)
  .where(and(eq(latestAsk.itemId, inboxItem.id), isNotNull(latestAsk.ask)))
  .orderBy(desc(latestAsk.seq))
  .limit(1);

const LATEST_ASK_OF_ROW = queryBuilder
  .select({ id: latestAsk.id })
  .from(latestAsk)
  .where(and(eq(latestAsk.itemId, inboxMessage.itemId), isNotNull(latestAsk.ask)))
  .orderBy(desc(latestAsk.seq))
  .limit(1);

const ASKED_ITEM = sql<AskedItemEncoded | null>`(
  select jsonb_build_object(
    'id', ${inboxItem.id},
    'agentId', ${inboxItem.agentId},
    'key', ${inboxItem.key},
    'waitsOn', jsonb_build_object('userId', ${WAITS_ON}, 'name', coalesce(${WAITS_ON_NAME}, '')),
    'title', ${inboxItem.title},
    'revision', ${inboxItem.revision},
    'status', ${inboxItem.status},
    'closedReason', ${inboxItem.closedReason},
    'closedBy', case when ${inboxItem.closedBy} is null then null else jsonb_build_object(
      'userId', ${inboxItem.closedBy},
      'name', coalesce(${nameOf(sql`${inboxItem.closedBy}`)}, '')
    ) end,
    'settledAt', floor(extract(epoch from ${inboxItem.settledAt}) * 1000)::float8,
    'updatedAt', floor(extract(epoch from ${inboxItem.updatedAt}) * 1000)::float8
  )
  from ${inboxItem}
  where ${inboxItem.id} = ${inboxMessage.itemId} and ${inArray(inboxMessage.id, LATEST_ASK)}
)`;

const NO_ITEM = sql<AskedItemEncoded | null>`null`;

export function messagesStatement(userId: string, where: SQL, item = NO_ITEM) {
  const { columns, instants } = managerChatMessageColumns(userId);

  return liveRowsStatement(
    MESSAGES_READ.parts.messages,
    {
      ordered: false,
      columns: {
        id: inboxMessage.id,
        itemId: columnAs<string | null>(inboxMessage.itemId),
        agentId: columnAs<string | null>(inboxMessage.agentId),
        chatId: inboxMessage.chatId,
        seq: columns.seq,
        clientKey: sql<
          string | null
        >`case when ${inboxMessage.agentId} is not null or ${inboxMessage.userId} = ${userId} then ${inboxMessage.clientKey} end`,
        author: inboxMessage.author,
        userId: SHOWN_AUTHOR_USER_ID,
        name: sql<
          string | null
        >`coalesce(${SLACK_AUTHOR_NAME}, ${inboxMessage.authorName}, ${nameOf(inboxMessage.userId)})`,
        viaClientId: chatColumns.viaClientId,
        viaName: chatColumns.viaName,
        text: inboxMessage.text,
        itemText: inboxMessage.itemText,
        ask: inboxMessage.ask,
        answers: inboxMessage.answers,
        addresseeId: inboxMessage.addresseeId,
        addresseeName: nameOf(inboxMessage.addresseeId),
        attachments: inboxMessage.attachments,
        threadRoot: inboxMessage.threadRoot,
        broadcast: inboxMessage.broadcast,
        intent: chatColumns.intent,
        turnId: columnAs<string | null>(inboxMessage.turnId),
        lineId: columnAs<string | null>(inboxMessage.lineId),
        growing: inboxMessage.growing,
        reactionKinds: columns.reactionKinds,
        reactionCounts: columns.reactionCounts,
        reactionsReacted: columns.reactionsReacted,
        reactionEmoji: columns.reactionEmoji,
        reactorKinds: columns.reactorKinds,
        reactorNames: columns.reactorNames,
        reactorUserIds: columns.reactorUserIds,
        pinnedByName: columns.pinnedByName,
        pinnedById: columns.pinnedById,
        thread: THREAD,
        ...SLACK_THREAD_COLUMNS,
        item,
        settlesAsk: settlesAsk(inboxMessage),
      },
      instants: {
        createdAt: inboxMessage.createdAt,
        editedAt: inboxMessage.editedAt,
        pinnedAt: instants.pinnedAt,
      },
    },
    (selection) => queryBuilder.select(selection).from(inboxMessage).where(where),
  );
}

export function filesStatement(where: SQL, moved?: SQL) {
  return liveRowsStatement(
    SCOPE_INBOX_PARTS.files,
    {
      ordered: false,
      columns: {
        attachmentId: attachment.id,
        messageId: attachment.inboxMessageId,
        name: columnAs<string>(attachment.name),
        mediaType: attachment.contentType,
        width: attachment.width,
        height: attachment.height,
        marks: attachment.marks,
        comparison: attachment.comparison,
        position: attachment.position,
      },
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(attachment)
        .where(
          and(
            inArray(
              attachment.inboxMessageId,
              queryBuilder.select({ id: inboxMessage.id }).from(inboxMessage).where(where),
            ),
            NOT_A_PAIRED_BEFORE,
            moved,
          ),
        ),
  );
}

function askedOf(key: ThreadKey, chosen: SQL): SQL {
  if (key.kind !== THREAD_KEY.CHAT) return sql`false`;

  const raised = queryBuilder
    .select({ one: sql`1` })
    .from(inboxMessage)
    .where(and(chosen, sql`${inboxMessage.chatId} = ${inboxItem.key}`));

  const items = queryBuilder
    .select({ id: inboxItem.id })
    .from(inboxItem)
    .where(and(eq(inboxItem.agentId, key.id), itemVisibleTo(key.userId), exists(raised)));

  return (
    and(
      inArray(inboxMessage.itemId, items),
      or(itemWindowMessages(), inArray(inboxMessage.id, LATEST_ASK_OF_ROW)),
    ) ?? sql`false`
  );
}

function partsOf(key: ThreadKey, where: SQL) {
  const asked = askedOf(key, where);

  return {
    messages: messagesStatement(key.userId, where),
    asks: messagesStatement(key.userId, asked, ASKED_ITEM),
    files: filesStatement(or(where, asked) ?? where),
  };
}

function newestOf(key: ThreadKey): SQL {
  if (key.kind === THREAD_KEY.PINNED) return keyRows(key);

  const newest = queryBuilder
    .select({ id: inboxMessage.id })
    .from(inboxMessage)
    .where(keyRows(key))
    .orderBy(desc(inboxMessage.seq))
    .limit(MESSAGES_PAGE + 1);

  return sql`(${homeOf(key)} and ${or(inArray(inboxMessage.id, newest), anchorsOf(key))})`;
}

function pageOf(key: ThreadKey, seqs: readonly string[], first: boolean): SQL {
  const anchors = first ? anchorsOf(key) : undefined;

  return sql`(${homeOf(key)} and ${or(liveKeysBound(inboxMessage.seq, seqs), anchors)})`;
}

function renamedManagersOf(moved: SyncMoved): readonly string[] {
  return moved
    .named(agentSync, agentTable.id, TOPIC.WORKSPACE_MANAGER_CHATS)
    .flatMap(({ key, topics }) => (topics.length === 0 ? [] : [key]));
}

function markedByManagerOf(renamed: readonly string[]): SQL | undefined {
  if (renamed.length === 0) return undefined;

  const reacted = queryBuilder
    .select({ one: managerChatReaction.messageId })
    .from(managerChatReaction)
    .where(
      and(
        eq(managerChatReaction.agentId, inboxMessage.agentId),
        eq(managerChatReaction.messageId, inboxMessage.chatId),
        isNull(managerChatReaction.reactorUserId),
        liveKeysIn(managerChatReaction.agentId, renamed),
      ),
    );

  const pinned = queryBuilder
    .select({ one: managerChatPin.messageId })
    .from(managerChatPin)
    .where(
      and(
        eq(managerChatPin.agentId, inboxMessage.agentId),
        eq(managerChatPin.messageId, inboxMessage.chatId),
        isNull(managerChatPin.pinnedByUserId),
        eq(managerChatPin.pinnedByKind, MANAGER_CHAT_AUTHOR.AGENT),
        liveKeysIn(managerChatPin.agentId, renamed),
      ),
    );

  const replied = and(
    liveKeysIn(inboxMessage.agentId, renamed),
    sql`${inboxMessage.threadSummary} -> 'repliers' @> ${JSON.stringify([{ kind: MANAGER_CHAT_AUTHOR.AGENT }])}::jsonb`,
  );

  return or(exists(reacted), exists(pinned), replied);
}

function repliedByOf(renamed: readonly string[]): SQL {
  return sql`exists (
    select 1 from jsonb_array_elements(coalesce(${inboxMessage.threadSummary} -> 'repliers', '[]'::jsonb)) as named(value)
    where ${liveKeysIn(sql`named.value ->> 'userId'`, renamed)}
  )`;
}

const REACTION_ON_MESSAGE = sql`(${eq(managerChatReaction.inboxMessageId, inboxMessage.id)} or (${eq(managerChatReaction.agentId, inboxMessage.agentId)} and ${eq(managerChatReaction.messageId, inboxMessage.chatId)}))`;

const PIN_ON_MESSAGE = sql`(${eq(managerChatPin.inboxMessageId, inboxMessage.id)} or (${eq(managerChatPin.agentId, inboxMessage.agentId)} and ${eq(managerChatPin.messageId, inboxMessage.chatId)}))`;

function namedMemberOf(renamed: readonly string[]): SQL | undefined {
  if (renamed.length === 0) return undefined;

  const reacted = queryBuilder
    .select({ one: managerChatReaction.messageId })
    .from(managerChatReaction)
    .where(and(REACTION_ON_MESSAGE, liveKeysIn(managerChatReaction.reactorUserId, renamed)));

  const pinned = queryBuilder
    .select({ one: managerChatPin.messageId })
    .from(managerChatPin)
    .where(and(PIN_ON_MESSAGE, liveKeysIn(managerChatPin.pinnedByUserId, renamed)));

  return or(
    and(isNull(inboxMessage.authorName), liveKeysIn(inboxMessage.userId, renamed)),
    liveKeysIn(inboxMessage.addresseeId, renamed),
    exists(reacted),
    exists(pinned),
    repliedByOf(renamed),
  );
}

function markedByIdOf(moved: SyncMoved): SQL {
  return liveKeysIn(inboxMessage.id, [
    ...moved.keys(managerChatReactionSync, managerChatReaction.inboxMessageId),
    ...moved.keys(managerChatPinSync, managerChatPin.inboxMessageId),
  ]);
}

export function movedMessages(moved: SyncMoved): SQL {
  const messages = liveKeysIn(inboxMessage.id, moved.keys(inboxMessageSync, inboxMessage.id));

  const marked = [
    ...moved.keys(managerChatReactionSync, managerChatReaction.messageId),
    ...moved.keys(managerChatPinSync, managerChatPin.messageId),
    ...moved.keys(slackAgentThreadSync, slackAgentThread.chatRoot),
  ];

  return (
    or(
      messages,
      markedByIdOf(moved),
      liveKeysIn(inboxMessage.chatId, marked),
      markedByManagerOf(renamedManagersOf(moved)),
      namedMemberOf(moved.keys(userSync, user.id)),
    ) ?? sql`false`
  );
}

function movedIdsOf(where: SQL) {
  return queryBuilder.select({ id: inboxMessage.id }).from(inboxMessage).where(where);
}

function closedByRenamedOf(renamed: readonly string[]) {
  return queryBuilder
    .select({ id: inboxItem.id })
    .from(inboxItem)
    .where(liveKeysIn(inboxItem.closedBy, renamed));
}

function pinMovedOf({ kind, id }: ThreadKey, moved: SyncMoved): SQL | undefined {
  const pins = moved.keys(managerChatPinSync, managerChatPin.messageId);

  return kind === THREAD_KEY.PINNED && pins.length > 0
    ? shownPinned(id, liveKeysIn(managerChatPin.messageId, pins))
    : undefined;
}

function deltaOf(key: ThreadKey, moved: SyncMoved) {
  const home = homeOf(key);
  const messages = sql`(${home} and ${or(movedMessages(moved), pinMovedOf(key, moved))})`;
  const files = liveKeysIn(attachment.id, moved.keys(attachmentSync, attachment.id));

  const asked = askedOf(key, keyRows({ ...key, before: "" }));

  const askMoved = or(
    liveKeysIn(inboxMessage.id, moved.keys(inboxMessageSync, inboxMessage.id)),
    markedByIdOf(moved),
    and(
      or(
        liveKeysIn(inboxMessage.itemId, moved.keys(inboxItemSync, inboxItem.id)),
        inArray(inboxMessage.itemId, closedByRenamedOf(moved.keys(userSync, user.id))),
      ),
      sql`${inboxMessage.ask} is not null`,
    ),
  );

  const asks = sql`(${asked} and ${askMoved ?? sql`false`})`;

  return {
    messages: messagesStatement(key.userId, messages),
    asks: messagesStatement(key.userId, asks, ASKED_ITEM),
    files: filesStatement(
      or(home, asked) ?? home,
      or(files, inArray(attachment.inboxMessageId, movedIdsOf(or(messages, asks) ?? messages))),
    ),
  };
}

export function standing(table: typeof inboxMessage | typeof attachment, keys: readonly string[]) {
  return liveStatementOf(
    queryBuilder
      .select({ id: sql<string>`${table.id}::text`.as("id") })
      .from(table)
      .where(liveKeysIn(table.id, keys)),
  );
}

function lostOf(key: ThreadKey, moved: SyncMoved) {
  const homeMoved =
    key.kind === THREAD_KEY.ITEM
      ? moved.keys(inboxItemSync, inboxItem.id).includes(key.id) ||
        moved.keys(agentSync, agentTable.id).length > 0 ||
        moved.keys(taskSync, task.id).length > 0
      : moved.keys(agentSync, agentTable.id).includes(key.id);

  if (!homeMoved) return undefined;

  const reached =
    key.kind === THREAD_KEY.ITEM
      ? itemReached(key.userId, key.id)
      : managerReached(key.userId, key.id);

  return liveStatementOf(
    queryBuilder
      .select({ id: sql<string>`${key.id}::text`.as("id") })
      .from(sql`(select 1) as "one"`)
      .where(not(reached)),
  );
}

function itemTopicsIn(key: ThreadKey, home: Option.Option<InboxItemHome>) {
  const account: SyncTopic = [TOPIC.ACCOUNT, key.userId];

  return Option.match(home, {
    onNone: (): readonly SyncTopic[] => [account],
    onSome: (found): readonly SyncTopic[] => [
      [TOPIC.AGENT, found.agentId],
      ...(found.taskId === null ? [] : [[TOPIC.TASK, found.taskId] as const]),
      [TOPIC.WORKSPACE_PEOPLE, found.workspaceId],
      account,
    ],
  });
}

function topicsOf(
  key: ThreadKey,
): Effect.Effect<readonly SyncTopic[], StoreFailure, DatabaseServices> {
  if (key.kind !== THREAD_KEY.ITEM) return managerChatTopics(key);

  return Effect.map(readInboxItemHome(key.userId, key.id), (home) => itemTopicsIn(key, home));
}

function admitKey(key: ThreadKey) {
  const rooted = key.kind === THREAD_KEY.CHAT || key.root === "";
  const before = key.before === "" || SEQ.test(key.before);

  if (!rooted || !before) return Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

  return key.kind === THREAD_KEY.ITEM && !isUuid(key.id)
    ? Effect.fail(HOSTED_REFUSAL.NOT_FOUND)
    : Effect.void;
}

function admitHomeTopics(key: ThreadKey) {
  if (key.kind !== THREAD_KEY.ITEM) return admitManagerTopics(key);

  return Effect.flatMap(hostedStoreOrUnavailable(readInboxItemHome(key.userId, key.id)), (home) =>
    Option.isNone(home)
      ? Effect.fail(HOSTED_REFUSAL.NOT_FOUND)
      : Effect.succeed(itemTopicsIn(key, home)),
  );
}

export const messagesRead = bindLiveRead(MESSAGES_READ, {
  reads: [
    inboxMessageSync,
    managerChatReactionSync,
    managerChatPinSync,
    slackAgentThreadSync,
    attachmentSync,
    inboxItemSync,
    agentSync,
    taskSync,
    userSync,
    ...ITEM_GATES,
  ],
  topics: (params) => topicsOf(keyOf(params)),
  statements: (params) => {
    const key = keyOf(params);

    return partsOf(key, newestOf(key));
  },
  admit: (params) => admitKey(keyOf(params)),
  admitTopics: (params) => admitHomeTopics(keyOf(params)),
  answered: answerSpanAnnotated,
  delta: {
    whole: ITEM_GATES,
    anyTopic: [],
    own: {
      messages: inboxMessageSync,
      asks: inboxMessageSync,
      files: { table: attachmentSync, column: attachment.id },
    },
    withheld: (_params, moved) => ({
      messages: standing(inboxMessage, moved.keys(inboxMessageSync, inboxMessage.id)),
      asks: standing(inboxMessage, moved.keys(inboxMessageSync, inboxMessage.id)),
      files: standing(attachment, moved.keys(attachmentSync, attachment.id)),
    }),
    lost: (params, moved) => lostOf(keyOf(params), moved),
    statements: (params, moved) => deltaOf(keyOf(params), moved),
    page: {
      size: MESSAGES_PAGE,
      order: [[inboxMessage.seq, ORDER.DESC]],
      parents: (params) => ({ table: inboxMessage, where: keyRows(keyOf(params)) }),
      statements: (params, { keys, first }) => {
        const key = keyOf(params);

        return partsOf(key, pageOf(key, keys, first));
      },
    },
  },
});
