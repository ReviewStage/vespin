import type { PopoverWidth } from "../anchored-popover/anchored-popover.js";

export const MENU_ITEM_MARK = {
  CHECK: "check",
  SWITCH: "switch",
} as const;

export type MenuItemMark = (typeof MENU_ITEM_MARK)[keyof typeof MENU_ITEM_MARK];

export const MENU_DETAIL = {
  UNDER: "under",
  BESIDE: "beside",
  WRAPPED: "wrapped",
  CLAMPED: "clamped",
} as const;

export type MenuDetailPlace = (typeof MENU_DETAIL)[keyof typeof MENU_DETAIL];

export const MENU_HINT_SHOWN = {
  ALWAYS: "always",
  ON_HOVER: "on-hover",
} as const;

export type MenuHintShown = (typeof MENU_HINT_SHOWN)[keyof typeof MENU_HINT_SHOWN];

export type MenuKeyMatch = (event: React.KeyboardEvent) => boolean;

export interface MenuAction {
  label: string;
  key?: string | number | undefined;
  icon?: React.JSX.Element;
  detail?: string | undefined;
  tag?: React.ReactNode;
  tagWords?: string | undefined;
  detailPlace?: MenuDetailPlace | undefined;
  onSelect: () => void;
  onPoint?: (() => void) | undefined;
  danger?: boolean;
  hint?: React.ReactNode;
  hintShown?: MenuHintShown | undefined;
  markWords?: string | undefined;
  busy?: string | undefined;
  pressedBy?: MenuKeyMatch | undefined;
  disabled?: boolean;
  checked?: boolean | undefined;
  current?: boolean | undefined;
  count?: number | undefined;
  countWords?: string | undefined;
  mark?: MenuItemMark | undefined;
  opens?: boolean | undefined;
  stays?: boolean | undefined;
  row?: string | undefined;
  card?: React.ReactNode;
  replayMasked?: boolean | undefined;
  detailMasked?: boolean | undefined;
}

export interface MenuSubmenu {
  label: string;
  replayMasked?: boolean | undefined;
  detail?: string | undefined;
  detailMasked?: boolean | undefined;
  icon?: React.JSX.Element;
  items: readonly MenuAction[];
  hint?: React.ReactNode;
  pressedBy?: MenuKeyMatch | undefined;
}

export interface MenuPanelDoors {
  readonly back: () => void;
  readonly close: () => void;
  readonly entered: boolean;
}

export interface MenuPanel {
  label: string;
  replayMasked?: boolean | undefined;
  icon?: React.JSX.Element;
  hint?: React.ReactNode;
  pressedBy?: MenuKeyMatch | undefined;
  width?: number | PopoverWidth | undefined;
  panel: (doors: MenuPanelDoors) => React.ReactNode;
}

export interface MenuPage {
  label: string;
  replayMasked?: boolean | undefined;
  icon?: React.JSX.Element;
  groups: readonly (readonly MenuEntry[])[];
}

export type MenuEntry = MenuAction | MenuSubmenu | MenuPanel | MenuPage;

export type FloatingEntry = Exclude<MenuEntry, MenuPage>;

export function isPanel(entry: MenuEntry): entry is MenuPanel {
  return "panel" in entry;
}

export function isPage(entry: MenuEntry): entry is MenuPage {
  return "groups" in entry;
}

export function inlinePages(
  groups: readonly (readonly MenuEntry[])[],
): readonly (readonly FloatingEntry[])[] {
  const drawn: FloatingEntry[][] = [];

  for (const group of groups) {
    let run: FloatingEntry[] = [];

    for (const entry of group) {
      if (!isPage(entry)) {
        run.push(entry);
        continue;
      }

      if (run.length > 0) drawn.push(run);
      run = [];
      drawn.push(...inlinePages(entry.groups).map((each) => [...each]));
    }

    if (run.length > 0) drawn.push(run);
  }

  return drawn;
}

export function entryKey(entry: MenuEntry): string | number {
  return "onSelect" in entry ? (entry.key ?? entry.label) : entry.label;
}

export function groupKey(group: readonly MenuEntry[]): string | number | undefined {
  const first = group[0];

  return first === undefined ? undefined : entryKey(first);
}

export function heardOf(action: MenuAction): string | undefined {
  const counted = action.count !== undefined && action.count > 0 ? action.countWords : undefined;

  if (
    action.detail === undefined &&
    action.markWords === undefined &&
    action.busy === undefined &&
    counted === undefined
  )
    return undefined;

  const after = [action.tagWords, action.detail, counted, action.markWords, action.busy].filter(
    (words) => words !== undefined,
  );

  return [action.label, ...after].join(", ");
}

export function secondLine(action: MenuAction): boolean {
  return action.detail !== undefined && action.detailPlace !== MENU_DETAIL.BESIDE;
}

type GroupLine<E extends MenuEntry> =
  | { readonly entry: E }
  | { readonly row: string; readonly actions: readonly MenuAction[] };

export function groupLines<E extends MenuEntry>(group: readonly E[]): GroupLine<E>[] {
  const lines: GroupLine<E>[] = [];

  for (const entry of group) {
    const row = "onSelect" in entry ? entry.row : undefined;
    const last = lines.at(-1);

    if (row === undefined || !("onSelect" in entry)) lines.push({ entry });
    else if (last !== undefined && "row" in last && last.row === row)
      lines[lines.length - 1] = { row, actions: [...last.actions, entry] };
    else lines.push({ row, actions: [entry] });
  }

  return lines;
}
