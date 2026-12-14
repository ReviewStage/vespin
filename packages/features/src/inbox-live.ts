import { optionalReadingUnknown, readingUnknownAs } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import {
  ACCOUNT_INBOX_OUTSIDE,
  ACCOUNT_INBOX_REPOSITORYLESS,
  type AccountFailedRun,
  type AccountInboxAnswer,
  accountFailedRunSchema,
  accountInboxAgentSchema,
  accountInboxAutomationSchema,
  accountInboxEntrySchema,
  accountInboxTaskSchema,
  accountTasklessEntrySchema,
} from "./account-inbox-wire.js";
import { fromMessageSchema } from "./agent-wire.js";
import { refuses } from "./contract/base.js";
import {
  addressedToOf,
  INBOX_BOUNDS,
  INBOX_STATUS,
  type InboxAskStanding,
  type InboxItem,
  type InboxMessage,
  inboxAnswerFileSchema,
  inboxAnswersSchema,
  inboxFileOfRow,
  inboxItemSchema,
  inboxMessageSchema,
  inboxPictureSideSchema,
  inboxPrioritySchema,
  inboxReadAskSchema,
  inboxSlackAuthorSchema,
  inboxThreadOrder,
  standingAsk,
} from "./inbox-wire.js";
import {
  LIVE_MODE,
  LIVE_PARAM,
  type LiveReadAnswer,
  liveRead,
  liveRows,
  ORDER,
} from "./live-read.js";
import {
  ACCOUNT_INBOX_ITEMS,
  INBOX_RECENT,
  INBOX_THREADS,
  LIVE_READ,
  LIVE_USER_QUERY,
} from "./live-wire.js";
import { recordingMarksReadSchema } from "./recording-wire.js";
import { HOSTED_SERVICE_PATH } from "./service-paths.js";
import { countedNumber, HOSTED_API_ERROR } from "./service-wire.js";
import { TASK_LIST_READ } from "./task-list-live.js";

const tasklessLiveRowSchema = EffectSchema.Struct({
  ...accountTasklessEntrySchema.fields,
  workspaceId: EffectSchema.NullOr(EffectSchema.String),
});

const agentHoldingLiveRowSchema = EffectSchema.Struct({
  ...accountInboxAgentSchema.fields,
  workspaceId: EffectSchema.NullOr(EffectSchema.String),
});

function latestOrder<Key extends string>(key: Key) {
  return [
    ["updatedAt", ORDER.DESC],
    [key, ORDER.DESC],
  ] as const;
}

export const ACCOUNT_INBOX_HELD_ON = [
  "items",
  "taskless",
  "tasks",
  "automations",
  "agents",
  "failedRuns",
] as const;

export const ACCOUNT_INBOX_READ = liveRead({
  name: "inbox",
  path: HOSTED_SERVICE_PATH.LIVE_INBOX,
  params: {
    [LIVE_USER_QUERY]: LIVE_PARAM.USER,
    [ACCOUNT_INBOX_REPOSITORYLESS.QUERY]: LIVE_PARAM.OPTIONAL_TEXT,
    [ACCOUNT_INBOX_OUTSIDE.QUERY]: LIVE_PARAM.OPTIONAL_TEXT,
    liveSince: LIVE_PARAM.SERVED,
    outsideCarried: LIVE_PARAM.SERVED,
  },
  query: {
    [ACCOUNT_INBOX_REPOSITORYLESS.QUERY]: EffectSchema.optionalKey(
      EffectSchema.Literal(ACCOUNT_INBOX_REPOSITORYLESS.INCLUDE),
    ),
    [ACCOUNT_INBOX_OUTSIDE.QUERY]: EffectSchema.optionalKey(
      EffectSchema.Literal(ACCOUNT_INBOX_OUTSIDE.CARRY),
    ),
  },
  mode: LIVE_MODE.SNAPSHOT,
  parts: {
    items: liveRows({ row: accountInboxEntrySchema, key: "id", order: latestOrder("id") }),
    taskless: liveRows({ row: tasklessLiveRowSchema, key: "id", order: latestOrder("id") }),
    tasks: liveRows({ row: accountInboxTaskSchema, key: "taskId", order: latestOrder("taskId") }),
    automations: liveRows({
      row: accountInboxAutomationSchema,
      key: "automationId",
      order: latestOrder("automationId"),
    }),
    agents: liveRows({
      row: agentHoldingLiveRowSchema,
      key: "agentId",
      order: latestOrder("agentId"),
      optional: true,
    }),
    failedRuns: liveRows({
      row: accountFailedRunSchema,
      key: "id",
      order: [["failedAt", ORDER.DESC]],
    }),
    outsideTasks: liveRows({ ...TASK_LIST_READ.parts.tasks, optional: true }),
    outsideAgents: liveRows({ ...TASK_LIST_READ.parts.agents, optional: true }),
  },
  heldOn: ACCOUNT_INBOX_HELD_ON,
  olderParts: ["items", "taskless", "tasks", "automations", "failedRuns"],
});

