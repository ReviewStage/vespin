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
  type MenuPanel,
  type MenuSubject,
  type MenuAction as SharedMenuAction,
  type MenuEntry as SharedMenuEntry,
  Shortcut,
} from "@repo/ui";
import { type ShortcutSubject, shortcutActsOn, useShortcutTargets } from "../shortcut-target.js";

/**
 * action-menu.tsx -- the window's own drop-down menu: a task's actions, a repository's, a side panel tab's, and the account's.
 *
 * The one menu the task's ⋯ and right-click, a repository header's ⋯ and
 * right-click, a tab's right-click, and the sidebar's account row draw, whose
 * items the empty side panel also lists as buttons of their own. It is
 * drawn rather than asked of the system so that every door draws it the same
 * way and an action can be drawn red. The menu itself, how it hangs, its
 * keys, submenus, the panels an item opens beside it, and exit, is
 * `@repo/ui`'s `Menu`, opened through
 * `useMenu`; what is the window's own is an item's shortcut, named by the
 * command it takes and printed as the menu bar prints its chord, which
 * chooses the item while the menu stands, so a row's menu's P pins that
 * row's task rather than the one the window has open. An item names what
 * its command acts on (`subject`), and prints and hears its chord only
 * while the chord acts on that now (`shortcut-target.ts`).
 */

/** One of the window's menu items: the shared item, its shortcut named by the command that takes the same action. */
export interface MenuAction extends Omit<SharedMenuAction, "hint" | "pressedBy"> {
  /** The shortcut that takes the same action, printed muted at the item's end. */
  command?: KeyedCommand;
  /** What the item acts on, which the shortcut must act on now for the item to print it; none where it always does. */
  subject?: ShortcutSubject | undefined;
  /** A key no command holds that takes the same action wherever it is pressed, as ⌃1 lists the first workspace (`workspace-keys.ts`), printed and heard as a command's is; given only where the window answers it. */
  chord?: ShortcutChord | undefined;
}

/** An item that opens a menu of the window's own items beside it rather than acting. */
export interface MenuSubmenu {
  label: string;
  icon?: React.JSX.Element;
  items: readonly MenuAction[];
  /** The shortcut that opens it, printed muted before its chevron. */
  command?: KeyedCommand;
  /** What it acts on, which the shortcut must act on now for it to print it; none where it always does. */
  subject?: ShortcutSubject | undefined;
}

/** An item that opens a page of the window's own groups, a phone's More, which a floating menu draws in its place (`@repo/ui`'s `MenuPage`). */
export interface MenuPage {
  label: string;
  icon?: React.JSX.Element;
  groups: readonly (readonly MenuEntry[])[];
}

/** One line of a menu: an action, a submenu of them, a panel its owner draws beside it as its submenu (`@repo/ui`'s `MenuPanel`), or a page of its own groups. */
export type MenuEntry = MenuAction | MenuSubmenu | MenuPanel | MenuPage;

/** What a menu draws beyond its items: what it acts on, which heads it as a phone's sheet, and a foot under the items, as a task's menu says who created and last edited it. */
export interface MenuEnds {
  readonly subject?: MenuSubject | undefined;
  readonly footer?: React.ReactNode;
}

type KeyedByResult = { hint: React.ReactNode; pressedBy: MenuKeyMatch };

/** A chord as a shared item prints it and hears it: muted at its end, and choosing it while the menu stands. */
function keyedBy(chord: ShortcutChord): KeyedByResult {
  return { hint: <Shortcut chord={chord} />, pressedBy: (event) => shortcutMatches(chord, event) };
}

/** The chord an item prints now: its command's, where the command acts on what the item does, or where it names nothing it acts on. */
export function actingCommand(entry: {
  readonly command?: KeyedCommand | undefined;
  readonly subject?: ShortcutSubject | undefined;
}): KeyedCommand | undefined {
  const { command, subject } = entry;

  if (command === undefined) return undefined;

  return subject === undefined || shortcutActsOn(command, subject) ? command : undefined;
}

