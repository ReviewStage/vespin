import {
  APP_SHORTCUTS,
  type KeyedCommand,
  type ShortcutChord,
  shortcutMatches,
} from "@repo/settings/shortcuts";
import {
  type DrawnMenu,
  type ListRowMenu,
  Menu,
  type MenuKeyMatch,
  type MenuSubject,
  type PaneBarMenu,
  type MenuAction as SharedMenuAction,
  type MenuEntry as SharedMenuEntry,
  type MenuPanel as SharedMenuPanel,
  Shortcut,
} from "@repo/ui";
import { type ShortcutSubject, shortcutActsOn, useShortcutTargets } from "../shortcut-target.js";

export interface MenuAction extends Omit<SharedMenuAction, "hint" | "pressedBy"> {
  command?: KeyedCommand;
  subject?: ShortcutSubject | undefined;
  chord?: ShortcutChord | undefined;
}

export interface MenuSubmenu {
  label: string;
  icon?: React.JSX.Element;
  items: readonly MenuAction[];
  command?: KeyedCommand;
  subject?: ShortcutSubject | undefined;
  chord?: ShortcutChord | undefined;
}

interface MenuPanel extends Omit<SharedMenuPanel, "pressedBy"> {
  chord?: ShortcutChord | undefined;
}

export interface MenuPage {
  label: string;
  icon?: React.JSX.Element;
  groups: readonly (readonly MenuEntry[])[];
}

export type MenuEntry = MenuAction | MenuSubmenu | MenuPanel | MenuPage;

export interface MenuEnds {
  readonly subject?: MenuSubject | undefined;
  readonly footer?: React.ReactNode;
}

type KeyedByResult = { hint: React.ReactNode; pressedBy: MenuKeyMatch };

function keyedBy(chord: ShortcutChord): KeyedByResult {
  return { hint: <Shortcut chord={chord} />, pressedBy: (event) => shortcutMatches(chord, event) };
}

export function actingCommand(entry: {
  readonly command?: KeyedCommand | undefined;
  readonly subject?: ShortcutSubject | undefined;
}): KeyedCommand | undefined {
  const { command, subject } = entry;

  if (command === undefined) return undefined;

  return subject === undefined || shortcutActsOn(command, subject) ? command : undefined;
}

function sharedAction({ command, subject, chord, ...action }: MenuAction): SharedMenuAction {
  const acting = actingCommand({ command, subject });
  const printed = acting === undefined ? chord : APP_SHORTCUTS[acting].chord;

  if (printed === undefined) return action;

  return { ...action, ...keyedBy(printed) };
}

function sharedEntry(entry: MenuEntry): SharedMenuEntry {
  if ("panel" in entry) {
    const { chord, ...panel } = entry;

    return chord === undefined ? panel : { ...panel, ...keyedBy(chord) };
  }

  if ("groups" in entry)
    return { ...entry, groups: entry.groups.map((group) => group.map(sharedEntry)) };

  if (!("items" in entry)) return sharedAction(entry);
  const { command, subject, chord, ...submenu } = entry;
  const items = submenu.items.map(sharedAction);
  const acting = actingCommand({ command, subject });
  const printed = acting === undefined ? chord : APP_SHORTCUTS[acting].chord;

  return printed === undefined ? { ...submenu, items } : { ...submenu, items, ...keyedBy(printed) };
}

export function rowMenu(
  thing: string,
  groups: readonly (readonly MenuEntry[])[],
  shown?: boolean,
  replayUnmasked?: boolean,
): ListRowMenu {
  return { thing, groups: groups.map((group) => group.map(sharedEntry)), shown, replayUnmasked };
}

export function barMenu(thing: string, groups: readonly (readonly MenuEntry[])[]): PaneBarMenu {
  return { thing, groups: groups.map((group) => group.map(sharedEntry)) };
}

export interface RowMenuParts {
  readonly links: readonly MenuEntry[];
  readonly naming: readonly MenuEntry[];
  readonly standing: readonly MenuEntry[];
  readonly relations: readonly MenuEntry[];
  readonly keeping: readonly MenuEntry[];
  readonly work: readonly MenuEntry[];
  readonly removal: readonly MenuEntry[];
}

export function rowMenuGroups(parts: RowMenuParts): MenuEntry[][] {
  const { links, naming, standing, relations, keeping, work, removal } = parts;

  return [links, naming, standing, relations, keeping, work, removal].flatMap((group) =>
    group.length === 0 ? [] : [[...group]],
  );
}

export function ActionMenu({
  groups,
  ...props
}: MenuEnds & {
  label: string;
  menu: DrawnMenu;
  heading?: React.ReactNode;
  groups: readonly (readonly MenuEntry[])[];
  onClose: (returnFocus: boolean) => void;
  replayUnmasked?: boolean | undefined;
}): React.JSX.Element {
  useShortcutTargets();

  return <Menu {...props} groups={groups.map((group) => group.map(sharedEntry))} />;
}
