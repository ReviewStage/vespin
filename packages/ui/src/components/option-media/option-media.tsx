import { Button as ButtonPrimitive } from "@base-ui/react/button";
import {
  OPTION_MEDIA_KIND,
  OPTION_MEDIA_KIND_WORD,
  type OptionMediaKind,
  optionMediaCaption,
} from "@repo/features/inbox-option-media";
import type { ReactNode } from "react";
import { PlayIcon } from "../../icons/lucide-glyphs.js";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";
import { Tooltip } from "../tooltip/hint.js";

export { OPTION_MEDIA_KIND, type OptionMediaKind };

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

function OptionMediaTile({ piece }: { piece: OptionMediaPiece }): React.JSX.Element {
  const caption = optionMediaCaption(piece.kind, piece.caption);
  const mark = piece.mark ?? KIND_MARK[piece.kind];

  return (
    <li className="ui-option-media-tile min-w-0">
      <Tooltip label={caption}>
        <ButtonPrimitive
          type="button"
          className="group/option-media m-0 flex w-full min-w-0 flex-col gap-ui-4 rounded-control border-0 bg-transparent p-0 text-start text-inherit [font:inherit]"
          aria-label={`${OPTION_MEDIA_KIND_WORD[piece.kind]}: ${caption}`}
          onClick={() => piece.onOpen()}
        >
          <span className="relative block transition-opacity duration-(--ui-duration-hover) group-hover/option-media:opacity-90">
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
