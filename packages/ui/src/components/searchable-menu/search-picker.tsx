import { useId, useRef, useState } from "react";
import { useDisclosure } from "../../use-disclosure.js";
import {
  AnchoredPopover,
  POPOVER_ALIGN,
  POPOVER_SIDE,
  POPOVER_WIDTH,
} from "../anchored-popover/anchored-popover.js";
import { ComboboxList, comboboxOptionId } from "../combobox/combobox.js";
import { useComboboxField } from "../combobox/use-combobox-field.js";
import { MENU_SURFACE_INSET, MenuSurface } from "../menu/menu-surface.js";
import { SearchField } from "../search-field/search-field.js";
import { firstOpen, type MenuRow, matchingRows, menuOptionGroups } from "./searchable-menu.js";

const NO_MORE = { expanded: undefined, onPress: () => undefined };

export function SearchPicker({
  label,
  rows,
  noMatch,
  note,
  onOpen,
  onPick,
  replayUnmasked = false,
}: {
  label: string;
  rows: readonly MenuRow[];
  noMatch: string;
  note?: React.ReactNode;
  onOpen?: (() => void) | undefined;
  onPick: (id: string) => void;
  replayUnmasked?: boolean | undefined;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [moved, setMoved] = useState<number | undefined>(undefined);
  const drawn = useDisclosure(open);
  const holder = useRef<HTMLDivElement>(null);
  const listId = useId();
  const matches = matchingRows(rows, query);
  const at = moved === undefined ? firstOpen(matches) : Math.min(moved, matches.length - 1);

  const show = () => {
    if (open) return;
    onOpen?.();
    setOpen(true);
  };

  const close = () => {
    setOpen(false);
    setMoved(undefined);
  };

  const pick = (index: number) => {
    const row = matches[index];

    if (row === undefined || row.disabled !== undefined) return;
    setQuery("");
    close();
    onPick(row.id);
  };

  const keys = useComboboxField({
    open,
    active: at,
    count: matches.length,
    skipped: (index) => matches[index]?.disabled !== undefined,
    controls: listId,
    activeId: at < 0 ? undefined : comboboxOptionId(listId, at),
    onActiveChange: setMoved,
    onChoose: pick,
    onEnter: show,
    onEscape: close,
    onKey: (event) => {
      if (event.key === "ArrowDown") show();
    },
  });

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: focus and presses are the field's; the box only hears where they land.
    // biome-ignore lint/a11y/useKeyWithClickEvents: the field reads the keys.
    <div
      ref={holder}
      className="ui-search-picker relative min-w-0"
      onFocus={show}
      onClick={(event) => {
        if (event.target instanceof HTMLInputElement) show();
      }}
      onBlur={(event) => {
        const to = event.relatedTarget;

        if (!(to instanceof Node && holder.current?.contains(to))) close();
      }}
    >
      <SearchField
        label={label}
        placeholder={label}
        value={query}
        combobox={keys}
        onClear={() => {
          setQuery("");
          setMoved(undefined);
        }}
        onChange={(typed) => {
          setQuery(typed);
          setMoved(undefined);
          show();
        }}
      />
      {drawn.mounted ? (
        <AnchoredPopover
          open={!drawn.leaving}
          align={POPOVER_ALIGN.START}
          side={POPOVER_SIDE.BELOW}
          width={POPOVER_WIDTH.REGULAR}
          onPressAway={close}
        >
          <MenuSurface ref={drawn.ref} inset={MENU_SURFACE_INSET.NONE} leaving={drawn.leaving}>
            <ComboboxList
              id={listId}
              label={label}
              groups={menuOptionGroups(
                matches,
                undefined,
                undefined,
                false,
                query,
                replayUnmasked,
                NO_MORE,
              )}
              active={at}
              onActiveChange={setMoved}
              onChoose={pick}
              note={note}
              empty={note === undefined ? noMatch : undefined}
            />
          </MenuSurface>
        </AnchoredPopover>
      ) : null}
    </div>
  );
}
