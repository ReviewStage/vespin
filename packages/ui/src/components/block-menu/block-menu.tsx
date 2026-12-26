import type { ReactNode } from "react";
import type { ShortcutKeys } from "../../shortcut-keys.js";
import { type ComboboxGroup, ComboboxList } from "../combobox/combobox.js";
import { MENU_SURFACE_INSET, MenuSurface } from "../menu/menu-surface.js";
import { Shortcut } from "../shortcut/shortcut.js";

const BLOCK_MENU_LABEL = "Blocks";

const BLOCK_MENU_EMPTY = "No blocks match";

export const BLOCK_MENU_GROUP = {
  BASIC: "Basic",
  LISTS: "Lists",
  BLOCKS: "Blocks",
  INSERT: "Insert",
} as const;

export type BlockMenuGroupLabel = (typeof BLOCK_MENU_GROUP)[keyof typeof BLOCK_MENU_GROUP];

export interface BlockMenuRow {
  readonly id: string;
  readonly label: string;
  readonly icon: ReactNode;
  readonly markdown?: string | undefined;
  readonly keys?: ShortcutKeys | undefined;
}

export interface BlockMenuGroup {
  readonly label: BlockMenuGroupLabel;
  readonly rows: readonly BlockMenuRow[];
}

function rowHint(row: BlockMenuRow): ReactNode {
  if (row.markdown !== undefined) {
    return <code className="ui-block-menu-markdown">{row.markdown}</code>;
  }

  return row.keys === undefined ? undefined : <Shortcut keys={row.keys} />;
}

function listGroups(groups: readonly BlockMenuGroup[]): ComboboxGroup[] {
  return groups.map((group) => ({
    label: group.label,
    options: group.rows.map((row) => ({
      id: row.id,
      label: row.label,
      icon: row.icon,
      hint: rowHint(row),
    })),
  }));
}

export function BlockMenu({
  id,
  groups,
  active,
  onActiveChange,
  onChoose,
}: {
  id: string;
  groups: readonly BlockMenuGroup[];
  active: number;
  onActiveChange: (active: number) => void;
  onChoose: (row: BlockMenuRow) => void;
}): React.JSX.Element {
  const shown = groups.filter((group) => group.rows.length > 0);
  const rows = shown.flatMap((group) => group.rows);

  return (
    <MenuSurface className="ui-block-menu" inset={MENU_SURFACE_INSET.NONE}>
      <ComboboxList
        id={id}
        label={BLOCK_MENU_LABEL}
        groups={listGroups(shown)}
        active={active}
        onActiveChange={onActiveChange}
        onChoose={(index) => {
          const row = rows[index];

          if (row !== undefined) onChoose(row);
        }}
        empty={BLOCK_MENU_EMPTY}
      />
    </MenuSurface>
  );
}
