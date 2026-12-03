// stack-bar-menu.tsx -- a bar's menu in the native stack's bar, such as a page's ⋯, a list's View options, or a tab root's workspace switcher: SwiftUI's menu hosted in it, or the bar's own menu where the window stands its bars as a side rail, as the folded iPhone Duo's.

import {
  type BarMenu,
  type BarMenuEntry,
  type BarMenuGroup,
  choiceLook,
  GLYPH,
  type Glyph,
  glyphSymbol,
  isMenuEntry,
  MARK_SIZE,
  MENU_ICON,
  type MenuChoice,
  type MenuLead,
  type MenuPhotoFile,
  StackBarMenu,
  SWITCHER_SETTINGS,
  type SwitcherWorkspace,
  switcherHeard,
  switcherLetterGlyph,
  WorkspaceSwitcher,
} from "@repo/ui-native";
import {
  type NativeStackHeaderItem,
  type NativeStackHeaderItemMenu,
  type NativeStackHeaderItemMenuAction,
  type NativeStackHeaderItemMenuSubmenu,
  Stack,
} from "expo-router";
import type { ComponentProps, ReactElement } from "react";
import { type ImageSourcePropType, PixelRatio } from "react-native";

/** One item of the bar's own menu: an act or a choice, or a menu within it. */
type NativeMenuItem = NativeStackHeaderItemMenuAction | NativeStackHeaderItemMenuSubmenu;

/**
 * The glyph a lead stands as in UIKit's menu, which takes a symbol's name
 * alone and draws it in the menu's own ink: a glyph look's glyph, a photo's
 * stand-in, and none for a mark or an emoji drawn from its own art, such as
 * a harness's, which no symbol draws.
 */
function leadGlyph(lead: MenuLead): Glyph | undefined {
  const look = choiceLook(lead);

  switch (look?.kind) {
    case MENU_ICON.GLYPH:
      return look.glyph;
    case MENU_ICON.PHOTO:
      return look.fallback;
    default:
      return undefined;
  }
}

/** A glyph as the bar's own menu takes its icon, none where there is none. */
function iconOf(glyph: Glyph | undefined) {
  return glyph === undefined
    ? {}
    : { icon: { type: "sfSymbol" as const, name: glyphSymbol(glyph) } };
}

/** One entry of a group: an act, with what it says under its words, dimmed or red as it asks, or a menu within it. */
function entryItem(entry: BarMenuEntry): NativeMenuItem {
  if (isMenuEntry(entry))
    return {
      type: "submenu",
      label: entry.label,
      ...iconOf(entry.symbol),
      items: menuItems(entry),
    };

  const item: NativeStackHeaderItemMenuAction = {
    type: "action",
    label: entry.label,
    ...iconOf(leadGlyph(entry)),
    disabled: entry.disabled === true,
    destructive: entry.destructive === true,
    onPress: entry.onPress,
  };

  if (entry.detail !== undefined) item.description = entry.detail;

  return item;
}

/** A switch, checked as the system checks it, with what it says under its words where it says anything. */
function choiceItem(choice: MenuChoice): NativeMenuItem {
  const item: NativeStackHeaderItemMenuAction = {
    type: "action",
    label: choice.label,
    ...iconOf(leadGlyph(choice)),
    state: choice.on ? "on" : "off",
    onPress: choice.onPress,
  };

  if (choice.detail !== undefined) item.description = choice.detail;

  return item;
}

/** A group's switches, then its entries in the order they stand. */
function groupItems(group: BarMenuGroup): NativeMenuItem[] {
  return [...(group.choices ?? []).map(choiceItem), ...group.items.map(entryItem)];
}

/**
 * What a menu holds as the bar's own menu: its choices, acts and menus
 * within it, then each of its groups as an inline menu, which the system
 * sets apart with a rule, headed by its title where it has one, in the order
 * `BarMenuButton` draws the same menu in SwiftUI.
 */
function menuItems(menu: BarMenu): NativeMenuItem[] {
  return [
    ...groupItems({ choices: menu.choices, items: [...menu.actions, ...(menu.submenus ?? [])] }),
    ...(menu.groups ?? []).map(
      (group): NativeMenuItem => ({
        type: "submenu",
        label: group.title ?? "",
        inline: true,
        items: groupItems(group),
      }),
    ),
  ];
}

