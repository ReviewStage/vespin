import type { ReactNode } from "react";
import { ICON_SIZE } from "../../icons/icon-size.js";
import { GLYPH_INK, GlyphSlot } from "../glyph-slot/glyph-slot.js";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";

export const CAPTION_CHIPS_PLACE = {
  UNDER_MESSAGE: "underMessage",
  HEADS_THREAD: "headsThread",
} as const;

export type CaptionChipsPlace = (typeof CAPTION_CHIPS_PLACE)[keyof typeof CAPTION_CHIPS_PLACE];

const PLACE_CLASS = {
  [CAPTION_CHIPS_PLACE.UNDER_MESSAGE]: "",
  [CAPTION_CHIPS_PLACE.HEADS_THREAD]: "ps-channel-text py-ui-6",
} as const satisfies Record<CaptionChipsPlace, string>;

type DataMarks = { [mark: `data-${string}`]: string | undefined };

export function CaptionChips({
  place = CAPTION_CHIPS_PLACE.UNDER_MESSAGE,
  glyph,
  lead,
  children,
  ...marks
}: DataMarks & {
  place?: CaptionChipsPlace | undefined;
  glyph: ReactNode;
  lead: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div
      {...marks}
      className={`flex min-w-0 items-start gap-ui-4 text-caption ${PLACE_CLASS[place]}`}
    >
      <GlyphSlot ink={GLYPH_INK.MUTED} size={ICON_SIZE.SMALL} line>
        {glyph}
      </GlyphSlot>
      <div className="flex min-w-0 flex-wrap items-center gap-tight-gap *:my-0 *:h-caption-leading">
        <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          {lead}
        </Text>
        {children}
      </div>
    </div>
  );
}
