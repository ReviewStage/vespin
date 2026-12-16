import { literalsOrNullReadingUnknown, literalsReadingUnknown } from "@repo/wire";
import { Schema } from "effect";
import { LIVE_MODE, LIVE_PARAM, liveRead, liveRows, ORDER } from "./live-read.js";
import { LIVE_USER_QUERY } from "./live-wire.js";
import { MANAGER_CHAT_AUTHOR } from "./manager-chat-live.js";
import { HOSTED_SERVICE_PATH } from "./service-paths.js";
import { countedNumber } from "./service-wire.js";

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
} as const;

const markSchema = Schema.Tuple([countedNumber, countedNumber]);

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
});

export type MessageSearchHit = typeof messageSearchHitSchema.Type;

export const MESSAGE_SEARCH_READ = liveRead({
  name: "messageSearch",
  path: HOSTED_SERVICE_PATH.LIVE_MESSAGE_SEARCH,
  params: {
    [LIVE_USER_QUERY]: LIVE_PARAM.USER,
    query: LIVE_PARAM.TEXT,
    filters: LIVE_PARAM.OPTIONAL_TEXT,
    sort: LIVE_PARAM.OPTIONAL_TEXT,
    found: LIVE_PARAM.SERVED,
  },
  mode: LIVE_MODE.SNAPSHOT,
  parts: {
    hits: liveRows({ row: messageSearchHitSchema, key: "id", order: [["rank", ORDER.ASC]] }),
  },
});

export type MessageSearchAnswer = typeof MESSAGE_SEARCH_READ.answer.Type;
