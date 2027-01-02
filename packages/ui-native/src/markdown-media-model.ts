import {
  keptMarkdownBlocks,
  MARKDOWN_BLOCK,
  MARKDOWN_RUN,
  type MarkdownBlock,
  type MarkdownReading,
  type MarkdownRun,
} from "./markdown-model.js";
import type { PictureRef } from "./picture-ref-model.js";
import { type RowMedia, VIEWED_KIND } from "./thread-media-model.js";

type NamedPicture = { readonly source: PictureRef | null | undefined };

export interface MarkdownMediaDoors {
  readonly pictureSource?: ((written: string) => PictureRef | null | undefined) | undefined;
  readonly videoAt?:
    | ((
        written: string,
      ) =>
        | (NamedPicture & { readonly label: string; readonly audio?: boolean | undefined })
        | undefined)
    | undefined;
  readonly wordPicture?:
    | ((name: string) => (NamedPicture & { readonly video?: boolean | undefined }) | undefined)
    | undefined;
}

const PICTURE_WRITTEN = /!\[|<img/iu;

function runMedia(runs: readonly MarkdownRun[], doors: MarkdownMediaDoors): readonly RowMedia[] {
  return runs.flatMap((run) => {
    if (run.kind === MARKDOWN_RUN.LINK) return runMedia(run.runs, doors);

    if (run.kind !== MARKDOWN_RUN.PICTURE) return [];

    const named = doors.wordPicture?.(run.name);

    return [
      {
        kind: named?.video === true ? VIEWED_KIND.VIDEO : VIEWED_KIND.PICTURE,
        source: named?.source,
        name: run.name,
      },
    ];
  });
}

function blockMedia(
  blocks: readonly MarkdownBlock[],
  doors: MarkdownMediaDoors,
): readonly RowMedia[] {
  return blocks.flatMap((block): readonly RowMedia[] => {
    switch (block.kind) {
      case MARKDOWN_BLOCK.HEADING:
      case MARKDOWN_BLOCK.PARAGRAPH:
        return runMedia(block.runs, doors);
      case MARKDOWN_BLOCK.LIST:
        return block.items.flatMap((item) => blockMedia(item.blocks, doors));
      case MARKDOWN_BLOCK.QUOTE:
      case MARKDOWN_BLOCK.ALERT:
        return blockMedia(block.blocks, doors);
      case MARKDOWN_BLOCK.TABLE:
        return block.rows.flat().flatMap((cell) => runMedia(cell, doors));
      case MARKDOWN_BLOCK.PICTURE: {
        const { source: written, alt, caption } = block;
        const video = doors.videoAt?.(written);

        if (video?.audio === true) return [];

        if (video !== undefined) {
          return [
            {
              kind: VIEWED_KIND.VIDEO,
              source: video.source,
              name: alt.trim() === "" ? video.label : alt,
              caption,
            },
          ];
        }

        return [
          {
            kind: VIEWED_KIND.PICTURE,
            source: doors.pictureSource === undefined ? written : doors.pictureSource(written),
            name: alt,
            caption,
          },
        ];
      }

      default:
        return [];
    }
  });
}

export function markdownMedia(
  words: string,
  reading: Omit<MarkdownReading, "now" | "zone">,
  doors: MarkdownMediaDoors,
): readonly RowMedia[] {
  if (reading.pictures === undefined && !PICTURE_WRITTEN.test(words)) return [];

  return blockMedia(keptMarkdownBlocks(words, reading), doors);
}