export type AccountInboxLiveAnswer = LiveReadAnswer<typeof ACCOUNT_INBOX_READ>;

export type AccountInboxLiveRows = typeof ACCOUNT_INBOX_READ.rows.Type;

export const FAILED_RUN_WINDOW_MILLIS = 7 * 24 * 60 * 60 * 1000;

function latestFirst<Row extends { readonly updatedAt: number }>(
  key: (row: Row) => string,
): (a: Row, b: Row) => number {
  return (a, b) => {
    if (a.updatedAt !== b.updatedAt) return b.updatedAt - a.updatedAt;
    const [left, right] = [key(a), key(b)];

    return left < right ? 1 : left > right ? -1 : 0;
  };
}

function digest(text: string): string {
  let first = 0xdeadbeef;
  let second = 0x41c6ce57;

  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    first = Math.imul(first ^ code, 2654435761);
    second = Math.imul(second ^ code, 1597334677);
  }

  first =
    Math.imul(first ^ (first >>> 16), 2246822507) ^ Math.imul(second ^ (second >>> 13), 3266489909);
  second =
    Math.imul(second ^ (second >>> 16), 2246822507) ^ Math.imul(first ^ (first >>> 13), 3266489909);

  return (4294967296 * (2097151 & second) + (first >>> 0)).toString(16);
}

function liveCursorOf(answer: Omit<AccountInboxAnswer, "cursor" | "readAt">): string {
  const itemStamp = (item: {
    readonly id: string;
    readonly revision: number;
    readonly updatedAt: number;
    readonly unread?: boolean | undefined;
    readonly waitsOn?: string | undefined;
    readonly asking?: boolean | undefined;
    readonly remindAt?: number | null | undefined;
  }) => [
    item.id,
    item.revision,
    item.updatedAt,
    item.unread ?? null,
    item.waitsOn ?? null,
    item.asking ?? null,
    item.remindAt ?? null,
  ];

  return digest(
    JSON.stringify([
      answer.items.map(itemStamp),
      (answer.failedRuns ?? []).map((run) => [run.id, run.failedAt]),
    ]),
  );
}

export function accountInboxOfLiveRows(
  rows: AccountInboxLiveRows,
  now: number,
): AccountInboxAnswer {
  const answer = {
    items: rows.items.toSorted(latestFirst((item) => item.id)),
    tasks: rows.tasks.toSorted(latestFirst((plan) => plan.taskId)),
    taskless: rows.taskless
      .map(({ workspaceId, ...item }) => (workspaceId === null ? item : { ...item, workspaceId }))
      .toSorted(latestFirst((item) => item.id)),
    automations: rows.automations.toSorted(
      latestFirst((automation) => automation.automationId ?? ""),
    ),
    ...(rows.agents === undefined
      ? undefined
      : {
          agents: rows.agents
            .map(({ workspaceId, ...agent }) =>
              workspaceId === null ? agent : { ...agent, workspaceId },
            )
            .toSorted(latestFirst((agent) => agent.agentId)),
        }),
    failedRuns: rows.failedRuns
      .filter((run) => run.failedAt >= now - FAILED_RUN_WINDOW_MILLIS)
      .toSorted((a, b) => b.failedAt - a.failedAt),
  };

  return { ...answer, cursor: liveCursorOf(answer), readAt: now };
}

export function accountInboxAt(answer: AccountInboxAnswer, now: number): AccountInboxAnswer {
  const failedRuns = answer.failedRuns?.filter(
    (run) => run.failedAt >= now - FAILED_RUN_WINDOW_MILLIS,
  );

  if (failedRuns === undefined || failedRuns.length === answer.failedRuns?.length) return answer;
  const aged = { ...answer, failedRuns };

  return { ...aged, cursor: liveCursorOf(aged) };
}

