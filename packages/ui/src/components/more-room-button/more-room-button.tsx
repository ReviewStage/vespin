import { ICON_SIZE } from "../../icons/icon-size.js";
import { CollapseIcon, ExpandIcon } from "../../icons/lucide-glyphs.js";
import { BUTTON_LIGHT, BUTTON_SIZE, IconButton } from "../button/button.js";
import { GLYPH_ARRIVAL, GLYPH_INK, GlyphSlot } from "../glyph-slot/glyph-slot.js";
import { Tooltip } from "../tooltip/hint.js";

export const MORE_ROOM_LABEL = {
  MORE: "More room",
  LESS: "Less room",
} as const;

export function MoreRoomButton({
  expanded,
  onExpandedChange,
  controls,
}: {
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  controls: string;
}): React.JSX.Element {
  const label = expanded ? MORE_ROOM_LABEL.LESS : MORE_ROOM_LABEL.MORE;

  return (
    <Tooltip label={label} fixedCopy>
      <IconButton
        icon={
          <GlyphSlot
            key={label}
            ink={GLYPH_INK.INHERIT}
            size={ICON_SIZE.MEDIUM}
            arrival={GLYPH_ARRIVAL.STEP}
          >
            {expanded ? <CollapseIcon /> : <ExpandIcon />}
          </GlyphSlot>
        }
        label={label}
        size={BUTTON_SIZE.COMPACT}
        lights={BUTTON_LIGHT.FILL}
        keepFocus
        onClick={() => onExpandedChange(!expanded)}
        aria-controls={controls}
      />
    </Tooltip>
  );
}
