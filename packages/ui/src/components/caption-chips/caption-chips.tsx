import type { ReactNode } from "react";
import { ICON_SIZE } from "../../icons/icon-size.js";
import { GLYPH_INK, GlyphSlot } from "../glyph-slot/glyph-slot.js";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";

type DataMarks = { [mark: `data-${string}`]: string | undefined };

export function CaptionChips({
  glyph,
  lead,
  children,
  ...marks
}: DataMarks & {
  glyph: ReactNode;
  lead: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div {...marks} className="flex min-w-0 items-start gap-ui-4">
      <GlyphSlot ink={GLYPH_INK.MUTED} size={ICON_SIZE.SMALL} line>
        {glyph}
      </GlyphSlot>
      <div className="flex min-w-0 flex-wrap items-center gap-tight-gap">
        <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          {lead}
        </Text>
        {children}
      </div>
    </div>
  );
}