export function nextFailedRunExpiry(
  failedRuns: readonly AccountFailedRun[],
  now: number,
): number | undefined {
  const expiries = failedRuns.flatMap((run) => {
    const expiry = run.failedAt + FAILED_RUN_WINDOW_MILLIS;

    return expiry > now ? [expiry] : [];
  });

  return expiries.length === 0 ? undefined : Math.min(...expiries);
}

const inboxLiveMessageSchema = EffectSchema.Struct({
  id: inboxMessageSchema.fields.id,
  itemId: EffectSchema.String,
  author: inboxMessageSchema.fields.author,
  userId: EffectSchema.NullOr(EffectSchema.String),
  name: EffectSchema.NullOr(EffectSchema.String),
  text: EffectSchema.String,
  ask: readingUnknownAs(EffectSchema.NullOr(inboxReadAskSchema), null),
  answers: EffectSchema.NullOr(inboxAnswersSchema),
  addresseeId: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  addresseeName: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  clientKey: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  slackAuthor: EffectSchema.optionalKey(EffectSchema.NullOr(inboxSlackAuthorSchema)),
  createdAt: countedNumber,
});

const { comparison: _comparison, ...liveFileFields } = inboxAnswerFileSchema.fields;

const inboxLiveFileSchema = EffectSchema.Struct({
  ...liveFileFields,
  width: EffectSchema.optionalKey(EffectSchema.NullOr(inboxPictureSideSchema)),
  height: EffectSchema.optionalKey(EffectSchema.NullOr(inboxPictureSideSchema)),
  marks: EffectSchema.optionalKey(EffectSchema.NullOr(recordingMarksReadSchema)),
  messageId: EffectSchema.NullOr(EffectSchema.String),
  position: EffectSchema.NullOr(countedNumber),
});

const {
  snoozedUntil: _beforeRemindAt,
  thread: _thread,
  fromMessage: _fromMessage,
  priority: _priority,
  ...liveItemFields
} = inboxItemSchema.fields;

const inboxLiveRowSchema = EffectSchema.Struct({
  ...liveItemFields,
  fromMessage: optionalReadingUnknown(EffectSchema.NullOr(fromMessageSchema)),
  startedBy: EffectSchema.String,
  startedByName: EffectSchema.NullOr(EffectSchema.String),
  waitsOn: EffectSchema.optionalKey(EffectSchema.String),
  waitsOnName: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  answeredBy: EffectSchema.NullOr(EffectSchema.String),
  answeredByName: EffectSchema.NullOr(EffectSchema.String),
  closedReason: EffectSchema.NullOr(EffectSchema.String),
  closedBy: EffectSchema.NullOr(EffectSchema.String),
  closedByName: EffectSchema.NullOr(EffectSchema.String),
  openAskMessageId: EffectSchema.NullOr(EffectSchema.String),
  settledAt: EffectSchema.NullOr(countedNumber),
  unread: EffectSchema.Boolean,
  readThrough: EffectSchema.optionalKey(EffectSchema.NullOr(countedNumber)),
  remindAt: EffectSchema.optionalKey(EffectSchema.NullOr(countedNumber)),
  remindMessageId: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  snoozedUntil: EffectSchema.optionalKey(EffectSchema.NullOr(countedNumber)),
});

const inboxRankedLiveRowSchema = EffectSchema.Struct({
  ...inboxLiveRowSchema.fields,
  priority: optionalReadingUnknown(EffectSchema.NullOr(inboxPrioritySchema)),
});

export const INBOX_PRIORITY_SERVED = { API_VERSION: 24, RANKED: "1" } as const;

export const SCOPE_INBOX_PARTS = {
  items: liveRows({ row: inboxLiveRowSchema, key: "id", order: latestOrder("id") }),
  messages: liveRows({
    row: inboxLiveMessageSchema,
    key: "id",
    order: [
      ["createdAt", ORDER.ASC],
      ["id", ORDER.ASC],
    ],
  }),
  files: liveRows({
    row: inboxLiveFileSchema,
    key: "attachmentId",
    order: [
      ["messageId", ORDER.ASC],
      ["position", ORDER.ASC],
    ],
  }),
} as const;

export const WORDLESS_NOTES = { API_VERSION: 17, SHOWN: "1" } as const;

export const TASK_INBOX_READ = liveRead({
  name: "taskInbox",
  path: HOSTED_SERVICE_PATH.LIVE_TASK_INBOX,
  params: { [LIVE_USER_QUERY]: LIVE_PARAM.USER, id: LIVE_PARAM.ID, wordless: LIVE_PARAM.SERVED },
  mode: LIVE_MODE.DELTA,
  parts: SCOPE_INBOX_PARTS,
  refuses: refuses(HOSTED_API_ERROR.NOT_FOUND),
});

