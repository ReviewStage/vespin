import {
  DESCRIPTION_COMMENT_ACTOR,
  DESCRIPTION_COMMENT_ENTRY,
  DESCRIPTION_COMMENT_STATUS,
  type DescriptionCommentEntry,
  type DescriptionCommentReaction,
  type DescriptionCommentThread,
  type MediaRegion,
} from "./description-comment-wire.js";
import { markersAsNames } from "./file-marker.js";
import { groupedBy } from "./grouped-by.js";
import { MANAGER_CHAT_REACTION_NAMES, type ManagerChatReactionCount } from "./manager-chat-live.js";
import { askedInWords } from "./mention-link.js";
import { plainWords } from "./plain-words.js";
import { READ_MARK, type ReadMark } from "./read-mark.js";
import { IRREVERSIBLE_WORDS } from "./words.js";

export const COMMENT_ACT = {
  EDIT: "edit",
  DELETE: "delete",
  DELETE_THREAD: "delete-thread",
} as const;

export type CommentAct = (typeof COMMENT_ACT)[keyof typeof COMMENT_ACT];

export const COMMENT_ACT_WORDS = {
  [COMMENT_ACT.EDIT]: "Edit",
  [COMMENT_ACT.DELETE]: "Delete",
  [COMMENT_ACT.DELETE_THREAD]: "Delete thread",
} as const;

export const COMMENT_DELETE_QUESTION = {
  [COMMENT_ACT.DELETE]: {
    title: "Delete this comment?",
    message: `The comment is deleted for everyone. ${IRREVERSIBLE_WORDS}`,
    act: "Delete comment",
  },
  [COMMENT_ACT.DELETE_THREAD]: {
    title: "Delete this thread?",
    message: `Every comment in it is deleted with it. ${IRREVERSIBLE_WORDS}`,
    act: "Delete thread",
  },
} as const;

export interface CommentRowLines {
  readonly first: DescriptionCommentEntry | undefined;
  readonly preview: string;
  readonly replies: number;
}

export const COMMENT_EVENT_WORDS = {
  [DESCRIPTION_COMMENT_ENTRY.RESOLVED]: "resolved this",
  [DESCRIPTION_COMMENT_ENTRY.REOPENED]: "reopened this",
} as const;

export type CommentEvent = DescriptionCommentEntry & {
  readonly kind: keyof typeof COMMENT_EVENT_WORDS;
};

interface CommentWithEvents {
  readonly comment: DescriptionCommentEntry;
  readonly after: readonly CommentEvent[];
}

export interface CommentThreadLines {
  readonly opening: readonly CommentEvent[];
  readonly comments: readonly CommentWithEvents[];
}

function drawnEvent(entry: DescriptionCommentEntry): entry is CommentEvent {
  return entry.kind in COMMENT_EVENT_WORDS;
}

export function threadComments(
  thread: DescriptionCommentThread,
): readonly DescriptionCommentEntry[] {
  return thread.entries.filter((entry) => entry.kind === DESCRIPTION_COMMENT_ENTRY.COMMENT);
}

export function agentsInThread(
  thread: Pick<DescriptionCommentThread, "entries">,
): readonly string[] {
  const agentIds = thread.entries.flatMap((entry) => {
    const agentId =
      entry.kind === DESCRIPTION_COMMENT_ENTRY.ASKED
        ? entry.asked?.agentId
        : entry.kind === DESCRIPTION_COMMENT_ENTRY.COMMENT &&
            entry.writer.actor === DESCRIPTION_COMMENT_ACTOR.AGENT
          ? entry.writer.agentId
          : undefined;

    return agentId === undefined ? [] : [agentId];
  });

  return [...new Set(agentIds)];
}

export function agentsTold(
  thread: Pick<DescriptionCommentThread, "entries"> | undefined,
  to: string | undefined,
): readonly string[] {
  const joined = thread === undefined ? [] : agentsInThread(thread);

  if (joined.length > 0) return joined;

  return to === undefined ? [] : [to];
}

export interface AddressedComment {
  readonly thread?: Pick<DescriptionCommentThread, "entries"> | undefined;
  readonly words: string;
}

export interface CommentAddress {
  readonly to?: string | undefined;
  readonly shownBy?: string | undefined;
}

export function commentRecipients(
  { to, shownBy }: CommentAddress,
  comments: readonly AddressedComment[],
): readonly string[] {
  return [
    ...new Set([
      ...(to === undefined && shownBy !== undefined ? [shownBy] : []),
      ...comments.flatMap(({ thread }) => agentsTold(thread, to)),
      ...comments.flatMap(({ words }) => askedInWords(words)),
    ]),
  ];
}

function commentPreview(words: string): string {
  return plainWords(markersAsNames(words));
}

export function commentRowLines(thread: DescriptionCommentThread): CommentRowLines {
  const comments = threadComments(thread);
  const [first] = comments;
  const preview = commentPreview(first?.words ?? "");

  return {
    first,
    preview: preview === "" ? thread.quote.trim() : preview,
    replies: Math.max(comments.length - 1, 0),
  };
}

