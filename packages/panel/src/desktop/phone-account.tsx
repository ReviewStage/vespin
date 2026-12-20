import { ACCOUNT_STATUS, type AccountSnapshot } from "@repo/credentials/snapshot";
import { WORKSPACE_SWITCHER_WORDS, workspaceSharedWords } from "@repo/features/workspace-tile";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import { dropBelowStart, IconButton, useMenu } from "@repo/ui";
import { MessageSquareIcon } from "@repo/ui/icons";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { ACTOR_SIZE } from "../actor-ref.js";
import { runAppCommand } from "../app-commands.js";
import { useAdminDoor } from "../places/routed-doors.js";
import { ActionMenu, type MenuEntry } from "./action-menu.js";
import { AccountAvatar, useAccountMenuGroups } from "./sidebar-foot.js";
import type { SidebarTasksControl } from "./sidebar-open.js";
import { useWorkspaceOrder } from "./workspace-order.js";
import { useWorkspaceMenuDoors, workspaceMenuGroups } from "./workspace-switcher.js";
import { TILE_SIZE, WorkspaceTile } from "./workspace-tile.js";

export function PhoneAccount({
  tasks,
  account,
  onSettings,
  onSignOut,
}: {
  tasks: SidebarTasksControl;
  account: AccountSnapshot;
  onSettings: (() => void) | undefined;
  onSignOut: () => Promise<void>;
}): React.JSX.Element {
  const menu = useMenu(tasks.shown);
  const accountGroups = useAccountMenuGroups(account, onSignOut);
  const admin = useAdminDoor(tasks);
  const doors = useWorkspaceMenuDoors({ onOpen: () => admin.open(), onPreload: admin.preload });
  const listed = tasks.workspace;
  const ordered = useWorkspaceOrder(tasks.workspaces).workspaces;

  const workspaceGroups =
    listed === undefined ? [] : workspaceMenuGroups(listed, ordered, tasks, doors);

  const signedIn = account.status === ACCOUNT_STATUS.SIGNED_IN ? account : undefined;

  const accountGroup: MenuEntry[] = [
    ...(onSettings === undefined
      ? []
      : [
          {
            label: "Settings",
            icon: <AccountAvatar account={account} size={ACTOR_SIZE.INLINE} />,
            detail: signedIn?.email,
            detailMasked: true,
            onSelect: onSettings,
          },
        ]),
    {
      label: "Send feedback",
      icon: <MessageSquareIcon />,
      onSelect: () => runAppCommand(APP_COMMAND.SEND_FEEDBACK),
    },
  ];

  const label =
    listed === undefined
      ? "Account"
      : [
          `Workspace: ${listed.name}`,
          workspaceSharedWords(listed.memberCount, tasks.workspaces[0]?.id === listed.id),
        ]
          .filter((part) => part !== undefined)
          .join(", ");

  return (
    <>
      <IconButton
        icon={
          listed === undefined ? (
            <AccountAvatar account={account} />
          ) : (
            <ReplayMask>
              <WorkspaceTile workspace={listed} size={TILE_SIZE.BAR} />
            </ReplayMask>
          )
        }
        label={label}
        {...menu.trigger(dropBelowStart)}
      />
      {menu.drawn === undefined ? null : (
        <ActionMenu
          label={WORKSPACE_SWITCHER_WORDS.MENU}
          replayUnmasked
          menu={menu.drawn}
          groups={[...workspaceGroups, accountGroup, ...accountGroups]}
          onClose={menu.close}
        />
      )}
    </>
  );
}
