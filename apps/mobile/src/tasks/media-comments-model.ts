import type { AgentAttachment } from "@repo/features/agent-wire";
import {
  DESCRIPTION_COMMENT_BOUNDS,
  DESCRIPTION_COMMENT_STATUS,
  type DescriptionCommentMediaStart,
  type DescriptionCommentThread,
} from "@repo/features/description-comment-wire";
import type { CommentedMedia } from "@repo/ui-native";

export type OpenCounts = Readonly<Record<string, number>>;

export function mediaCommentStart(
  { id, name }: CommentedMedia,
  key: string,
  words: string,
  attachments: readonly AgentAttachment[] | undefined,
): DescriptionCommentMediaStart {
  return {
    id: key,
    clientKey: key,
    media: { id },
    quote: name.slice(0, DESCRIPTION_COMMENT_BOUNDS.MAX_QUOTE_CHARS),
    words,
    ...(attachments === undefined ? undefined : { attachments }),
  };
}

export function openThreadCount(threads: readonly DescriptionCommentThread[]): number {
  return threads.filter(({ status }) => status === DESCRIPTION_COMMENT_STATUS.OPEN).length;
}

export function countBatches(ids: readonly string[]): readonly (readonly string[])[] {
  const named = [...new Set(ids)];
  const size = DESCRIPTION_COMMENT_BOUNDS.MAX_COUNTED_MEDIA;

  return Array.from({ length: Math.ceil(named.length / size) }, (_, at) =>
    named.slice(at * size, (at + 1) * size),
  );
}

export interface ListedThreads {
  readonly open: readonly DescriptionCommentThread[];
  readonly resolved: readonly DescriptionCommentThread[];
  readonly listed: readonly DescriptionCommentThread[];
  readonly showsResolved: boolean;
}

export function listedThreads(
  threads: readonly DescriptionCommentThread[],
  resolvedAsked: boolean,
): ListedThreads {
  const oldestFirst = threads.toSorted((a, b) => a.createdAt - b.createdAt);
  const open = oldestFirst.filter(({ status }) => status === DESCRIPTION_COMMENT_STATUS.OPEN);
  const resolved = oldestFirst.filter(({ status }) => status !== DESCRIPTION_COMMENT_STATUS.OPEN);
  const showsResolved = resolvedAsked && resolved.length > 0;

  return { open, resolved, listed: showsResolved ? resolved : open, showsResolved };
}