export function commentThreadLines(thread: DescriptionCommentThread): CommentThreadLines {
  const opening: CommentEvent[] = [];
  const comments: { comment: DescriptionCommentEntry; after: CommentEvent[] }[] = [];

  for (const entry of thread.entries) {
    if (entry.kind === DESCRIPTION_COMMENT_ENTRY.COMMENT) {
      comments.push({ comment: entry, after: [] });
      continue;
    }

    if (!drawnEvent(entry)) continue;
    (comments.at(-1)?.after ?? opening).push(entry);
  }

  return { opening, comments };
}

function writtenBy(entry: DescriptionCommentEntry, readerId: string): boolean {
  return (
    entry.writer.actor === DESCRIPTION_COMMENT_ACTOR.MEMBER && entry.writer.by?.userId === readerId
  );
}

export function commentActs(
  thread: DescriptionCommentThread,
  entry: DescriptionCommentEntry,
  readerId: string | undefined,
): readonly CommentAct[] {
  const mine = readerId !== undefined && writtenBy(entry, readerId);

  const first = threadComments(thread)[0]?.id === entry.id;
  const acts: CommentAct[] = mine ? [COMMENT_ACT.EDIT] : [];

  if (
    first &&
    (mine || (readerId !== undefined && entry.writer.actor !== DESCRIPTION_COMMENT_ACTOR.MEMBER))
  ) {
    acts.push(COMMENT_ACT.DELETE_THREAD);
  } else if (!first && mine) {
    acts.push(COMMENT_ACT.DELETE);
  }

  return acts;
}

function unreadFrom(
  entry: DescriptionCommentEntry,
  readerId: string,
  readThrough: number,
): boolean {
  return (
    entry.kind === DESCRIPTION_COMMENT_ENTRY.COMMENT &&
    entry.at > readThrough &&
    !writtenBy(entry, readerId)
  );
}

export function threadUnread(
  thread: DescriptionCommentThread,
  readerId: string,
): boolean | undefined {
  const { readThrough } = thread;

  if (readThrough === undefined) return undefined;

  if (thread.markedUnread === true) return true;

  return thread.entries.some((entry) => unreadFrom(entry, readerId, readThrough));
}

export function unreadOpenThreads(
  threads: readonly DescriptionCommentThread[],
  readerId: string,
): number | undefined {
  if (!threads.some((thread) => thread.readThrough !== undefined)) return undefined;

  return threads.filter(
    (thread) =>
      thread.status === DESCRIPTION_COMMENT_STATUS.OPEN && threadUnread(thread, readerId) === true,
  ).length;
}

export function threadLookSends(
  thread: DescriptionCommentThread,
  readerId: string,
  readMark: ReadMark,
): boolean {
  if (thread.readThrough === undefined) return false;
  const newest = threadComments(thread).at(-1);

  if (readMark === READ_MARK.SEEN && newest !== undefined && !writtenBy(newest, readerId)) {
    return true;
  }

  return threadUnread(thread, readerId) === true;
}

export interface CommentThreadPlaceColumns {
  readonly anchorFrom: number | null;
  readonly anchorTo: number | null;
  readonly pageId: string | null;
  readonly pageVersion: number | null;
  readonly pageElement: string | null;
  readonly mediaId?: string | null | undefined;
  readonly mediaRegion?: MediaRegion | null | undefined;
  readonly mediaTimestampMs?: number | null | undefined;
}

export function commentThreadPlace(
  row: CommentThreadPlaceColumns,
): Pick<DescriptionCommentThread, "anchor" | "page" | "media"> {
  const { anchorFrom, anchorTo, pageId, pageVersion, pageElement } = row;
  const { mediaId, mediaRegion, mediaTimestampMs } = row;

  return {
    ...(anchorFrom === null || anchorTo === null
      ? undefined
      : { anchor: { from: anchorFrom, to: anchorTo } }),
    ...(pageId === null || pageVersion === null
      ? undefined
      : {
          page: {
            id: pageId,
            version: pageVersion,
            ...(pageElement === null ? undefined : { element: pageElement }),
          },
        }),
    ...(mediaId === null || mediaId === undefined
      ? undefined
      : {
          media: {
            id: mediaId,
            ...(mediaRegion === null || mediaRegion === undefined
              ? undefined
              : { region: mediaRegion }),
            ...(mediaTimestampMs === null || mediaTimestampMs === undefined
              ? undefined
              : { timestampMs: mediaTimestampMs }),
          },
        }),
  };
}

export function commentReactionCounts(
  reactions: readonly DescriptionCommentReaction[],
  readerId: string | undefined,
): readonly ManagerChatReactionCount[] {
  return [...groupedBy(reactions, (reaction) => reaction.kind)].flatMap(([kind, given]) => {
    const [first] = given;

    if (first === undefined) return [];
    const others = given.filter(({ by }) => by.userId !== readerId);
    const named = others.slice(0, MANAGER_CHAT_REACTION_NAMES);

    return [
      {
        kind,
        count: given.length,
        reacted: others.length < given.length,
        emoji: first.emoji,
        by: named.map(({ by }) => by.name),
        byUserIds: named.map(({ by }) => by.userId),
      },
    ];
  });
}
