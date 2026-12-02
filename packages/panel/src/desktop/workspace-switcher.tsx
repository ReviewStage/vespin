import { managesWorkspace } from "@repo/features/workspace-role";
import { WORKSPACE_SWITCHER_WORDS, workspaceSharedWords } from "@repo/features/workspace-tile";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { SETTINGS_VIEW, type SettingsLink } from "@repo/settings/settings-views";
import type { ShortcutChord } from "@repo/settings/shortcuts";
import { ChevronDownIcon, dropBelowStart, GearIcon, NavItem, PlusIcon, useMenu } from "@repo/ui";
import { ShieldUserIcon, UserPlusIcon } from "@repo/ui/icons";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useOpenSettings } from "../open-settings.js";
import { useInviteDialog } from "../settings/invite-dialog.js";
import { appStateQuery, selectAdminAccess } from "../use-app-state.js";
import { ActionMenu, type MenuAction } from "./action-menu.js";
import { NewTaskButton } from "./new-task-button.js";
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
  readonly onOpenSettings: (link: SettingsLink) => void;
  readonly admin?: AdminMenuDoor | undefined;
}

export function useWorkspaceMenuDoors(admin: AdminMenuDoor): WorkspaceMenuDoors {
  const isAdmin = useQuery({ ...appStateQuery, select: selectAdminAccess }).data === true;

  return {
    chords: useWorkspaceChords(),
    onNewWorkspace: useOpenNewWorkspace(),
    onOpenSettings: useOpenSettings(),
    admin: isAdmin ? admin : undefined,
  };
}

export function workspaceMenuGroups(
  listed: Workspace,
  tasks: SidebarTasksControl,
  doors: WorkspaceMenuDoors,
): MenuAction[][] {
  const first = tasks.workspaces[0]?.id;

  const choices = tasks.workspaces.map(
    (workspace, index): MenuAction => ({
      label: workspace.name,
      key: workspace.id,
      replayMasked: true,
      icon: (
        <ReplayMask>
          <WorkspaceTile workspace={workspace} />
        </ReplayMask>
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
      {
        label: WORKSPACE_SWITCHER_WORDS.WORKSPACE_SETTINGS,
        icon: <GearIcon />,
        onSelect: () => doors.onOpenSettings(settingsLink(listed)),
      },
      ...adminItems(doors),
    ],
  ];
}

function settingsLink(workspace: Workspace): SettingsLink {
  return { page: SETTINGS_VIEW.WORKSPACE, workspaceId: workspace.id };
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
  listed: Workspace,
  personal: boolean,
  doors: WorkspaceMenuDoors,
  onInvite: (() => void) | undefined,
): MenuAction[][] {
  const settings = () => doors.onOpenSettings(settingsLink(listed));

  const self: MenuAction = {
    label: listed.name,
    key: listed.id,
    replayMasked: true,
    icon: (
      <ReplayMask>
        <WorkspaceTile workspace={listed} />
      </ReplayMask>
    ),
    detail: workspaceSharedWords(listed.memberCount, personal),
    onSelect: settings,
  };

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

  const admin = adminItems(doors);

  return [
    [self],
    [
      ...invite,
      {
        label: WORKSPACE_SWITCHER_WORDS.WORKSPACE_SETTINGS,
        icon: <GearIcon />,
        onSelect: settings,
      },
    ],
    ...(admin.length === 0 ? [] : [admin]),
  ];
}

export interface WorkspaceRowNewTask {
  readonly onOpen: () => void;
}

function HeadRow({ children }: { children: ReactNode }): React.JSX.Element {
  return <div className="sidebar-workspace flex flex-none items-center">{children}</div>;
}

function WorkspaceHead({
  tasks,
  listed,
  inSight,
  newTask,
  admin,
}: {
  tasks: SidebarTasksControl;
  listed: Workspace;
  inSight: boolean;
  newTask: WorkspaceRowNewTask;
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
      <NewTaskButton tasks={tasks} onNewTask={newTask.onOpen} />
      {menu.drawn === undefined ? null : (
        <ActionMenu
          label={WORKSPACE_SWITCHER_WORDS.HEAD_MENU}
          replayUnmasked
          menu={menu.drawn}
          groups={workspaceHeadGroups(
            listed,
            personal,
            doors,
            managesWorkspace(listed) ? invite.ask : undefined,
          )}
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
  newTask,
  admin,
}: {
  tasks: SidebarTasksControl;
  inSight: boolean;
  newTask: WorkspaceRowNewTask;
  admin: AdminMenuDoor;
}): React.JSX.Element | null {
  const listed = tasks.workspace;

  if (listed === undefined) return null;

  return (
    <WorkspaceHead
      key={listed.id}
      tasks={tasks}
      listed={listed}
      inSight={inSight}
      newTask={newTask}
      admin={admin}
    />
  );
}

export function WorkspaceSwitcherSkeleton({
  tasks,
  newTask,
}: {
  tasks: SidebarTasksControl;
  newTask: WorkspaceRowNewTask;
}): React.JSX.Element {
  return (
    <HeadRow>
      <NavItem disabled aria-label={WORKSPACE_SWITCHER_WORDS.UNREAD}>
        <WorkspaceHeadNameSkeleton />
      </NavItem>
      <NewTaskButton tasks={tasks} onNewTask={newTask.onOpen} />
    </HeadRow>
  );
}
