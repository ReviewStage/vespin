import { SELECTION_WORDS } from "@repo/features/words";
import { ChevronDownIcon } from "../../icons/lucide-glyphs.js";
import { BUTTON_SIZE, IconButton } from "../button/button.js";
import { Checkbox } from "../checkbox/checkbox.js";
import { dropBelowStart, Menu, type MenuAction, useMenu } from "../menu/menu.js";
import { focusRovingStop } from "../roving-keys/roving-keys.js";
import { Tooltip } from "../tooltip/hint.js";
import { focusChoosable } from "./list-selection.js";

export interface SelectionPickerChoice {
  readonly label: string;
  readonly count: number;
  readonly onSelect: () => void;
}

export function SelectionPicker({
  count,
  total,
  onAll,
  onNone,
  by = [],
  controls,
}: {
  count: number;
  total: number;
  onAll: () => void;
  onNone: () => void;
  by?: readonly SelectionPickerChoice[] | undefined;
  controls: string;
}): React.JSX.Element {
  const drop = useMenu(true);
  const any = count > 0;

  const handingFocus = (choose: () => void) => () => {
    const list = document.getElementById(controls);

    if (list !== null && !focusRovingStop(list)) focusChoosable(list);
    choose();
  };

  const none = handingFocus(onNone);

  const ways: readonly MenuAction[] = by.map((choice) => ({
    label: choice.label,
    onSelect: choice.count === 0 ? handingFocus(choice.onSelect) : choice.onSelect,
  }));

  const groups: readonly (readonly MenuAction[])[] = [
    [
      { label: SELECTION_WORDS.ALL, onSelect: onAll },
      { label: SELECTION_WORDS.NONE, onSelect: none },
    ],
    ...(ways.length === 0 ? [] : [ways]),
  ];

  return (
    <span className="ui-selection-picker inline-flex flex-none items-center gap-tight-gap">
      <Checkbox
        label={any ? SELECTION_WORDS.SELECT_NONE : SELECTION_WORDS.SELECT_ALL}
        checked={any && count >= total}
        mixed={any && count < total}
        onChange={() => (any ? none() : onAll())}
      />
      <Tooltip label={SELECTION_WORDS.SELECT} fixedCopy>
        <IconButton
          size={BUTTON_SIZE.COMPACT}
          icon={<ChevronDownIcon />}
          label={SELECTION_WORDS.SELECT}
          {...drop.trigger(dropBelowStart)}
        />
      </Tooltip>
      {drop.drawn === undefined ? null : (
        <Menu
          label={SELECTION_WORDS.SELECT}
          menu={drop.drawn}
          groups={groups}
          onClose={drop.close}
          replayUnmasked
        />
      )}
    </span>
  );
}
