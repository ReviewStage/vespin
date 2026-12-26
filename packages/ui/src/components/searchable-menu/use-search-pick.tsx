import { useId, useRef, useState } from "react";
import { useDisclosure } from "../../use-disclosure.js";
import {
  AnchoredPopover,
  POPOVER_ALIGN,
  POPOVER_SIDE,
  POPOVER_WIDTH,
} from "../anchored-popover/anchored-popover.js";
import { ComboboxList, comboboxOptionId } from "../combobox/combobox.js";
import { type ComboboxField, useComboboxField } from "../combobox/use-combobox-field.js";
import { MENU_SURFACE_INSET, MenuSurface } from "../menu/menu-surface.js";
import {
  firstOpen,
  type MenuRow,
  matchingRows,
  menuOptionGroups,
  type RowSearch,
} from "./searchable-menu.js";

const NO_MORE = { expanded: undefined, onPress: () => undefined };

export interface SearchPickProps {
  label: string;
  rows: readonly MenuRow[];
  search: RowSearch;
  noMatch: string;
  note?: React.ReactNode;
  onOpen?: (() => void) | undefined;
  onPick: (id: string) => void;
  replayUnmasked?: boolean | undefined;
}

export interface SearchPick {
  readonly query: string;
  readonly search: (query: string) => void;
  readonly clear: () => void;
  readonly show: () => void;
  readonly combobox: ComboboxField;
  readonly holder: {
    readonly ref: React.RefObject<HTMLDivElement | null>;
    readonly onBlur: (event: React.FocusEvent) => void;
  };
  readonly list: React.JSX.Element | null;
}

export function useSearchPick({
  label,
  rows,
  search: ranking,
  noMatch,
  note,
  onOpen,
  onPick,
  replayUnmasked = false,
}: SearchPickProps): SearchPick {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [moved, setMoved] = useState<number | undefined>(undefined);
  const drawn = useDisclosure(open);
  const holder = useRef<HTMLDivElement>(null);
  const listId = useId();
  const matches = matchingRows(rows, query, ranking);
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

  const combobox = useComboboxField({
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

  return {
    query,
    search: (typed) => {
      setQuery(typed);
      setMoved(undefined);
      show();
    },
    clear: () => {
      setQuery("");
      setMoved(undefined);
    },
    show,
    combobox,
    holder: {
      ref: holder,
      onBlur: (event) => {
        const to = event.relatedTarget;

        if (!(to instanceof Node && holder.current?.contains(to))) close();
      },
    },
    list: drawn.mounted ? (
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
              ranking,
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
    ) : null,
  };
}
