import {
  type BarAccount,
  type BarMenu,
  type BarMenuEntry,
  type BarMenuGroup,
  choiceLook,
  GLYPH,
  type Glyph,
  glyphIcon,
  glyphSymbol,
  isMenuEntry,
  MARK_SIZE,
  MENU_ICON,
  type MenuChoice,
  type MenuLead,
  type MenuPhotoFile,
  type SwitcherWorkspace,
  switcherHeard,
  switcherLetterGlyph,
  type WorkspaceSwitcher,
} from "@repo/ui-native";
import {
  type NativeStackHeaderItemMenu,
  type NativeStackHeaderItemMenuAction,
  type NativeStackHeaderItemMenuSubmenu,
  Stack,
} from "expo-router";
import { type ComponentProps, type ReactElement, useMemo } from "react";
import { type ImageSourcePropType, PixelRatio } from "react-native";
import { useSteady } from "./steady.js";

type NativeMenuItem = NativeStackHeaderItemMenuAction | NativeStackHeaderItemMenuSubmenu;

function photoSource(photo: MenuPhotoFile, size: number): ImageSourcePropType {
  return {
    uri: photo,
    width: size,
    height: size,
    scale: PixelRatio.get(),
  };
}

function photoIcon(photo: MenuPhotoFile, size: number) {
  return { icon: photoSource(photo, size), iconRenderingMode: "original" as const };
}

function iconOf(glyph: Glyph | undefined) {
  return glyph === undefined
    ? {}
    : { icon: { type: "sfSymbol" as const, name: glyphSymbol(glyph) } };
}

function leadIcon(lead: MenuLead) {
  const look = choiceLook(lead);

  switch (look?.kind) {
    case MENU_ICON.GLYPH:
      return iconOf(look.glyph);
    case MENU_ICON.PHOTO:
      return {
        icon: {
          type: "image" as const,
          source: photoSource(look.photo, MARK_SIZE.MENU_PHOTO),
          tinted: false,
        },
      };
    default:
      return {};
  }
}

function entryItem(entry: BarMenuEntry): NativeMenuItem {
  if (isMenuEntry(entry)) {
    if (entry.disabled === true)
      return {
        type: "action",
        label: entry.label,
        ...iconOf(entry.symbol),
        disabled: true,
        onPress: () => {},
      };

    return {
      type: "submenu",
      label: entry.label,
      ...iconOf(entry.symbol),
      items: menuItems(entry),
    };
  }

  const item: NativeStackHeaderItemMenuAction = {
    type: "action",
    label: entry.label,
    ...leadIcon(entry),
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
    ...leadIcon(choice),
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

export function nativeMenu(menu: BarMenu): NativeStackHeaderItemMenu {
  return {
    type: "menu",
    label: menu.label,
    accessibilityLabel: menu.label,
    ...iconOf(menu.symbol),
    disabled: menu.disabled === true,
    menu: { items: menuItems(menu) },
  };
}

function toolbarIcon(icon: NativeMenuItem["icon"]) {
  if (icon === undefined) return {};

  if (icon.type === "sfSymbol") return { icon: icon.name };

  if (icon.type === "image")
    return icon.tinted === false
      ? { icon: icon.source, iconRenderingMode: "original" as const }
      : { icon: icon.source };

  return {};
}

function toolbarItem(item: NativeMenuItem, at: number): ReactElement {
  const icon = toolbarIcon(item.icon);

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

export function stackBarMenu(
  menu: BarMenu,
  key?: string | undefined,
  tintColor?: string | undefined,
): ReactElement {
  const item = nativeMenu(menu);

  return (
    <Stack.Toolbar.Menu
      key={key}
      icon={glyphSymbol(menu.symbol)}
      {...(tintColor === undefined ? {} : { tintColor })}
      accessibilityLabel={item.label}
      disabled={item.disabled === true}
    >
      <Stack.Toolbar.Label>{item.label}</Stack.Toolbar.Label>
      {item.menu.items.map(toolbarItem)}
    </Stack.Toolbar.Menu>
  );
}

export function StackMenuBar({ menu }: { readonly menu: BarMenu }) {
  const steady = useSteady(menu);
  const item = useMemo(() => stackBarMenu(steady), [steady]);

  return <Stack.Toolbar placement="right">{item}</Stack.Toolbar>;
}

type Switcher = ComponentProps<typeof WorkspaceSwitcher>;

function workspaceIcon(workspace: SwitcherWorkspace, size: number) {
  if (workspace.menuPhoto !== undefined) return photoIcon(workspace.menuPhoto, size);

  if (workspace.menuPhotoComing === true) return {};

  return { icon: glyphSymbol(switcherLetterGlyph(workspace)) };
}

export function nativeSwitcher(switcher: Switcher, attention: string): ReactElement {
  const { workspaces, chosen, onChoose, actions, waitingElsewhere = false } = switcher;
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
    </Stack.Toolbar.Menu>
  );
}

export function nativeAccount(
  { label, onPress }: BarAccount,
  photo: MenuPhotoFile | undefined,
): ReactElement {
  return (
    <Stack.Toolbar.Button
      key={label}
      {...(photo === undefined ? {} : photoIcon(photo, MARK_SIZE.ROW_MARK))}
      accessibilityLabel={label}
      onPress={onPress}
    >
      <Stack.Toolbar.Label>{label}</Stack.Toolbar.Label>
      {photo === undefined ? <Stack.Toolbar.Icon {...glyphIcon(GLYPH.PERSON)} /> : null}
    </Stack.Toolbar.Button>
  );
}