export const AGENT_INBOX_READ = liveRead({
  name: "agentInbox",
  path: HOSTED_SERVICE_PATH.LIVE_AGENT_INBOX,
  params: { [LIVE_USER_QUERY]: LIVE_PARAM.USER, id: LIVE_PARAM.ID, wordless: LIVE_PARAM.SERVED },
  mode: LIVE_MODE.SNAPSHOT,
  parts: SCOPE_INBOX_PARTS,
  refuses: refuses(HOSTED_API_ERROR.NOT_FOUND),
});

export type ScopeInboxLiveAnswer = LiveReadAnswer<typeof TASK_INBOX_READ>;

export type ScopeInboxLiveRows = typeof TASK_INBOX_READ.rows.Type;

type InboxLiveRow = typeof inboxRankedLiveRowSchema.Type;

type InboxLiveMessage = typeof inboxLiveMessageSchema.Type;

type InboxLiveFile = typeof inboxLiveFileSchema.Type;

function groupedBy<Row>(
  rows: readonly Row[],
  keyOf: (row: Row) => string | null,
): ReadonlyMap<string, readonly Row[]> {
  const groups = new Map<string, Row[]>();

  for (const row of rows) {
    const key = keyOf(row);

    if (key === null) continue;
    const group = groups.get(key);

    if (group === undefined) groups.set(key, [row]);
    else group.push(row);
  }

  return groups;
}

function filesInOrder(files: readonly InboxLiveFile[] | undefined) {
  return (files ?? [])
    .toSorted((one, other) => (one.position ?? Infinity) - (other.position ?? Infinity))
    .map((file) => inboxFileOfRow(file));
}

function inboxMessageOfLiveRow(
  row: InboxLiveMessage,
  filesOf: ReadonlyMap<string, readonly InboxLiveFile[]>,
  item: InboxAskStanding,
): InboxMessage {
  const files = filesInOrder(filesOf.get(row.id));

  return {
    id: row.id,
    author: row.author,
    ...(row.userId === null || row.name === null
      ? undefined
      : { member: { userId: row.userId, name: row.name } }),
    ...(row.slackAuthor === undefined || row.slackAuthor === null
      ? undefined
      : { slackAuthor: row.slackAuthor }),
    text: row.text,
    ...(files.length === 0 ? undefined : { files }),
    ...(row.ask === null ? undefined : { ask: standingAsk(row.ask, row.id, item) }),
    ...(row.answers === null ? undefined : { answers: row.answers }),
    ...addressedToOf(row),
    ...(row.clientKey === undefined || row.clientKey === null
      ? undefined
      : { clientKey: row.clientKey }),
    createdAt: row.createdAt,
  };
}

function threadOf<Message extends { readonly id: string; readonly createdAt: number }>(
  messages: readonly Message[],
  openAskMessageId: string | null,
): readonly Message[] {
  const ordered = messages.toSorted(inboxThreadOrder);
  const latest = new Set(ordered.slice(-INBOX_BOUNDS.MAX_MESSAGES_READ).map((each) => each.id));
  const firstId = ordered[0]?.id;

  return ordered.filter(
    (each) => latest.has(each.id) || each.id === firstId || each.id === openAskMessageId,
  );
}

