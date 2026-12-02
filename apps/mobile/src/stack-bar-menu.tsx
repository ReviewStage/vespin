// stack-bar-menu.tsx -- a `BarMenu` as the native stack bar's own menu (UIKit's), for a bar that hosts no SwiftUI view, such as the folded iPhone Duo's rail.

import {
  type BarMenu,
  type BarMenuEntry,
  type BarMenuGroup,
  choiceLook,
  type Glyph,
  glyphSymbol,
  groupKey,
  isMenuEntry,
  MENU_ICON,
  type MenuLead,
} from "@repo/ui-native";
import { Stack } from "expo-router";
import type { ReactElement } from "react";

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

/** A lead's glyph as a stack bar's menu item takes it, none where it has none. */
function leadIcon(lead: MenuLead) {
  const glyph = leadGlyph(lead);

  return glyph === undefined ? {} : { icon: glyphSymbol(glyph) };
}

/** One entry of a group: an act, with what it says under its words, dimmed or red as it asks, or a menu within it. */
function entryItem(entry: BarMenuEntry): ReactElement {
  if (isMenuEntry(entry))
    return (
      <Stack.Toolbar.Menu key={entry.label} title={entry.label} icon={glyphSymbol(entry.symbol)}>
        {stackMenuItems(entry)}
      </Stack.Toolbar.Menu>
    );

  return (
    <Stack.Toolbar.MenuAction
      key={entry.label}
      {...leadIcon(entry)}
      {...(entry.detail === undefined ? {} : { subtitle: entry.detail })}
      disabled={entry.disabled === true}
      destructive={entry.destructive === true}
      onPress={entry.onPress}
    >
      {entry.label}
    </Stack.Toolbar.MenuAction>
  );
}

/** A group's switches, each checked as the system checks it, then its entries in the order they stand. */
function groupItems(group: BarMenuGroup): ReactElement[] {
  return [
    ...(group.choices ?? []).map((choice) => (
      <Stack.Toolbar.MenuAction
        key={choice.id ?? choice.label}
        {...leadIcon(choice)}
        {...(choice.detail === undefined ? {} : { subtitle: choice.detail })}
        isOn={choice.on}
        onPress={choice.onPress}
      >
        {choice.label}
      </Stack.Toolbar.MenuAction>
    )),
    ...group.items.map(entryItem),
  ];
}

/**
 * What a menu holds in the stack bar's `Stack.Toolbar.Menu`: its choices,
 * acts and menus within it, then each of its groups as an inline menu, which
 * the system sets apart with a rule, headed by its title where it has one,
 * in the order `BarMenuButton` draws the same menu in SwiftUI. Note that it
 * answers the items themselves rather than a component of its own, since the
 * bar reads its menu's children by their type.
 */
function stackMenuItems(menu: BarMenu): ReactElement[] {
  return [
    ...groupItems({
      choices: menu.choices,
      items: [...menu.actions, ...(menu.submenus ?? [])],
    }),
    ...(menu.groups ?? []).map((group) => (
      <Stack.Toolbar.Menu key={groupKey(group)} title={group.title ?? ""} inline>
        {groupItems(group)}
      </Stack.Toolbar.Menu>
    )),
  ];
}

/**
 * A page's ⋯ as the stack bar's own item, UIKit's bar button and its menu,
 * its glyph alone, titled by its label, which names it where the bar folds
 * it away and is what VoiceOver hears, dimmed where the menu stands so.
 * Note that it is built from the bar's own items rather than hosting
 * SwiftUI's menu (`StackBarMenu`), because the folded iPhone Duo stands a
 * pushed page's bar as a rail down the window's side, which draws the bar's
 * own buttons and menus but drops an item that hosts a view, so a hosted ⋯
 * stood nowhere there (run 46782351875). Note that UIKit's menu draws each
 * lead's glyph in its own ink, so a status's ring stands untoned and a
 * harness's mark stands out; a menu whose marks carry its meaning, such as
 * a status picker, keeps SwiftUI's. It is a call rather than a component,
 * since the bar reads its children by their type.
 */
export function stackBarMenu(menu: BarMenu): ReactElement {
  return (
    <Stack.Toolbar.Menu
      icon={glyphSymbol(menu.symbol)}
      accessibilityLabel={menu.label}
      disabled={menu.disabled === true}
    >
      <Stack.Toolbar.Label>{menu.label}</Stack.Toolbar.Label>
      {stackMenuItems(menu)}
    </Stack.Toolbar.Menu>
  );
}