/** The shared item for one of the window's, its command's chord, or its own, as its hint. */
function sharedAction({ command, subject, chord, ...action }: MenuAction): SharedMenuAction {
  const acting = actingCommand({ command, subject });
  const printed = acting === undefined ? chord : APP_SHORTCUTS[acting].chord;

  if (printed === undefined) return action;

  return { ...action, ...keyedBy(printed) };
}

function sharedEntry(entry: MenuEntry): SharedMenuEntry {
  if ("panel" in entry) return entry;

  if ("groups" in entry)
    return { ...entry, groups: entry.groups.map((group) => group.map(sharedEntry)) };

  if (!("items" in entry)) return sharedAction(entry);
  const { command, subject, ...submenu } = entry;
  const items = submenu.items.map(sharedAction);
  const acting = actingCommand({ command, subject });

  return acting === undefined
    ? { ...submenu, items }
    : { ...submenu, items, ...keyedBy(APP_SHORTCUTS[acting].chord) };
}

/** A row's menu (`ListRow`'s `menu`) of the window's items, each item's chord at its end; `thing` is what the row is, which names its ⋯ and the menu, `shown` whether the surface the row stands on is, which the menu does not outlive, and `replayUnmasked` whether its items' words are the app's own, which a screen recording shows as they read. */
export function rowMenu(
  thing: string,
  groups: readonly (readonly MenuEntry[])[],
  shown?: boolean,
  replayUnmasked?: boolean,
): ListRowMenu {
  return { thing, groups: groups.map((group) => group.map(sharedEntry)), shown, replayUnmasked };
}

/**
 * A row's acts by the group they stand in, in the one order every kind of
 * row's menu keeps, a task's and a Manager's alike, so an act the two share
 * stands in the same place in both. Each group is the closest a kind has to
 * it: a Manager's Archive stands where a task's Status, holding Done, does.
 */
export interface RowMenuParts {
  /** Copy link, Open in new tab, and what else copies or opens the thing elsewhere. */
  readonly links: readonly MenuEntry[];
  /** Rename, and what else names or shows the thing itself: Version history and Mark as read, Change face and Settings…. */
  readonly naming: readonly MenuEntry[];
  /** Where the thing stands: Status, Priority, and Assignee, or Archive. */
  readonly standing: readonly MenuEntry[];
  /** What it is tied to: Task relation, or the task or Slack message an agent stands apart from. */
  readonly relations: readonly MenuEntry[];
  /** Where the reader keeps it: Pin, Follow, and Move to. */
  readonly keeping: readonly MenuEntry[];
  /** Where its work is done: Change repository. */
  readonly work: readonly MenuEntry[];
  /** Permanently delete, last and alone. */
  readonly removal: readonly MenuEntry[];
}

/** `parts` as a row's menu groups, in the one order (`RowMenuParts`), each empty group left out. */
export function rowMenuGroups(parts: RowMenuParts): MenuEntry[][] {
  const { links, naming, standing, relations, keeping, work, removal } = parts;

  return [links, naming, standing, relations, keeping, work, removal].flatMap((group) =>
    group.length === 0 ? [] : [[...group]],
  );
}

/** The window's menu, drawn by the shared one with each item's chord at its end. */
export function ActionMenu({
  groups,
  ...props
}: MenuEnds & {
  label: string;
  /** Where it hangs, and whether it is on its way out (`useMenu`'s `drawn`). */
  menu: DrawnMenu;
  heading?: React.ReactNode;
  groups: readonly (readonly MenuEntry[])[];
  /** Closes the menu, handing focus back to its opener where nothing else has taken it. */
  onClose: (returnFocus: boolean) => void;
  /** Whether its items' words are the app's own, which a screen recording shows as they read, but for an item that is `replayMasked` (`Menu`'s `replayUnmasked`). */
  replayUnmasked?: boolean | undefined;
}): React.JSX.Element {
  // Note that a menu standing open is drawn again as the keys' targets change, so it never prints a chord that no longer acts on its items.
  useShortcutTargets();

  return <Menu {...props} groups={groups.map((group) => group.map(sharedEntry))} />;
}
