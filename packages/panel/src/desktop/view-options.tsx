import { TASKS_VIEW_WORDS } from "@repo/features/tasks-page-model";
import { IconButton, Tooltip, useMenu } from "@repo/ui";
import { RotateCcwIcon, SlidersHorizontalIcon } from "@repo/ui/icons";
import { ActionMenu, type MenuAction, type MenuEntry } from "./action-menu.js";
import { type MenuAsk, useAskedMenu } from "./phone-head.js";

export const VIEW_OPTIONS = "View options";

export function resetViewAction(initial: boolean, onReset: () => void): MenuAction {
  return {
    label: TASKS_VIEW_WORDS.RESET_VIEW,
    icon: <RotateCcwIcon />,
    disabled: initial,
    onSelect: onReset,
  };
}

export function ViewOptions({
  shown,
  groups,
  asked,
}: {
  shown: boolean;
  groups: () => MenuEntry[][];
  asked?: { readonly ask: MenuAsk | undefined } | undefined;
}): React.JSX.Element {
  const menu = useMenu(shown);
  useAskedMenu(menu.show, asked?.ask);

  return (
    <>
      {asked === undefined ? (
        <span className="view-options relative inline-flex">
          <Tooltip label={VIEW_OPTIONS} fixedCopy>
            <IconButton icon={<SlidersHorizontalIcon />} label={VIEW_OPTIONS} {...menu.trigger()} />
          </Tooltip>
        </span>
      ) : null}
      {menu.drawn === undefined ? null : (
        <ActionMenu
          label={VIEW_OPTIONS}
          menu={menu.drawn}
          replayUnmasked
          groups={groups()}
          onClose={menu.close}
        />
      )}
    </>
  );
}
