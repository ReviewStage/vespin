import { managesWorkspace } from "@repo/features/workspace-role";
import { WORKSPACE_SWITCHER_WORDS, workspaceSharedWords } from "@repo/features/workspace-tile";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import type { ShortcutChord } from "@repo/settings/shortcuts";
import { ChevronDownIcon, dropBelowStart, NavItem, PlusIcon, useMenu } from "@repo/ui";
import { ShieldUserIcon, UserPlusIcon } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";

import type { ReactNode } from "react";
import { useInviteDialog } from "../settings/invite-dialog.js";
import { selectAdminAccess, useAppStateSlice } from "../use-app-state.js";
import { ActionMenu, type MenuAction } from "./action-menu.js";
import { useOpenNewWorkspace } from "./new-workspace.js";
import type { SidebarTasksControl } from "./sidebar-open.js";
import { useWorkspaceChords } from "./workspace-keys.js";
import { WorkspaceCard, WorkspaceHeadName, WorkspaceHeadNameSkeleton } from "./workspace-ref.js";
import { WorkspaceTile } from "./workspace-tile.js";

export interface AdminMenuDoor {
  readonly onOpen: () => void;
  readonly onPreload: () => void;
}

export interface WorkspaceMenuDoors {
  readonly chords: readonly ShortcutChord[];
  readonly onNewWorkspace: () => void;
  readonly admin?: AdminMenuDoor | undefined;
}

export function useWorkspaceMenuDoors(admin: AdminMenuDoor): WorkspaceMenuDoors {
  const isAdmin = useAppStateSlice(selectAdminAccess) === true;

  return {
    chords: useWorkspaceChords(),
    onNewWorkspace: useOpenNewWorkspace(),
    admin: isAdmin ? admin : undefined,
  };
}

export function workspaceMenuGroups(
  listed: Workspace,
  ordered: readonly Workspace[],
  tasks: SidebarTasksControl,
  doors: WorkspaceMenuDoors,
): MenuAction[][] {
  const first = tasks.workspaces[0]?.id;

  const choices = ordered.map(
    (workspace, index): MenuAction => ({
      label: workspace.name,
      key: workspace.id,
      replayMasked: true,
      icon: (
        <ReplayPrivate>
          <WorkspaceTile workspace={workspace} />
        </ReplayPrivate>
      ),
      detail: workspaceSharedWords(workspace.memberCount, workspace.id === first),
      card: <WorkspaceCard workspace={workspace} personal={workspace.id === first} />,
      checked: workspace.id === listed.id,
      chord: doors.chords[index],
      onSelect: () => {
        if (workspace.id !== listed.id) tasks.onChooseWorkspace(workspace.id);
      },
    }),
  );

  return [
    choices,
    [
      {
        label: WORKSPACE_SWITCHER_WORDS.NEW_WORKSPACE,
        icon: <PlusIcon />,
        onSelect: doors.onNewWorkspace,
      },
      ...adminItems(doors),
    ],
  ];
}

function adminItems(doors: WorkspaceMenuDoors): MenuAction[] {
  if (doors.admin === undefined) return [];

  return [
    {
      label: WORKSPACE_SWITCHER_WORDS.ADMIN,
      icon: <ShieldUserIcon />,
      onSelect: doors.admin.onOpen,
      onPoint: doors.admin.onPreload,
    },
  ];
}

function workspaceHeadGroups(
  doors: WorkspaceMenuDoors,
  onInvite: (() => void) | undefined,
): MenuAction[][] {
  const invite: MenuAction[] =
    onInvite === undefined
      ? []
      : [
          {
            label: WORKSPACE_SWITCHER_WORDS.INVITE_PEOPLE,
            icon: <UserPlusIcon />,
            onSelect: onInvite,
          },
        ];

  return [invite, adminItems(doors)].filter((group) => group.length > 0);
}

function HeadRow({ children }: { children: ReactNode }): React.JSX.Element {
  return <div className="sidebar-workspace flex flex-none items-center">{children}</div>;
}

function WorkspaceHead({
  tasks,
  listed,
  inSight,
  admin,
}: {
  tasks: SidebarTasksControl;
  listed: Workspace;
  inSight: boolean;
  admin: AdminMenuDoor;
}): React.JSX.Element {
  const menu = useMenu(tasks.shown && inSight);
  const doors = useWorkspaceMenuDoors(admin);
  const personal = tasks.workspaces[0]?.id === listed.id;

  const invite = useInviteDialog({
    workspaceId: listed.id,
    workspaceName: listed.name,
    owner: listed.role === WORKSPACE_ROLE.OWNER,
  });

  const groups = workspaceHeadGroups(doors, managesWorkspace(listed) ? invite.ask : undefined);

  if (groups.length === 0) {
    return (
      <HeadRow>
        <span className="flex min-w-0 flex-1 px-row-inset text-body-size leading-label">
          <WorkspaceHeadName workspace={listed} />
        </span>
      </HeadRow>
    );
  }

  return (
    <HeadRow>
      <NavItem
        aria-label={[
          `Workspace: ${listed.name}`,
          workspaceSharedWords(listed.memberCount, personal),
        ]
          .filter((part) => part !== undefined)
          .join(", ")}
        menu={menu.trigger(dropBelowStart)}
        mark={<ChevronDownIcon />}
      >
        <WorkspaceHeadName workspace={listed} />
      </NavItem>
      {menu.drawn === undefined ? null : (
        <ActionMenu
          label={WORKSPACE_SWITCHER_WORDS.HEAD_MENU}
          menu={menu.drawn}
          groups={groups}
          onClose={menu.close}
        />
      )}
      {invite.dialog}
    </HeadRow>
  );
}

export function WorkspaceSwitcher({
  tasks,
  inSight,
  admin,
}: {
  tasks: SidebarTasksControl;
  inSight: boolean;
  admin: AdminMenuDoor;
}): React.JSX.Element | null {
  const listed = tasks.workspace;

  if (listed === undefined) return null;

  return (
    <WorkspaceHead key={listed.id} tasks={tasks} listed={listed} inSight={inSight} admin={admin} />
  );
}

export function WorkspaceSwitcherSkeleton(): React.JSX.Element {
  return (
    <HeadRow>
      <NavItem disabled aria-label={WORKSPACE_SWITCHER_WORDS.UNREAD}>
        <WorkspaceHeadNameSkeleton />
      </NavItem>
    </HeadRow>
  );
}