/** A menu as the bar's own item: its glyph alone, titled by its label, which names it where the bar folds it away and is what VoiceOver hears, dimmed where the menu stands so. */
function nativeMenu(menu: BarMenu): NativeStackHeaderItemMenu {
  return {
    type: "menu",
    label: menu.label,
    accessibilityLabel: menu.label,
    ...iconOf(menu.symbol),
    disabled: menu.disabled === true,
    menu: { items: menuItems(menu) },
  };
}

/** An item of the bar's own menu as `Stack.Toolbar`'s child, which it reads back into the same item. */
function toolbarItem(item: NativeMenuItem, at: number): ReactElement {
  const icon = item.icon?.type === "sfSymbol" ? { icon: item.icon.name } : {};

  if (item.type === "submenu")
    return (
      <Stack.Toolbar.Menu key={at} title={item.label} {...icon} inline={item.inline === true}>
        {item.items.map(toolbarItem)}
      </Stack.Toolbar.Menu>
    );

  return (
    <Stack.Toolbar.MenuAction
      key={at}
      {...icon}
      {...(item.description === undefined ? {} : { subtitle: item.description })}
      {...(item.state === undefined ? {} : { isOn: item.state === "on" })}
      disabled={item.disabled === true}
      destructive={item.destructive === true}
      onPress={item.onPress}
    >
      {item.label}
    </Stack.Toolbar.MenuAction>
  );
}

/**
 * A bar's menu as its item, for a bar declared as header items
 * (`unstable_headerRightItems`): SwiftUI's menu hosted in the bar
 * (`StackBarMenu`), which keeps each lead's mark in its tone, or, where the
 * window stands a side rail (`useSideRail`), the bar's own menu.
 *
 * Note that the folded iPhone Duo stands a bar as a rail down the window's
 * side, a pushed page's always and a tab root's once its large title folds
 * away, which draws the bar's own buttons and menus but drops an item that
 * hosts a view, so a hosted ⋯ or View options stood nowhere there (runs
 * 46782351875 and 46791156367); every other window keeps SwiftUI's. UIKit's
 * menu draws each lead's glyph in its own ink, so there a status's ring
 * stands untoned and a harness's mark, a Manager's face or a member's photo
 * stands out.
 */
export function barMenuItem(menu: BarMenu, rail: boolean): NativeStackHeaderItem {
  return rail ? nativeMenu(menu) : { type: "custom", element: <StackBarMenu menu={menu} /> };
}

/**
 * A bar's menu as `Stack.Toolbar`'s child, as `barMenuItem` chooses
 * it. Note that it is a call rather than a component, since the bar reads
 * its children by their type.
 */
export function stackBarMenu(menu: BarMenu, rail: boolean): ReactElement {
  if (!rail)
    return (
      <Stack.Toolbar.View>
        <StackBarMenu menu={menu} />
      </Stack.Toolbar.View>
    );

  const item = nativeMenu(menu);

  return (
    <Stack.Toolbar.Menu
      icon={glyphSymbol(menu.symbol)}
      accessibilityLabel={item.label}
      disabled={item.disabled === true}
    >
      <Stack.Toolbar.Label>{item.label}</Stack.Toolbar.Label>
      {item.menu.items.map(toolbarItem)}
    </Stack.Toolbar.Menu>
  );
}

/** What a tab root's switcher is drawn from. */
type Switcher = ComponentProps<typeof WorkspaceSwitcher>;

/**
 * A picture kept on this device as the bar's own menu draws it in its own
 * colors, at `size` points, so the bar's loader reads it at that size rather
 * than the file's own.
 */
function photoIcon(photo: MenuPhotoFile, size: number) {
  const icon: ImageSourcePropType = {
    uri: photo,
    width: size,
    height: size,
    scale: PixelRatio.get(),
  };

  return { icon, iconRenderingMode: "original" as const };
}

/**
 * What a workspace stands as in the bar's own menu, at `size`: its photo or
 * its owner's picture where it is kept as a file; nothing while that file is
 * on its way, so its letter never shows where a photo is coming; else its
 * letter in the system's filled square, in the menu's ink.
 */
function workspaceIcon(workspace: SwitcherWorkspace, size: number) {
  if (workspace.menuPhoto !== undefined) return photoIcon(workspace.menuPhoto, size);

  if (workspace.menuPhotoComing === true) return {};

  return { icon: glyphSymbol(switcherLetterGlyph(workspace)) };
}

