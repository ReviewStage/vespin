import { itemKind, literalsReadingUnknown, optionalReadingUnknown } from "@repo/wire";
import { Schema as EffectSchema, Order } from "effect";
import { refuses } from "./contract/base.js";
import {
  DESCRIPTION_COMMENT_ACTOR,
  DESCRIPTION_COMMENT_ENTRY,
  DESCRIPTION_COMMENT_SCOPE,
  DESCRIPTION_COMMENT_STATUS,
  type DescriptionCommentAsked,
  type DescriptionCommentEntry,
  type DescriptionCommentFile,
  type DescriptionCommentThread,
  mediaRegionSchema,
  mediaTimestampMsSchema,
} from "./description-comment-wire.js";
import { groupedBy } from "./grouped-by.js";
import {
  LIVE_MODE,
  LIVE_PARAM,
  type LiveRowOf,
  liveRead,
  liveRows,
  ORDER,
  orderedLiveRows,
} from "./live-read.js";
import { LIVE_USER_QUERY } from "./live-wire.js";
import { pageVersionNumberSchema } from "./page-wire.js";
import { HOSTED_SERVICE_PATH } from "./service-paths.js";
import { countedNumber, HOSTED_API_ERROR } from "./service-wire.js";

const THREADS = liveRows({
  row: EffectSchema.Struct({
    id: EffectSchema.String,
    scope: literalsReadingUnknown(
      Object.values(DESCRIPTION_COMMENT_SCOPE),
      DESCRIPTION_COMMENT_SCOPE.BLOCK,
    ),
    quote: EffectSchema.String,
    anchorFrom: EffectSchema.NullOr(countedNumber),
    anchorTo: EffectSchema.NullOr(countedNumber),
    section: EffectSchema.String,
    pageId: EffectSchema.NullOr(EffectSchema.String),
    pageVersion: EffectSchema.NullOr(pageVersionNumberSchema),
    pageElement: EffectSchema.NullOr(EffectSchema.String),
    mediaId: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
    mediaRegion: EffectSchema.optionalKey(EffectSchema.NullOr(mediaRegionSchema)),
    mediaTimestampMs: EffectSchema.optionalKey(EffectSchema.NullOr(mediaTimestampMsSchema)),
    status: literalsReadingUnknown(
      Object.values(DESCRIPTION_COMMENT_STATUS),
      DESCRIPTION_COMMENT_STATUS.OPEN,
    ),
    revision: countedNumber,
    createdAt: countedNumber,
    updatedAt: countedNumber,
    readThrough: optionalReadingUnknown(countedNumber),
    markedUnread: optionalReadingUnknown(EffectSchema.Boolean),
  }),
  key: "id",
  order: [
    ["createdAt", ORDER.ASC],
    ["id", ORDER.ASC],
  ],
});

const ENTRIES = liveRows({
  row: EffectSchema.Struct({
    id: EffectSchema.String,
    threadId: EffectSchema.String,
    seq: countedNumber,
    kind: itemKind(EffectSchema.Literals(Object.values(DESCRIPTION_COMMENT_ENTRY))),
    actor: literalsReadingUnknown(
      Object.values(DESCRIPTION_COMMENT_ACTOR),
      DESCRIPTION_COMMENT_ACTOR.MEMBER,
    ),
    userId: EffectSchema.NullOr(EffectSchema.String),
    userName: EffectSchema.NullOr(EffectSchema.String),
    agentId: EffectSchema.NullOr(EffectSchema.String),
    words: EffectSchema.NullOr(EffectSchema.String),
    askedActor: EffectSchema.NullOr(
      literalsReadingUnknown(
        Object.values(DESCRIPTION_COMMENT_ACTOR),
        DESCRIPTION_COMMENT_ACTOR.MEMBER,
      ),
    ),
    askedAgentId: EffectSchema.NullOr(EffectSchema.String),
    createdAt: countedNumber,
    editedAt: EffectSchema.NullOr(countedNumber),
  }),
  key: "id",
  order: [
    ["threadId", ORDER.ASC],
    ["seq", ORDER.ASC],
  ],
});

const FILES = liveRows({
  row: EffectSchema.Struct({
    attachmentId: EffectSchema.String,
    entryId: EffectSchema.String,
    name: EffectSchema.String,
    mediaType: EffectSchema.String,
    position: EffectSchema.NullOr(countedNumber),
  }),
  key: "attachmentId",
  order: [
    ["entryId", ORDER.ASC],
    ["position", ORDER.ASC],
  ],
});

export const TASK_COMMENTS_READ = liveRead({
  name: "taskComments",
  path: HOSTED_SERVICE_PATH.LIVE_TASK_COMMENTS,
  params: {
    id: LIVE_PARAM.ID,
    page: LIVE_PARAM.OPTIONAL_ID,
    media: LIVE_PARAM.OPTIONAL_TEXT,
    [LIVE_USER_QUERY]: LIVE_PARAM.USER,
  },
  mode: LIVE_MODE.DELTA,
  parts: { threads: THREADS, entries: ENTRIES, files: FILES },
  refuses: refuses(HOSTED_API_ERROR.NOT_FOUND),
});

export const MEDIA_COMMENTS_READ = liveRead({
  name: "mediaComments",
  path: HOSTED_SERVICE_PATH.LIVE_MEDIA_COMMENTS,
  params: {
    id: LIVE_PARAM.ID,
    [LIVE_USER_QUERY]: LIVE_PARAM.USER,
  },
  mode: LIVE_MODE.DELTA,
  parts: { threads: THREADS, entries: ENTRIES, files: FILES },
  refuses: refuses(HOSTED_API_ERROR.NOT_FOUND),
});

