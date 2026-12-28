import {
  literalsOrNullReadingUnknown,
  literalsReadingUnknown,
  optionalReadingUnknown,
} from "@repo/wire";
import { Schema } from "effect";
import { AGENT_CALL_FAILURE } from "./agent-view.js";
import { INBOX_LINE } from "./inbox-list-model.js";
import { LIVE_MODE, LIVE_PARAM, liveRead, liveRows, ORDER } from "./live-read.js";
import { LIVE_USER_QUERY, SEARCH_LIVE_READ } from "./live-wire.js";
import { MANAGER_CHAT_AUTHOR } from "./manager-chat-live.js";
import { managerFaceSchema } from "./manager-face.js";
import { MESSAGE_SEARCH_QUERY_BOUNDS, MESSAGE_SEARCH_SORT } from "./message-search-query.js";
import { HOSTED_SERVICE_PATH } from "./service-paths.js";
import { countedNumber } from "./service-wire.js";
import { TASK_STATUS } from "./task-wire.js";

export const MESSAGE_SEARCH_KIND = {
  MANAGER_CHAT: "managerChat",
  MANAGER_THREAD: "managerThread",
  INBOX_THREAD: "inboxThread",
  TASK: "task",
} as const;

export type MessageSearchKind = (typeof MESSAGE_SEARCH_KIND)[keyof typeof MESSAGE_SEARCH_KIND];

export const MESSAGE_SEARCH_FIELD = {
  MESSAGE: "message",
  TITLE: "title",
  DESCRIPTION: "description",
} as const;

export type MessageSearchField = (typeof MESSAGE_SEARCH_FIELD)[keyof typeof MESSAGE_SEARCH_FIELD];

export const MESSAGE_SEARCH_LIMITS = {
  HITS: 50,
  HITS_A_PLACE: 3,
  SOURCE_HITS: 100,
  SNIPPET_WORDS: 24,
  CONTEXT_CHARS: 160,
} as const;

const markSchema = Schema.Tuple([countedNumber, countedNumber]);

const messageSearchContextSchema = Schema.Struct({
  before: Schema.NullOr(Schema.String),
  after: Schema.NullOr(Schema.String),
});

export type MessageSearchContext = typeof messageSearchContextSchema.Type;

export const messageSearchHitSchema = Schema.Struct({
  rank: countedNumber,
  kind: literalsOrNullReadingUnknown(Object.values(MESSAGE_SEARCH_KIND)),
  field: literalsReadingUnknown(Object.values(MESSAGE_SEARCH_FIELD), MESSAGE_SEARCH_FIELD.MESSAGE),
  id: Schema.String,
  placeId: Schema.String,
  placeName: Schema.String,
  workspaceId: Schema.String,
  agentId: Schema.NullOr(Schema.String),
  chatId: Schema.NullOr(Schema.String),
  threadRoot: Schema.NullOr(Schema.String),
  itemId: Schema.NullOr(Schema.String),
  taskId: Schema.NullOr(Schema.String),
  taskNumber: Schema.NullOr(countedNumber),
  authorKind: literalsOrNullReadingUnknown(Object.values(MANAGER_CHAT_AUTHOR)),
  authorUserId: Schema.NullOr(Schema.String),
  authorName: Schema.NullOr(Schema.String),
  at: countedNumber,
  snippet: Schema.String,
  marks: Schema.Array(markSchema),
  context: Schema.optionalKey(Schema.NullOr(messageSearchContextSchema)),
  agentModel: Schema.optionalKey(Schema.NullOr(Schema.String)),
  agentFace: optionalReadingUnknown(Schema.NullOr(managerFaceSchema)),
  taskStatus: Schema.optionalKey(literalsOrNullReadingUnknown(Object.values(TASK_STATUS))),
  itemKind: Schema.optionalKey(literalsOrNullReadingUnknown(Object.values(INBOX_LINE))),
});

export type MessageSearchHit = typeof messageSearchHitSchema.Type;

export const MESSAGE_SEARCH_READ = liveRead({
  name: SEARCH_LIVE_READ.MESSAGE_SEARCH,
  path: HOSTED_SERVICE_PATH.LIVE_MESSAGE_SEARCH,
  params: {
    [LIVE_USER_QUERY]: LIVE_PARAM.USER,
    query: LIVE_PARAM.TEXT,
    filters: LIVE_PARAM.OPTIONAL_TEXT,
    sort: LIVE_PARAM.OPTIONAL_TEXT,
    workspaceId: LIVE_PARAM.OPTIONAL_TEXT,
    found: LIVE_PARAM.SERVED,
  },
  mode: LIVE_MODE.SNAPSHOT,
  parts: {
    hits: liveRows({ row: messageSearchHitSchema, key: "id", order: [["rank", ORDER.ASC]] }),
  },
  search: {
    query: "query",
    maxChars: MESSAGE_SEARCH_QUERY_BOUNDS.MAX_CHARS,
    hits: "hits",
    limit: MESSAGE_SEARCH_LIMITS.HITS,
  },
});

export const messageSearchParamsSchema = Schema.Struct({
  query: Schema.String.check(Schema.isMaxLength(MESSAGE_SEARCH_QUERY_BOUNDS.MAX_CHARS)),
  filters: Schema.optionalKey(Schema.String),
  sort: Schema.optionalKey(Schema.Literals(Object.values(MESSAGE_SEARCH_SORT))),
  workspaceId: Schema.optionalKey(Schema.String),
});

export const keptMessageHitsFollowSchema = Schema.Struct({
  workspaceId: Schema.String,
  query: messageSearchParamsSchema.fields.query,
});

export type KeptMessageHitsFollow = typeof keptMessageHitsFollowSchema.Type;

export type MessageSearchParams = typeof messageSearchParamsSchema.Type;

export const messageSearchActAnswerSchema = Schema.Union([
  Schema.Struct({ failure: Schema.Literal(AGENT_CALL_FAILURE.UNANSWERED) }),
  Schema.Struct({ replaced: Schema.Literal(true) }),
  Schema.Struct({ hits: Schema.Array(Schema.toType(messageSearchHitSchema)) }),
]);

export type MessageSearchActAnswer = typeof messageSearchActAnswerSchema.Type;
