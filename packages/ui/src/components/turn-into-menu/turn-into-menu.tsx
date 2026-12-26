import { type DrawnMenu, Menu } from "../menu/menu.js";
import { Shortcut } from "../shortcut/shortcut.js";
import {
  type WritingChoice,
  WritingGlyph,
  type WritingGlyphName,
} from "../writing-glyph/writing-glyph.js";

const TURN_INTO_LABEL = "Turn into";

export function TurnIntoMenu<Block extends WritingGlyphName>({
  menu,
  groups,
  current,
  onTurn,
  onClose,
}: {
  menu: DrawnMenu;
  groups: readonly (readonly WritingChoice<Block>[])[];
  current: Block | undefined;
  onTurn: (block: Block) => void;
  onClose: (returnFocus: boolean) => void;
}): React.JSX.Element {
  return (
    <Menu
      label={TURN_INTO_LABEL}
      menu={menu}
      openOnChecked
      groups={groups.map((group) =>
        group.map(({ action, label, keys }) => ({
          label,
          icon: <WritingGlyph action={action} />,
          hint: keys === undefined ? undefined : <Shortcut keys={keys} />,
          checked: action === current,
          onSelect: () => onTurn(action),
        })),
      )}
      onClose={onClose}
    />
  );
}
