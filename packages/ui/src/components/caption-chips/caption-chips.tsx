import type { ReactNode } from "react";
import { ICON_SIZE } from "../../icons/icon-size.js";
import { DisclosureChevron } from "../disclosure/disclosure.js";
import { GLYPH_INK, GlyphSlot } from "../glyph-slot/glyph-slot.js";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";
import { TextButton } from "../text-button/text-button.js";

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

const FOLLOWS_WORDS = "→";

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

export function CaptionChipsFold({
  glyph,
  lead,
  summary,
  open,
  onToggle,
  children,
  ...marks
}: DataMarks & {
  glyph: ReactNode;
  lead: ReactNode;
  summary: ReactNode;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div {...marks} className="flex min-w-0 items-start gap-ui-4 text-caption">
      <GlyphSlot ink={GLYPH_INK.MUTED} size={ICON_SIZE.SMALL} line>
        {glyph}
      </GlyphSlot>
      <div className="flex min-w-0 flex-1 flex-col gap-ui-4">
        <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          {lead}{" "}
          <TextButton aria-expanded={open} onClick={onToggle}>
            <span className="inline-flex items-center gap-icon-gap-compact">
              {summary}
              <DisclosureChevron open={open} />
            </span>
          </TextButton>
        </Text>
        {open ? children : null}
      </div>
    </div>
  );
}

export function CaptionChipsLine({
  glyph,
  subject,
  follows,
}: {
  glyph: ReactNode;
  subject: ReactNode;
  follows?: ReactNode;
}): React.JSX.Element {
  return (
    <div className="flex min-w-0 items-start gap-ui-4">
      <GlyphSlot ink={GLYPH_INK.MUTED} size={ICON_SIZE.SMALL} line>
        {glyph}
      </GlyphSlot>
      <div className="flex min-w-0 flex-wrap items-center gap-tight-gap">
        {subject}
        {follows === undefined ? null : (
          <>
            <Text
              as={TEXT_ELEMENT.SPAN}
              variant={TEXT_VARIANT.CAPTION}
              tone={TEXT_TONE.MUTED}
              aria-hidden
            >
              {FOLLOWS_WORDS}
            </Text>
            {follows}
          </>
        )}
      </div>
    </div>
  );
}