function inboxItemOfLiveRow(
  row: InboxLiveRow,
  threads: ReadonlyMap<string, readonly InboxLiveMessage[]>,
  messageFilesOf: ReadonlyMap<string, readonly InboxLiveFile[]>,
): InboxItem {
  const {
    startedBy,
    startedByName,
    waitsOn,
    waitsOnName,
    answeredBy,
    answeredByName,
    closedReason,
    closedBy,
    closedByName,
    openAskMessageId,
    settledAt,
    markedUnread,
    readThrough,
    remindAt,
    remindMessageId,
    setAside,
    snoozedUntil: _snoozedUntil,
    fromMessage,
    priority,
    ...item
  } = row;

  const thread = threadOf(threads.get(row.id) ?? [], openAskMessageId);

  const message = (each: InboxLiveMessage) =>
    inboxMessageOfLiveRow(each, messageFilesOf, {
      status: row.status,
      openAskMessageId,
      closedReason,
    });

  return {
    ...item,
    ...(startedByName === null
      ? undefined
      : { startedBy: { userId: startedBy, name: startedByName } }),
    ...(waitsOn === undefined || waitsOnName === undefined || waitsOnName === null
      ? undefined
      : { waitsOn: { userId: waitsOn, name: waitsOnName } }),
    ...(answeredBy === null || answeredByName === null
      ? undefined
      : { answeredBy: { userId: answeredBy, name: answeredByName } }),
    ...(closedReason === null ? undefined : { closedReason }),
    ...(closedBy === null || closedByName === null
      ? undefined
      : { closedBy: { userId: closedBy, name: closedByName } }),
    ...(fromMessage == null ? undefined : { fromMessage }),
    ...(thread.length === 0 ? undefined : { thread: thread.map(message) }),
    ...(settledAt === null ? undefined : { settledAt }),
    ...(markedUnread === true ? { markedUnread } : undefined),
    ...(readThrough === undefined || readThrough === null ? undefined : { readThrough }),
    ...(remindAt === undefined || remindAt === null ? undefined : { remindAt }),
    ...(remindMessageId === undefined || remindMessageId === null
      ? undefined
      : { remindMessageId }),
    ...(setAside === true ? { setAside } : undefined),
    ...(priority == null ? undefined : { priority }),
  };
}

export function inboxInOrder<Item extends Pick<InboxItem, "id" | "status" | "updatedAt">>(
  items: readonly Item[],
): readonly Item[] {
  const ordered = latestFirst((item: Item) => item.id);

  return [
    ...items.filter((item) => item.status === INBOX_STATUS.OPEN).toSorted(ordered),
    ...items.filter((item) => item.status !== INBOX_STATUS.OPEN).toSorted(ordered),
  ];
}

export function inboxOfLiveRows(rows: ScopeInboxLiveRows): readonly InboxItem[] {
  const threads = groupedBy(rows.messages, (message) => message.itemId);
  const messageFilesOf = groupedBy(rows.files, (file) => file.messageId);

  return inboxInOrder(rows.items.map((row) => inboxItemOfLiveRow(row, threads, messageFilesOf)));
}

export function inboxOfLiveRowsLaid(
  rows: ScopeInboxLiveRows,
  held: (itemId: string) => readonly InboxMessage[] | undefined,
): readonly InboxItem[] {
  const openAsks = new Map(rows.items.map((row) => [row.id, row.openAskMessageId]));

  return inboxOfLiveRows(rows).map((item) => {
    const before = held(item.id) ?? [];

    if (before.length === 0) return item;
    const carried = new Set((item.thread ?? []).map((message) => message.id));
    const kept = before.filter((message) => !carried.has(message.id));
    const thread = threadOf([...kept, ...(item.thread ?? [])], openAsks.get(item.id) ?? null);

    return thread.length === 0 ? item : { ...item, thread };
  });
}

export function inboxThreadShort(item: Pick<InboxItem, "thread">, messages: number): boolean {
  return (item.thread?.length ?? 0) < Math.min(messages, INBOX_BOUNDS.MAX_MESSAGES_READ + 1);
}

const inboxItemStampRowSchema = EffectSchema.Struct({
  id: EffectSchema.String,
  taskId: EffectSchema.NullOr(EffectSchema.String),
  agentId: EffectSchema.String,
  revision: countedNumber,
  version: countedNumber,
  status: inboxItemSchema.fields.status,
  updatedAt: countedNumber,
  touched: EffectSchema.optionalKey(countedNumber),
  unread: EffectSchema.Boolean,
  remindAt: EffectSchema.optionalKey(EffectSchema.NullOr(countedNumber)),
  remindMessageId: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  setAside: EffectSchema.optionalKey(EffectSchema.Boolean),
  waitsOn: EffectSchema.String,
  messages: countedNumber,
  channelId: EffectSchema.optionalKey(EffectSchema.String),
  snoozedUntil: EffectSchema.optionalKey(EffectSchema.NullOr(countedNumber)),
});