/**
 * The switcher as the bar's own menu, in `WorkspaceSwitcherItem`'s order:
 * every workspace, its name over who shares it and what waits there, the
 * chosen one checked; then its acts; then Settings under who is signed in.
 * The button itself stands as the chosen workspace's photo, or its letter
 * while none is kept, never its words, which would fill the bar, marked by
 * the system's indicator badge in the attention ink while a thread waits in
 * another workspace.
 * Note that each workspace is told apart by its place as well as its name
 * (the bar's menu ids, `patches/react-native-screens`), so two of one name
 * never stand for each other.
 */
function nativeSwitcher(switcher: Switcher, attention: string): ReactElement {
  const { workspaces, chosen, onChoose, account, actions, waitingElsewhere = false } = switcher;
  const heard = switcherHeard(chosen, waitingElsewhere);

  return (
    <Stack.Toolbar.Menu
      {...(chosen.menuPhoto === undefined
        ? { icon: glyphSymbol(switcherLetterGlyph(chosen)) }
        : photoIcon(chosen.menuPhoto, MARK_SIZE.ROW_MARK))}
      accessibilityLabel={heard}
    >
      <Stack.Toolbar.Label>{heard}</Stack.Toolbar.Label>
      {/* Note that an empty badge is the system's indicator, its dot alone (the react-native-screens patch's `indicatorBadge`), the bar's own counterpart of the hosted tile's waiting mark. */}
      {waitingElsewhere ? <Stack.Toolbar.Badge style={{ backgroundColor: attention }} /> : null}
      <Stack.Toolbar.Menu inline>
        {workspaces.map((workspace) => (
          <Stack.Toolbar.MenuAction
            key={workspace.id}
            {...workspaceIcon(workspace, MARK_SIZE.MENU_PHOTO)}
            {...(workspace.line === undefined ? {} : { subtitle: workspace.line })}
            isOn={workspace.id === chosen.id}
            onPress={() => onChoose(workspace.id)}
          >
            {workspace.name}
          </Stack.Toolbar.MenuAction>
        ))}
      </Stack.Toolbar.Menu>
      {actions.length === 0 ? null : (
        <Stack.Toolbar.Menu inline>
          {actions.map((action) => (
            <Stack.Toolbar.MenuAction
              key={action.label}
              icon={glyphSymbol(action.symbol)}
              onPress={action.onPress}
            >
              {action.label}
            </Stack.Toolbar.MenuAction>
          ))}
        </Stack.Toolbar.Menu>
      )}
      {account === undefined ? null : (
        <Stack.Toolbar.Menu inline title={account.signedInAs ?? ""}>
          <Stack.Toolbar.MenuAction
            {...(account.menuPhoto === undefined
              ? { icon: glyphSymbol(GLYPH.SETTINGS) }
              : photoIcon(account.menuPhoto, MARK_SIZE.MENU_PHOTO))}
            onPress={account.onPress}
          >
            {SWITCHER_SETTINGS}
          </Stack.Toolbar.MenuAction>
        </Stack.Toolbar.Menu>
      )}
    </Stack.Toolbar.Menu>
  );
}

/**
 * A tab root's workspace switcher as `Stack.Toolbar`'s child, chosen as
 * `stackBarMenu` chooses a menu: SwiftUI's switcher hosted in the bar, its
 * tile in its hue and its waiting mark, or, where the window stands a side
 * rail, the bar's own menu, led by the chosen workspace's photo or its
 * letter in the system's filled square, the nearest the bar's own button
 * draws to its tile, and marked as the tile is in `attention`, the waiting
 * mark's ink. Note that the folded iPhone Duo folds a tab root's bar
 * into its rail once the large title folds away, and the rail drops a
 * hosted item, so the switcher stood nowhere there (run 46791156367). A
 * call, since the bar reads its children by their type.
 */
export function stackBarSwitcher(
  switcher: Switcher,
  rail: boolean,
  attention: string,
): ReactElement {
  if (rail) return nativeSwitcher(switcher, attention);

  return (
    <Stack.Toolbar.View>
      <WorkspaceSwitcher {...switcher} />
    </Stack.Toolbar.View>
  );
}
