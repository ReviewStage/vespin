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

export function carriedSize(file: {
  readonly width?: number;
  readonly height?: number;
}): ImageDimensions | undefined {
  return file.width === undefined || file.height === undefined
    ? undefined
    : { width: file.width, height: file.height };
}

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
      ...(each.marks === undefined ? undefined : { marks: each.marks }),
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

export function useOpenThreadOnWeb(
  workspaceId: string | undefined,
): (thread: { readonly taskId: string | undefined; readonly itemId: string }) => void {
  const workspaces = useQuery({ ...appStateQuery, select: selectWorkspaces }).data;

  return useCallback(
    ({ taskId, itemId }) => {
      if (workspaceId === undefined) return;

      openInSafari(
        linkOf(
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
