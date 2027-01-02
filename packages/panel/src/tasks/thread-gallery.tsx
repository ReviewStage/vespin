import { dataUrlMediaType, type FileChip, pictureFileName } from "@repo/features/attachment-model";
import type { RecordingComparisonWire } from "@repo/features/recording-wire";
import { PICTURE_STATE } from "@repo/ui/picture-read";
import { useQueries } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { type PictureReader, pictureQuery } from "../picture-query.js";
import { recordingComparisonOf } from "../recording-comparison.js";
import { useSteadyDoor } from "../steady-door.js";
import { useAddToDescription } from "./add-to-description.js";
import { AttachmentViewer } from "./attachment-viewer.js";
import { mediaAt, ThreadGalleryContext, type ViewedMedia } from "./open-in-thread.js";

export interface ThreadMedia {
  readonly messageId: string;
  readonly id: string;
  readonly owner: string;
  readonly read: PictureReader | undefined;
  readonly file: Omit<FileChip, "mediaType"> & { readonly mediaType: string | undefined };
  readonly comparison?: RecordingComparisonWire | undefined;
  readonly describes: boolean;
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

function readFile({ mediaType, ...file }: ThreadMedia["file"], url: string): FileChip {
  if (mediaType !== undefined) return { ...file, mediaType, url };
  const read = dataUrlMediaType(url);

  return { ...file, name: pictureFileName(file.name, read), mediaType: read, url };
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
        file: {
          ...readFile(each.file, url),
          ...(comparison === undefined ? undefined : { comparison }),
        },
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
