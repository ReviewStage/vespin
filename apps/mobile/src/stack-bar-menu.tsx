// stack-bar-menu.tsx -- a bar's menu in the native stack's bar, such as a page's ⋯ or a list's View options: SwiftUI's menu hosted in it, or the bar's own menu where the window stands its bars as a side rail, as the folded iPhone Duo's.

import {
  type BarMenu,
  type BarMenuEntry,
  type BarMenuGroup,
  choiceLook,
  type Glyph,
  glyphSymbol,
  isMenuEntry,
  MENU_ICON,
  type MenuChoice,
  type MenuLead,
  StackBarMenu,
} from "@repo/ui-native";
import {
  type NativeStackHeaderItem,
  type NativeStackHeaderItemMenu,
  type NativeStackHeaderItemMenuAction,
  type NativeStackHeaderItemMenuSubmenu,
  Stack,
} from "expo-router";
import type { ReactElement } from "react";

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