export const INBOX_ITEMS_READ = liveRead({
  name: LIVE_READ.INBOX_ITEMS,
  path: HOSTED_SERVICE_PATH.LIVE_INBOX_ITEMS,
  params: {
    [LIVE_USER_QUERY]: LIVE_PARAM.USER,
    [ACCOUNT_INBOX_ITEMS.SINCE]: LIVE_PARAM.OPTIONAL_TEXT,
    [INBOX_THREADS.QUERY]: LIVE_PARAM.OPTIONAL_TEXT,
    [INBOX_RECENT.SETTLED_FROM]: LIVE_PARAM.OPTIONAL_TEXT,
    settledSince: LIVE_PARAM.SERVED,
    recent: LIVE_PARAM.SERVED,
    threadsPaged: LIVE_PARAM.SERVED,
    wordless: LIVE_PARAM.SERVED,
    ranked: LIVE_PARAM.SERVED,
  },
  query: {
    [INBOX_THREADS.QUERY]: EffectSchema.optionalKey(EffectSchema.Literal(INBOX_THREADS.PAGED)),
  },
  mode: LIVE_MODE.DELTA,
  parts: {
    stamps: liveRows({ row: inboxItemStampRowSchema, key: "id", order: latestOrder("id") }),
    ...SCOPE_INBOX_PARTS,
    items: liveRows({ row: inboxRankedLiveRowSchema, key: "id", order: latestOrder("id") }),
  },
  beside: { settledSince: EffectSchema.optionalKey(countedNumber) },
  heldOn: ACCOUNT_INBOX_ITEMS.HELD_ON,
});

export type AccountInboxItemsLiveAnswer = LiveReadAnswer<typeof INBOX_ITEMS_READ>;

export const INBOX_OLDER_PAGE_SIZE = 50;

export const INBOX_OLDER_READ = liveRead({
  name: "inboxOlder",
  path: HOSTED_SERVICE_PATH.LIVE_INBOX_OLDER,
  params: {
    [LIVE_USER_QUERY]: LIVE_PARAM.USER,
    before: LIVE_PARAM.OPTIONAL_TEXT,
    [INBOX_RECENT.SETTLED_FROM]: LIVE_PARAM.OPTIONAL_TEXT,
    workspaceId: LIVE_PARAM.OPTIONAL_TEXT,
    settledSince: LIVE_PARAM.SERVED,
    recent: LIVE_PARAM.SERVED,
    pageKeys: LIVE_PARAM.SERVED,
    pageNext: LIVE_PARAM.SERVED,
    wordless: LIVE_PARAM.SERVED,
  },
  mode: LIVE_MODE.SNAPSHOT,
  parts: {
    stamps: INBOX_ITEMS_READ.parts.stamps,
    ...SCOPE_INBOX_PARTS,
    tasks: TASK_LIST_READ.parts.tasks,
    agents: TASK_LIST_READ.parts.agents,
  },
  beside: {
    next: EffectSchema.optionalKey(EffectSchema.String),
    settledSince: countedNumber,
  },
});

export type AccountInboxItemsLiveRows = typeof INBOX_ITEMS_READ.rows.Type;

export const INBOX_THREAD_READ = liveRead({
  name: LIVE_READ.INBOX_THREAD,
  path: HOSTED_SERVICE_PATH.LIVE_INBOX_THREAD,
  params: {
    [LIVE_USER_QUERY]: LIVE_PARAM.USER,
    id: LIVE_PARAM.ID,
    before: LIVE_PARAM.OPTIONAL_TEXT,
    pageKeys: LIVE_PARAM.SERVED,
    pageOlder: LIVE_PARAM.SERVED,
    wordless: LIVE_PARAM.SERVED,
  },
  mode: LIVE_MODE.SNAPSHOT,
  parts: SCOPE_INBOX_PARTS,
  beside: { older: EffectSchema.optionalKey(EffectSchema.Boolean) },
  refuses: refuses(HOSTED_API_ERROR.NOT_FOUND),
});

export type InboxThreadLiveAnswer = LiveReadAnswer<typeof INBOX_THREAD_READ>;

export const INBOX_SEARCH_LIMIT = 50;

export const INBOX_SEARCH_QUERY_MAX_CHARS = 200;

export const INBOX_SEARCH_READ = liveRead({
  name: "inboxSearch",
  path: HOSTED_SERVICE_PATH.LIVE_INBOX_SEARCH,
  params: {
    [LIVE_USER_QUERY]: LIVE_PARAM.USER,
    query: LIVE_PARAM.TEXT,
    found: LIVE_PARAM.SERVED,
    wordless: LIVE_PARAM.SERVED,
  },
  mode: LIVE_MODE.SNAPSHOT,
  parts: {
    ...INBOX_ITEMS_READ.parts,
    tasks: TASK_LIST_READ.parts.tasks,
    agents: TASK_LIST_READ.parts.agents,
  },
});
