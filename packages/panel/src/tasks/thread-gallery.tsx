import type { FileChip } from "@repo/features/attachment-model";
import type { RecordingComparisonWire } from "@repo/features/recording-wire";
import { PICTURE_STATE } from "@repo/ui/picture-read";
import { useQueries } from "@tanstack/react-query";
import { createContext, type ReactNode, useContext, useMemo, useState } from "react";
import { type PictureReader, pictureQuery } from "../picture-query.js";
import { recordingComparisonOf } from "../recording-comparison.js";
import { useSteadyDoor } from "../steady-door.js";
import { useAddToDescription } from "./add-to-description.js";
import { AttachmentViewer } from "./attachment-viewer.js";
import { QuoteHolder } from "./message-preview-read.js";

export interface ThreadMedia {
  readonly messageId: string;
  readonly id: string;
  readonly owner: string;
  readonly read: PictureReader | undefined;
  readonly file: FileChip;
  readonly comparison?: RecordingComparisonWire | undefined;
  readonly describes: boolean;
}

interface MediaPlace {
  readonly messageId: string | undefined;
  readonly id: string;
}

interface ViewedMedia extends MediaPlace {
  readonly withComments: boolean;
}

type OpenThreadMedia = (viewed: ViewedMedia) => boolean;

const ThreadGalleryContext = createContext<OpenThreadMedia | undefined>(undefined);

function mediaAt(media: readonly ThreadMedia[], { messageId, id }: MediaPlace): number {
  const exact = media.findIndex((each) => each.messageId === messageId && each.id === id);

  return exact >= 0 ? exact : media.findIndex((each) => each.id === id);
}

function readKey(owner: string, id: string): string {
  return `${owner}/${id}`;
}

function useReadUrls(
  media: readonly ThreadMedia[],
): (owner: string, id: string) => string | undefined {
  const wanted = new Map(
    media.flatMap(({ owner, id, read, file, comparison }) =>
      [
        ...(file.url === "" ? [id] : []),
        ...(comparison === undefined ? [] : [comparison.beforeId]),
      ].map((each) => [readKey(owner, each), pictureQuery(owner, each, read)] as const),
    ),
  );

  const reads = useQueries({
    queries: [...wanted.values()],
    combine: (results) => results.map((result) => result.data),
  });

  const urls = new Map(
    [...wanted.keys()].flatMap((key, index) => {
      const read = reads[index];

      return read?.kind === PICTURE_STATE.READY ? [[key, read.url] as const] : [];
    }),
  );

  return (owner, id) => urls.get(readKey(owner, id));
}

function ThreadViewer({
  media,
  viewed,
  onView,
  onClose,
}: {
  media: readonly ThreadMedia[];
  viewed: ViewedMedia;
  onView: (viewed: ViewedMedia) => void;
  onClose: () => void;
}): ReactNode {
  const addToDescription = useAddToDescription();

  const urlOf = useReadUrls(media);

  const held = media.flatMap((each) => {
    const url = each.file.url === "" ? urlOf(each.owner, each.id) : each.file.url;

    if (url === undefined) return [];

    const comparison = recordingComparisonOf(
      each.comparison,
      each.comparison === undefined ? undefined : urlOf(each.owner, each.comparison.beforeId),
    );

    return [
      {
        ...each,
        file: { ...each.file, url, ...(comparison === undefined ? undefined : { comparison }) },
      },
    ];
  });

  const at = mediaAt(held, viewed);

  if (at < 0) return null;

  return (
    <AttachmentViewer
      files={held.map((each) => each.file)}
      at={at}
      onAt={(next) => {
        const shown = held[next];

        if (shown !== undefined) onView({ ...viewed, messageId: shown.messageId, id: shown.id });
      }}
      onClose={onClose}
      action={held[at]?.describes === true ? addToDescription : undefined}
      withComments={viewed.withComments}
      reviews
    />
  );
}

export function ThreadGallery({
  media,
  children,
}: {
  media: () => readonly ThreadMedia[];
  children: ReactNode;
}): ReactNode {
  const [viewed, setViewed] = useState<ViewedMedia | undefined>(undefined);

  const open = useSteadyDoor((asked: ViewedMedia) => {
    const found = media();
    const shown = found[mediaAt(found, asked)];

    if (shown === undefined) return false;
    setViewed({ ...asked, messageId: shown.messageId });

    return true;
  });

  return (
    <ThreadGalleryContext value={open}>
      {children}
      {viewed === undefined ? null : (
        <ThreadViewer
          media={media()}
          viewed={viewed}
          onView={setViewed}
          onClose={() => setViewed(undefined)}
        />
      )}
    </ThreadGalleryContext>
  );
}

export function useOpenInThread(): (id: string | undefined, withComments: boolean) => boolean {
  const open = useContext(ThreadGalleryContext);
  const messageId = useContext(QuoteHolder)?.messageId;

  return useMemo(
    () => (id, withComments) =>
      id !== undefined && open?.({ messageId, id, withComments }) === true,
    [open, messageId],
  );
}