export const PAGE_COMMENTS_READ = liveRead({
  name: "pageComments",
  path: HOSTED_SERVICE_PATH.LIVE_PAGE_COMMENTS,
  params: {
    id: LIVE_PARAM.ID,
    [LIVE_USER_QUERY]: LIVE_PARAM.USER,
  },
  mode: LIVE_MODE.DELTA,
  parts: { threads: THREADS, entries: ENTRIES, files: FILES },
  refuses: refuses(HOSTED_API_ERROR.NOT_FOUND),
});

type TaskCommentsLiveRows = typeof TASK_COMMENTS_READ.rows.Type;

type ThreadLiveRow = LiveRowOf<typeof THREADS>;

type EntryLiveRow = LiveRowOf<typeof ENTRIES>;

type FileLiveRow = LiveRowOf<typeof FILES>;

function askedOf(row: EntryLiveRow): DescriptionCommentAsked | undefined {
  return row.askedActor === DESCRIPTION_COMMENT_ACTOR.AGENT && row.askedAgentId !== null
    ? { actor: DESCRIPTION_COMMENT_ACTOR.AGENT, agentId: row.askedAgentId }
    : undefined;
}

function entryOf(row: EntryLiveRow, files: readonly FileLiveRow[]): DescriptionCommentEntry {
  const by =
    row.actor === DESCRIPTION_COMMENT_ACTOR.MEMBER && row.userId !== null && row.userName !== null
      ? { by: { userId: row.userId, name: row.userName } }
      : undefined;

  const carried = files.map(
    (file): DescriptionCommentFile => ({
      attachmentId: file.attachmentId,
      name: file.name,
      mediaType: file.mediaType,
    }),
  );

  const asked = askedOf(row);

  return {
    id: row.id,
    kind: row.kind,
    writer: {
      actor: row.actor,
      ...by,
      ...(row.agentId === null ? undefined : { agentId: row.agentId }),
    },
    ...(row.words === null ? undefined : { words: row.words }),
    ...(carried.length === 0 ? undefined : { files: carried }),
    ...(asked === undefined ? undefined : { asked }),
    at: row.createdAt,
    ...(row.editedAt === null ? undefined : { editedAt: row.editedAt }),
  };
}

function threadOf(
  row: ThreadLiveRow,
  entries: readonly EntryLiveRow[],
  filesOf: ReadonlyMap<string, readonly FileLiveRow[]>,
): DescriptionCommentThread {
  const anchor =
    row.anchorFrom === null || row.anchorTo === null
      ? undefined
      : { anchor: { from: row.anchorFrom, to: row.anchorTo } };

  const element = row.pageElement === null ? undefined : { element: row.pageElement };

  const page =
    row.pageId === null || row.pageVersion === null
      ? undefined
      : { page: { id: row.pageId, version: row.pageVersion, ...element } };

  const media =
    row.mediaId === null || row.mediaId === undefined
      ? undefined
      : {
          media: {
            id: row.mediaId,
            ...(row.mediaRegion === null || row.mediaRegion === undefined
              ? undefined
              : { region: row.mediaRegion }),
            ...(row.mediaTimestampMs === null || row.mediaTimestampMs === undefined
              ? undefined
              : { timestampMs: row.mediaTimestampMs }),
          },
        };

  return {
    id: row.id,
    scope: row.scope,
    quote: row.quote,
    ...anchor,
    ...page,
    ...media,
    section: row.section,
    status: row.status,
    entries: entries.map((entry) => entryOf(entry, filesOf.get(entry.id) ?? [])),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    revision: row.revision,
    ...(row.readThrough === undefined ? undefined : { readThrough: row.readThrough }),
    ...(row.markedUnread === undefined ? undefined : { markedUnread: row.markedUnread }),
  };
}

export function threadsOfLiveRows(rows: TaskCommentsLiveRows): readonly DescriptionCommentThread[] {
  const entriesOf = groupedBy(orderedLiveRows(ENTRIES, rows.entries), (entry) => entry.threadId);
  const filesOf = groupedBy(orderedLiveRows(FILES, rows.files), (file) => file.entryId);

  return orderedLiveRows(THREADS, rows.threads).map((row) =>
    threadOf(row, entriesOf.get(row.id) ?? [], filesOf),
  );
}

export type CommentThreadRow = DescriptionCommentThread & { readonly taskId?: string };

interface CommentThreadSubject {
  readonly taskId?: string | undefined;
  readonly pageId?: string | undefined;
  readonly mediaId?: string | undefined;
}

export const COMMENT_THREAD_ORDER: Order.Order<CommentThreadRow> = Order.combine(
  Order.mapInput(Order.Number, (row: CommentThreadRow) => row.createdAt),
  Order.mapInput(Order.String, (row: CommentThreadRow) => row.id),
);

export function ownsCommentThread(subject: CommentThreadSubject, row: CommentThreadRow): boolean {
  if (subject.pageId === undefined && subject.mediaId !== undefined) {
    return row.page === undefined && row.media?.id === subject.mediaId;
  }

  return (
    row.taskId === subject.taskId &&
    row.page?.id === subject.pageId &&
    row.media?.id === subject.mediaId
  );
}

export function drawnCommentThread({
  taskId: _taskId,
  ...thread
}: CommentThreadRow): DescriptionCommentThread {
  return thread;
}

export function ownCommentThreads(
  rows: readonly CommentThreadRow[],
  subject: CommentThreadSubject,
): readonly DescriptionCommentThread[] {
  return rows
    .filter((row) => ownsCommentThread(subject, row))
    .sort(COMMENT_THREAD_ORDER)
    .map(drawnCommentThread);
}
