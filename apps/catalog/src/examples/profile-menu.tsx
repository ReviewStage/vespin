import { APP_COMMAND, APP_SHORTCUTS } from "@repo/settings/shortcuts";
import {
  AVATAR_SIZE,
  Avatar,
  Button,
  dropBelowStart,
  ProfileMenu,
  type ProfileMenuItem,
  ProfileMenuPopover,
  Shortcut,
  useMenu,
} from "@repo/ui";
import { KeyboardIcon, UserIcon } from "@repo/ui/icons";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const ignore = () => undefined;

const ITEMS: readonly ProfileMenuItem[] = [
  { id: "profile", label: "Your profile", icon: <UserIcon />, onSelect: ignore },
  {
    id: "shortcuts",
    label: "Keyboard shortcuts",
    icon: <KeyboardIcon />,
    hint: <Shortcut chord={APP_SHORTCUTS[APP_COMMAND.KEYBOARD_SHORTCUTS].chord} />,
    onSelect: ignore,
  },
  {
    id: "long",
    label: "Switch to the Analytical Engine Society of Greater London",
    icon: <UserIcon />,
    onSelect: ignore,
  },
];

const ADA = {
  name: "Ada Lovelace",
  email: "ada.lovelace@analytical-engine.example",
  avatar: <Avatar id="ada" name="Ada Lovelace" size={AVATAR_SIZE.IDENTITY} decorative />,
  items: ITEMS,
} as const;

function ProfileMenus(): React.JSX.Element {
  const menu = useMenu(true);

  return (
    <CatalogSection id="profile-menu-card" title="Account card">
      <ProfileMenu {...ADA} />
      <Button {...menu.trigger(dropBelowStart)}>Account</Button>
      {menu.drawn && <ProfileMenuPopover {...ADA} menu={menu.drawn} onClose={menu.close} />}
    </CatalogSection>
  );
}

export const PROFILE_MENU_EXAMPLE: Example = {
  id: "profile-menu",
  title: "Profile menu",
  Render: ProfileMenus,
};
