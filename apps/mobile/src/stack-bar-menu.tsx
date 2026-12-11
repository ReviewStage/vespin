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
  type WorkspaceSwitcher,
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

type NativeMenuItem = NativeStackHeaderItemMenuAction | NativeStackHeaderItemMenuSubmenu;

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

function iconOf(glyph: Glyph | undefined) {
  return glyph === undefined
    ? {}
    : { icon: { type: "sfSymbol" as const, name: glyphSymbol(glyph) } };
}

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

function groupItems(group: BarMenuGroup): NativeMenuItem[] {
  return [...(group.choices ?? []).map(choiceItem), ...group.items.map(entryItem)];
}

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

export function barMenuItem(menu: BarMenu, rail: boolean): NativeStackHeaderItem {
  return rail ? nativeMenu(menu) : { type: "custom", element: <StackBarMenu menu={menu} /> };
}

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

export function stackBarWordsMenu(menu: BarMenu): ReactElement {
  const item = nativeMenu(menu);

  return (
    <Stack.Toolbar.Menu accessibilityLabel={item.label} disabled={item.disabled === true}>
      <Stack.Toolbar.Label>{item.label}</Stack.Toolbar.Label>
      {item.menu.items.map(toolbarItem)}
    </Stack.Toolbar.Menu>
  );
}

type Switcher = ComponentProps<typeof WorkspaceSwitcher>;

function photoIcon(photo: MenuPhotoFile, size: number) {
  const icon: ImageSourcePropType = {
    uri: photo,
    width: size,
    height: size,
    scale: PixelRatio.get(),
  };

  return { icon, iconRenderingMode: "original" as const };
}

function workspaceIcon(workspace: SwitcherWorkspace, size: number) {
  if (workspace.menuPhoto !== undefined) return photoIcon(workspace.menuPhoto, size);

  if (workspace.menuPhotoComing === true) return {};

  return { icon: glyphSymbol(switcherLetterGlyph(workspace)) };
}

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

export function railSwitcher(switcher: Switcher, attention: string): ReactElement {
  return nativeSwitcher(switcher, attention);
}
