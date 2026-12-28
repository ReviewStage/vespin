import type { AccountSnapshot } from "@repo/credentials/snapshot";
import { WORKSPACE_SWITCHER_WORDS, workspaceSharedWords } from "@repo/features/workspace-tile";
import type { Workspace } from "@repo/features/workspace-wire";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import {
  dropBelowStart,
  IconButton,
  riseAbove,
  SETTINGS_ROW_DENSITY,
  SettingsLinkRow,
  SettingsRowMark,
  SettingsSection,
  useMenu,
} from "@repo/ui";
import { LifeBuoyIcon, MessageSquareIcon, UserRoundIcon } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { runAppCommand } from "../app-commands.js";
import { useAdminDoor } from "../places/routed-doors.js";
import { ActionMenu } from "./action-menu.js";
import { usePlacePreload } from "./place-preload.js";
import { ACCOUNT_WORDS, AccountAvatar, useHelpItems, useOpenProfile } from "./sidebar-foot.js";
import type { SidebarTasksControl } from "./sidebar-open.js";
import { useWorkspaceOrder } from "./workspace-order.js";
import { useWorkspaceMenuDoors, workspaceMenuGroups } from "./workspace-switcher.js";
import { TILE_SIZE, WorkspaceTile } from "./workspace-tile.js";

function PhoneWorkspaceMenu({
  tasks,
  listed,
}: {
  tasks: SidebarTasksControl;
  listed: Workspace;
}): React.JSX.Element {
  const menu = useMenu(tasks.shown);
  const admin = useAdminDoor(tasks);
  const doors = useWorkspaceMenuDoors({ onOpen: () => admin.open(), onPreload: admin.preload });
  const ordered = useWorkspaceOrder(tasks.workspaces).workspaces;

  const label = [
    `Workspace: ${listed.name}`,
    workspaceSharedWords(listed.memberCount, tasks.workspaces[0]?.id === listed.id),
  ]
    .filter((part) => part !== undefined)
    .join(", ");

  return (
    <>
      <IconButton
        icon={
          <ReplayPrivate>
            <WorkspaceTile workspace={listed} size={TILE_SIZE.BAR} />
          </ReplayPrivate>
        }
        label={label}
        {...menu.trigger(dropBelowStart)}
      />
      {menu.drawn === undefined ? null : (
        <ActionMenu
          label={WORKSPACE_SWITCHER_WORDS.MENU}
          menu={menu.drawn}
          groups={workspaceMenuGroups(listed, ordered, tasks, doors)}
          onClose={menu.close}
        />
      )}
    </>
  );
}

export function PhoneWorkspace({
  tasks,
}: {
  tasks: SidebarTasksControl;
}): React.JSX.Element | null {
  const listed = tasks.workspace;

  return listed === undefined ? null : <PhoneWorkspaceMenu tasks={tasks} listed={listed} />;
}

export function PhoneAccount({
  account,
  onSettings,
  onPreload,
}: {
  account: AccountSnapshot;
  onSettings: () => void;
  onPreload: () => void;
}): React.JSX.Element {
  usePlacePreload(onPreload);

  return (
    <IconButton icon={<AccountAvatar account={account} />} label="Settings" onClick={onSettings} />
  );
}

export function PhoneAccountRows({ account }: { account: AccountSnapshot }): React.JSX.Element {
  const help = useMenu(true);
  const helpItems = useHelpItems();
  const openProfile = useOpenProfile(account);

  const row = (icon: React.JSX.Element, label: string) => ({
    density: SETTINGS_ROW_DENSITY.LIST,
    leading: <SettingsRowMark>{icon}</SettingsRowMark>,
    label,
  });

  return (
    <>
      <SettingsSection>
        {openProfile === undefined ? null : (
          <SettingsLinkRow
            {...row(<UserRoundIcon />, ACCOUNT_WORDS.PROFILE)}
            onOpen={openProfile}
            press={{ roving: true }}
          />
        )}
        <SettingsLinkRow
          {...row(<MessageSquareIcon />, ACCOUNT_WORDS.FEEDBACK)}
          onOpen={() => runAppCommand(APP_COMMAND.SEND_FEEDBACK)}
          press={{ roving: true }}
        />
        <SettingsLinkRow
          {...row(<LifeBuoyIcon />, ACCOUNT_WORDS.HELP)}
          press={{ roving: true, ...help.trigger(riseAbove) }}
        />
      </SettingsSection>
      {help.drawn === undefined ? null : (
        <ActionMenu
          label={ACCOUNT_WORDS.HELP}
          menu={help.drawn}
          groups={[helpItems]}
          onClose={help.close}
        />
      )}
    </>
  );
}
