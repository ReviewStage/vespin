// message-files.ts -- an Inbox message's files as every surface drawing its thread draws them, its page and its feed card alike: each read as the thread reads it, the pictures its words name drawn there as their chips, and the rest over its words.

import type { ImageDimensions } from "@repo/features/image-signature";
import {
  INBOX_MEDIA,
  type InboxMessageMedia,
  type InboxThreadMessage,
} from "@repo/features/inbox-list-model";
import type { InboxOptionPage } from "@repo/features/inbox-wire";
import { LINK_DESTINATION, linkOf, linkWorkspaceStep } from "@repo/features/link-grammar";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import {
  type MarkdownWordPicture,
  THREAD_MEDIA,
  type ThreadMedia,
  type ThreadMessage,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Predicate } from "effect";
import { useCallback } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { openInSafari } from "../open-link.js";
import type { ThreadFiles } from "./use-inbox.js";

/** The size a file's row carries of its picture, in pixels, which it stands at before its bytes land; none where the row carries none. */
export function carriedSize(file: {
  readonly width?: number;
  readonly height?: number;
}): ImageDimensions | undefined {
  return file.width === undefined || file.height === undefined
    ? undefined
    : { width: file.width, height: file.height };
}

/** Every file the messages draw, which their thread reads (`useThreadMedia`): those over their words, those their words name by their markers, and those their words draw in place, whose bytes come the same way. */
export function messagesMedia(
  messages: readonly InboxThreadMessage[],
): readonly InboxMessageMedia[] {
  return messages.flatMap((message) => [
    ...message.media,
    ...message.named.values(),
    ...message.drawn.map(({ kind, attachmentId }) => ({
      kind,
      attachmentId,
      name: "",
      mediaType: "",
    })),
  ]);
}

/** One file over a message's words, as its kind draws it from its bytes as read: a video opening `openElsewhere` where the system's player cannot read it, a clip and a file by their address under the app's caches alone. */
function mediaOf(
  each: InboxMessageMedia,
  files: ThreadFiles,
  openElsewhere: () => void,
): ThreadMedia {
  const key = each.attachmentId;
  const source = files.sourceOf(key);
  const played = source == null || Predicate.isString(source) ? source : null;
  const onRetry = () => files.retry(key);

  if (each.kind === INBOX_MEDIA.VIDEO) {
    return {
      kind: THREAD_MEDIA.VIDEO,
      key,
      source,
      label: each.name,
      onOpenElsewhere: openElsewhere,
      onRetry,
    };
  }

  if (each.kind === INBOX_MEDIA.AUDIO) {
    return { kind: THREAD_MEDIA.AUDIO, key, source: played, label: each.name, onRetry };
  }

  if (each.kind === INBOX_MEDIA.FILE) {
    return {
      kind: THREAD_MEDIA.FILE,
      key,
      source: played,
      name: each.name,
      mediaType: each.mediaType,
      size: files.sizes.get(key),
      onRetry,
    };
  }

  return {
    kind: THREAD_MEDIA.PICTURE,
    key,
    source,
    alt: each.name,
    size: files.pictureSizes.get(key) ?? carriedSize(each),
    onRetry,
  };
}

/**
 * A message's files as it draws them, from the thread's files as read: the
 * pictures its words name by their markers as their chips where each
 * marker stands, as a transcript's sent line draws them, and the rest over
 * its words. Note that the names are the message's own, so its words are
 * read again only as the message changes.
 */
export function messageFiles(
  message: InboxThreadMessage,
  files: ThreadFiles,
  openElsewhere: () => void,
): Pick<ThreadMessage, "media" | "wordPictures" | "wordPicture"> {
  const wordPicture = (name: string): MarkdownWordPicture | undefined => {
    const named = message.named.get(name);

    if (named === undefined) return undefined;
    const key = named.attachmentId;

    return { source: files.sourceOf(key), onRetry: () => files.retry(key) };
  };

  return {
    media: message.media.map((each) => mediaOf(each, files, openElsewhere)),
    wordPictures: message.named.size === 0 ? undefined : message.named,
    wordPicture,
  };
}

/**
 * Opens an Inbox thread on vespin.dev in Safari, by its task and its id,
 * named through the workspace `workspaceId` it stands in: where a video
 * the system's player cannot read plays, wherever the thread's messages
 * stand. Note that it opens nothing while the workspace is not yet known,
 * as a Manager's before its row is read, since no link names the thread
 * without it.
 */
export function useOpenThreadOnWeb(
  workspaceId: string | undefined,
): (thread: { readonly taskId: string | undefined; readonly itemId: string }) => void {
  const workspaces = useQuery({ ...appStateQuery, select: selectWorkspaces }).data;

  return useCallback(
    ({ taskId, itemId }) => {
      if (workspaceId === undefined) return;

      openInSafari(
        linkOf(
          // Note that a thread on no task, a Manager's, names none, since a link reads its task by the key alone.
          taskId === undefined
            ? { kind: LINK_DESTINATION.INBOX_ITEM, itemId }
            : { kind: LINK_DESTINATION.INBOX_ITEM, taskId, itemId },
          linkWorkspaceStep(workspaceId, workspaces ?? []),
        ),
      );
    },
    [workspaceId, workspaces],
  );
}

/** Opens a page an ask's option names, by its task and its id, through the workspace `workspaceId` it stands in, where the app draws it or in Safari (`openLink`). */
export function useOpenOptionPage(
  workspaceId: string | undefined,
  openLink: (address: string) => void,
): (page: InboxOptionPage) => void {
  const workspaces = useQuery({ ...appStateQuery, select: selectWorkspaces }).data;

  return useCallback(
    (page: InboxOptionPage) => {
      if (workspaceId === undefined) return;

      openLink(
        linkOf(
          { kind: LINK_DESTINATION.PAGE, taskId: page.place.taskId, pageId: page.pageId },
          linkWorkspaceStep(workspaceId, workspaces ?? []),
        ),
      );
    },
    [workspaceId, workspaces, openLink],
  );
}
