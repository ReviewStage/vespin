import { Button as ButtonPrimitive } from "@base-ui/react/button";
import type { ReactNode } from "react";
import { PlayIcon } from "../../icons/lucide-glyphs.js";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";
import { Tooltip } from "../tooltip/hint.js";

export const OPTION_MEDIA_KIND = {
  PICTURE: "picture",
  RECORDING: "recording",
  PAGE: "page",
  LINK: "link",
} as const;

export type OptionMediaKind = (typeof OPTION_MEDIA_KIND)[keyof typeof OPTION_MEDIA_KIND];

const KIND_WORD: Record<OptionMediaKind, string> = {
  [OPTION_MEDIA_KIND.PICTURE]: "Picture",
  [OPTION_MEDIA_KIND.RECORDING]: "Recording",
  [OPTION_MEDIA_KIND.PAGE]: "Page",
  [OPTION_MEDIA_KIND.LINK]: "Link",
};

const KIND_MARK: Record<OptionMediaKind, ReactNode> = {
  [OPTION_MEDIA_KIND.PICTURE]: null,
  [OPTION_MEDIA_KIND.RECORDING]: <PlayIcon aria-hidden="true" />,
  [OPTION_MEDIA_KIND.PAGE]: null,
  [OPTION_MEDIA_KIND.LINK]: null,
};

export interface OptionMediaPiece {
  kind: OptionMediaKind;
  caption: string | undefined;
  thumb: ReactNode;
  mark?: ReactNode;
  onOpen: () => void;
}

function captionOf(piece: Pick<OptionMediaPiece, "kind" | "caption">): string {
  return piece.caption === undefined || piece.caption.trim() === ""
    ? KIND_WORD[piece.kind]
    : piece.caption;
}

function OptionMediaTile({ piece }: { piece: OptionMediaPiece }): React.JSX.Element {
  const caption = captionOf(piece);
  const mark = piece.mark ?? KIND_MARK[piece.kind];

  return (
    <li className="ui-option-media-tile min-w-0">
      <Tooltip label={caption}>
        <ButtonPrimitive
          type="button"
          className="group/option-media m-0 flex w-full min-w-0 flex-col gap-ui-4 rounded-control border-0 bg-transparent p-0 text-start text-inherit [font:inherit]"
          aria-label={`${KIND_WORD[piece.kind]}: ${caption}`}
          onClick={() => piece.onOpen()}
        >
          <span
            className="relative block rounded-control outline-offset-(--ui-focus-ring-outset) transition-opacity duration-(--ui-duration-hover) group-hover/option-media:opacity-90"
            data-focus-ring=""
          >
            {piece.thumb}
            {mark === null ? null : (
              <span className="ui-option-media-mark absolute right-ui-4 bottom-ui-4 inline-flex rounded-control bg-veil p-ui-4 text-on-veil [&_svg]:size-icon-16">
                {mark}
              </span>
            )}
          </span>
          <Text
            as={TEXT_ELEMENT.SPAN}
            variant={TEXT_VARIANT.CAPTION}
            tone={TEXT_TONE.MUTED}
            truncate
          >
            {caption}
          </Text>
        </ButtonPrimitive>
      </Tooltip>
    </li>
  );
}

export function OptionMedia({
  label,
  pieces,
}: {
  label: string;
  pieces: readonly OptionMediaPiece[];
}): React.JSX.Element | null {
  if (pieces.length === 0) return null;

  return (
    <ul
      className="ui-option-media m-0 grid list-none grid-cols-option-media gap-item-gap p-0"
      aria-label={`${label} media`}
    >
      {pieces.map((piece, index) => (
        <OptionMediaTile key={index} piece={piece} />
      ))}
    </ul>
  );
}
