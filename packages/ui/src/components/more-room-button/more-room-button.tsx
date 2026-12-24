import { CollapseIcon, ExpandIcon } from "../../icons/lucide-glyphs.js";
import { BUTTON_SIZE, IconButton } from "../button/button.js";
import { Tooltip } from "../tooltip/hint.js";

export const MORE_ROOM_LABEL = {
  MORE: "More room",
  LESS: "Less room",
} as const;

export function MoreRoomButton({
  expanded,
  onExpandedChange,
  controls,
  disabled,
}: {
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  controls: string;
  disabled?: boolean | undefined;
}): React.JSX.Element {
  const label = expanded ? MORE_ROOM_LABEL.LESS : MORE_ROOM_LABEL.MORE;

  return (
    <Tooltip label={label} fixedCopy>
      <IconButton
        icon={expanded ? <CollapseIcon /> : <ExpandIcon />}
        label={label}
        size={BUTTON_SIZE.COMPACT}
        disabled={disabled}
        keepFocus
        onClick={() => onExpandedChange(!expanded)}
        aria-controls={controls}
      />
    </Tooltip>
  );
}
