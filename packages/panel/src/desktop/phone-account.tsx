import type { AccountSnapshot } from "@repo/credentials/snapshot";
import { WORKSPACE_SWITCHER_WORDS, workspaceSharedWords } from "@repo/features/workspace-tile";
import type { Workspace } from "@repo/features/workspace-wire";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import {
  dropBelowStart,
  GAP,
  IconButton,
  LAYOUT_ELEMENT,
  NavItem,
  riseAbove,
  Stack,
  useMenu,
} from "@repo/ui";
import { LifeBuoyIcon, MessageSquareIcon, UserRoundIcon } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { runAppCommand } from "../app-commands.js";
import { useAdminDoor } from "../places/routed-doors.js";
import { ActionMenu } from "./action-menu.js";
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
}: {
  account: AccountSnapshot;
  onSettings: () => void;
}): React.JSX.Element {
  return (
    <IconButton icon={<AccountAvatar account={account} />} label="Settings" onClick={onSettings} />
  );
}

export function PhoneAccountRows({ account }: { account: AccountSnapshot }): React.JSX.Element {
  const help = useMenu(true);
  const helpItems = useHelpItems();
  const openProfile = useOpenProfile(account);

  return (
    <section className="settings-nav-group [.settings-nav-group+&]:mt-section-gap">
      <Stack as={LAYOUT_ELEMENT.UL} gap={GAP.ROW}>
        {openProfile === undefined ? null : (
          <li>
            <NavItem icon={<UserRoundIcon />} roving onClick={openProfile}>
              {ACCOUNT_WORDS.PROFILE}
            </NavItem>
          </li>
        )}
        <li>
          <NavItem
            icon={<MessageSquareIcon />}
            roving
            onClick={() => runAppCommand(APP_COMMAND.SEND_FEEDBACK)}
          >
            {ACCOUNT_WORDS.FEEDBACK}
          </NavItem>
        </li>
        <li>
          <NavItem icon={<LifeBuoyIcon />} roving menu={help.trigger(riseAbove)}>
            {ACCOUNT_WORDS.HELP}
          </NavItem>
        </li>
      </Stack>
      {help.drawn === undefined ? null : (
        <ActionMenu
          label={ACCOUNT_WORDS.HELP}
          menu={help.drawn}
          groups={[helpItems]}
          onClose={help.close}
        />
      )}
    </section>
  );
}
