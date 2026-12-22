import type { ReactNode } from "react";
import { ICON_SIZE } from "../../icons/icon-size.js";
import { GLYPH } from "../../icons/icons.js";
import { GLYPH_INK, GlyphSlot } from "../glyph-slot/glyph-slot.js";

export const CALL_MARK_END = {
  START: "start",
  END: "end",
} as const;

export type CallMarkEnd = (typeof CALL_MARK_END)[keyof typeof CALL_MARK_END];

const RULE = "ui-call-mark-rule h-px min-w-ui-24 flex-1 border-0 bg-border";

export function CallMark({
  end,
  children,
}: {
  end: CallMarkEnd;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div
      className="ui-call-mark flex w-full min-w-0 items-center gap-control-gap py-row-inset text-caption-inline text-muted-foreground"
      data-call-mark={end}
    >
      <hr aria-hidden className={RULE} />
      <span className="ui-call-mark-words flex min-w-0 flex-initial items-center gap-icon-gap-compact">
        <GlyphSlot size={ICON_SIZE.SMALL} ink={GLYPH_INK.MUTED}>
          {end === CALL_MARK_END.START ? <GLYPH.CALL /> : <GLYPH.END_CALL />}
        </GlyphSlot>
        <span className="flex min-w-0 flex-wrap items-center gap-x-ui-4">{children}</span>
      </span>
      <hr aria-hidden className={RULE} />
    </div>
  );
}
