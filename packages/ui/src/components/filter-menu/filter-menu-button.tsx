import { useEffect, useRef } from "react";
import { isComposingKey } from "../../composing-key.js";
import { FilterIcon } from "../../icons/lucide-glyphs.js";
import {
  AnchoredPopover,
  POPOVER_ALIGN,
  POPOVER_SIDE,
  POPOVER_WIDTH,
} from "../anchored-popover/anchored-popover.js";
import { IconButton } from "../button/button.js";
import { CornerDot } from "../corner-count/corner-count.js";
import type { DrawnMenu, useMenu } from "../menu/menu.js";
import { inNarrowRoom, MenuSheetFrame } from "../menu/menu-sheet.js";
import { Tooltip } from "../tooltip/hint.js";
import { type FilterGroup, FilterMenu, type FilterValue } from "./filter-menu.js";

const LABEL = "Filter";
const TITLE = "Filters";

interface FilterMenuPicks {
  readonly groups: readonly FilterGroup[];
  readonly value: FilterValue;
  readonly onChange: (value: FilterValue) => void;
}

function FilterSheet({
  drawn,
  onClose,
  ...picks
}: FilterMenuPicks & { drawn: DrawnMenu; onClose: () => void }): React.JSX.Element {
  const first = useRef<HTMLButtonElement>(null);

  return (
    <MenuSheetFrame
      id={drawn.id}
      open={!drawn.leaving}
      opener={drawn.opener}
      initialFocus={first}
      hold={drawn.ref}
      name={TITLE}
      replayUnmasked
      onAway={onClose}
    >
      <FilterMenu {...picks} ref={first} title="" />
    </MenuSheetFrame>
  );
}

function FilterPopover({
  drawn,
  onClose,
  ...picks
}: FilterMenuPicks & {
  drawn: DrawnMenu;
  onClose: (returnFocus: boolean) => void;
}): React.JSX.Element {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!drawn.leaving) first.current?.focus({ preventScroll: true });
  }, [drawn.leaving]);

  return (
    <AnchoredPopover
      open={!drawn.leaving}
      align={POPOVER_ALIGN.END}
      side={POPOVER_SIDE.BELOW}
      width={POPOVER_WIDTH.WIDE}
      onPressAway={() => onClose(false)}
    >
      <div
        ref={drawn.ref}
        id={drawn.id}
        className="animate-menu-in data-[leaving=true]:pointer-events-none data-[leaving=true]:animate-menu-leave"
        role="dialog"
        aria-label={TITLE}
        data-leaving={drawn.leaving ? "true" : undefined}
        inert={drawn.leaving}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || isComposingKey(event)) return;
          event.stopPropagation();
          onClose(true);
        }}
        onBlur={({ currentTarget, relatedTarget }) => {
          if (!(relatedTarget instanceof Node) || currentTarget.contains(relatedTarget)) return;

          if (!drawn.opener.contains(relatedTarget)) onClose(false);
        }}
      >
        <FilterMenu {...picks} ref={first} />
      </div>
    </AnchoredPopover>
  );
}

export function FilterMenuButton({
  menu,
  trigger = true,
  groups,
  value,
  onChange,
}: Omit<FilterMenuPicks, "groups"> & {
  menu: ReturnType<typeof useMenu>;
  trigger?: boolean | undefined;
  groups: () => readonly FilterGroup[];
}): React.JSX.Element {
  const { drawn } = menu;
  const filtered = Object.values(value).some((picked) => picked.length > 0);

  const surface =
    drawn === undefined ? null : inNarrowRoom() ? (
      <FilterSheet
        drawn={drawn}
        groups={groups()}
        value={value}
        onChange={onChange}
        onClose={() => menu.close(true)}
      />
    ) : (
      <FilterPopover
        drawn={drawn}
        groups={groups()}
        value={value}
        onChange={onChange}
        onClose={menu.close}
      />
    );

  if (!trigger) return <>{surface}</>;

  return (
    <span className="relative inline-flex flex-none">
      <CornerDot shown={filtered}>
        <Tooltip label={LABEL} fixedCopy>
          <IconButton
            icon={<FilterIcon />}
            label={LABEL}
            aria-description={filtered ? "Filtered" : undefined}
            {...menu.trigger()}
            aria-haspopup="dialog"
          />
        </Tooltip>
      </CornerDot>
      {surface}
    </span>
  );
}
