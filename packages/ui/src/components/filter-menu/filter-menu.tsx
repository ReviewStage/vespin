import { countWords, TERM } from "@repo/features/words";
import { type ReactNode, useRef, useState } from "react";
import { FilterIcon } from "../../icons/lucide-glyphs.js";
import {
  POPOVER_ALIGN,
  POPOVER_SIDE,
  POPOVER_WIDTH,
} from "../anchored-popover/anchored-popover.js";
import { IconButton } from "../button/button.js";
import { CornerCount } from "../corner-count/corner-count.js";
import type { DrawnMenu, useMenu } from "../menu/menu.js";
import { type MenuRow, SearchableMenu } from "../searchable-menu/searchable-menu.js";
import { Tooltip } from "../tooltip/hint.js";

export interface FilterOption {
  readonly id: string;
  readonly label: string;
  readonly icon?: ReactNode;
  readonly detail?: string | undefined;
  readonly card?: ReactNode;
  readonly replayMasked?: boolean | undefined;
  readonly checked: boolean;
  readonly onToggle: () => void;
}

export interface FilterGroup {
  readonly id: string;
  readonly label: string;
  readonly chipPrefix?: string | undefined;
  readonly note?: ReactNode;
  readonly options: readonly FilterOption[];
}

interface FilterMenuWords {
  readonly label: string;
  readonly placeholder: string;
  readonly noMatch: string;
}

const TITLE = "Filters";

function checkedIn(group: FilterGroup): number {
  return group.options.filter((option) => option.checked).length;
}

function optionRowId(group: FilterGroup, option: FilterOption): string {
  return `${group.id}/${option.id}`;
}

function optionRow(group: FilterGroup, option: FilterOption, headed: boolean): MenuRow {
  return {
    id: optionRowId(group, option),
    label: option.label,
    icon: option.icon,
    detail: option.detail,
    terms: option.detail === undefined ? [] : [option.detail],
    card: option.card,
    replayMasked: option.replayMasked,
    section: headed ? group.label : undefined,
  };
}

function headRow(group: FilterGroup, folded: boolean): MenuRow {
  const checked = checkedIn(group);

  return {
    id: group.id,
    label: group.label,
    folded,
    tally: group.options.length,
    end: checked === 0 ? undefined : countWords(checked, TERM.FILTER),
  };
}

function openAtFirst(groups: readonly FilterGroup[]): ReadonlySet<string> {
  const filtered = groups.filter((group) => checkedIn(group) > 0);

  return new Set((filtered.length > 0 ? filtered : groups.slice(0, 1)).map((group) => group.id));
}

function FilterList({
  label,
  placeholder,
  noMatch,
  menu,
  groups,
  onClear,
  onClose,
  onLeave,
}: FilterMenuWords & {
  menu: DrawnMenu;
  groups: readonly FilterGroup[];
  onClear: () => void;
  onClose: () => void;
  onLeave: (left: EventTarget | null) => void;
}): React.JSX.Element {
  const [open, setOpen] = useState(() => openAtFirst(groups));
  const [query, setQuery] = useState("");
  const [wasLeaving, setWasLeaving] = useState(menu.leaving);

  if (wasLeaving !== menu.leaving) {
    setWasLeaving(menu.leaving);

    if (!menu.leaving) setQuery("");
  }

  const headed = groups.length === 1 || query !== "";
  const listed = headed ? groups : groups.filter((group) => open.has(group.id));

  const rows = groups.flatMap((group) => {
    const options = group.options.map((option) => optionRow(group, option, headed));

    if (headed) return options;

    return open.has(group.id) ? [headRow(group, false), ...options] : [headRow(group, true)];
  });

  const options = new Map(
    groups.flatMap((group) =>
      group.options.map((option) => [optionRowId(group, option), option] as const),
    ),
  );

  return (
    <SearchableMenu
      id={menu.id}
      ref={menu.ref}
      leaving={menu.leaving}
      label={label}
      placeholder={placeholder}
      rows={rows}
      value={undefined}
      checked={new Set([...options].flatMap(([id, option]) => (option.checked ? [id] : [])))}
      checkboxes
      note={listed.find((group) => group.note !== undefined)?.note}
      noMatch={noMatch}
      replayUnmasked
      align={POPOVER_ALIGN.END}
      side={POPOVER_SIDE.BELOW}
      width={POPOVER_WIDTH.WIDE}
      tray={{
        title: TITLE,
        chips: groups.flatMap((group) =>
          group.options.flatMap((option) =>
            option.checked
              ? [
                  {
                    id: optionRowId(group, option),
                    label: `${group.chipPrefix ?? ""}${option.label}`,
                    replayMasked: option.replayMasked,
                    onRemove: option.onToggle,
                  },
                ]
              : [],
          ),
        ),
        onClear,
      }}
      onQuery={setQuery}
      onPick={(id) => options.get(id)?.onToggle()}
      onFold={(id, folded) =>
        setOpen((was) => {
          const next = new Set(was);

          if (folded) next.delete(id);
          else next.add(id);

          return next;
        })
      }
      onClose={onClose}
      onLeave={onLeave}
    />
  );
}

export function FilterMenu({
  menu,
  count,
  groups,
  trigger = true,
  onClear,
  ...words
}: FilterMenuWords & {
  menu: ReturnType<typeof useMenu>;
  count: number;
  groups: () => readonly FilterGroup[];
  trigger?: boolean | undefined;
  onClear: () => void;
}): React.JSX.Element | null {
  const holder = useRef<HTMLSpanElement>(null);

  const list =
    menu.drawn === undefined ? null : (
      <FilterList
        {...words}
        menu={menu.drawn}
        groups={groups()}
        onClear={onClear}
        onClose={() => menu.close(true)}
        onLeave={(left) => {
          if (!(left instanceof Node && holder.current?.contains(left))) menu.close(false);
        }}
      />
    );

  if (!trigger) return list;

  return (
    <span ref={holder} className="ui-filter-menu relative inline-flex flex-none">
      <Tooltip label={words.label} fixedCopy>
        <IconButton
          icon={
            <CornerCount count={count}>
              <FilterIcon />
            </CornerCount>
          }
          label={words.label}
          aria-description={count === 0 ? undefined : `${count} selected`}
          {...menu.trigger()}
          aria-haspopup="dialog"
        />
      </Tooltip>
      {list}
    </span>
  );
}
