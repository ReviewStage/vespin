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

/**
 * workspace-switcher.tsx -- the sidebar's head: the listed workspace's name and the menu of what can be done in it, and New task at the row's end; and a phone's menu of every workspace.
 *
 * A workspace is a team's shared tasks, the first one made for the account
 * among them, and the sidebar lists one at a time. On a wide window the
 * column of tiles down its left edge is the switcher (`window-frame.tsx`):
 * one tile to a workspace, the listed one ringed, a dot on another where a
 * thread waits, ⌃1–9 in each tile's hint, and + under them for New
 * workspace. So the head beside it is Slack's: one control's row, standing
 * on the line the agents' tabs beside it stand on (`shell.css`), holding the
 * listed workspace's name alone, with no tile, since the ringed tile beside
 * it already shows it, and no dot, since what waits in another workspace is
 * that workspace's tile's to say. Who shares it, "5 members", or "Personal
 * workspace" for the account's own first workspace while no one else is in
 * it, is what a reader hears after its name. A press drops the menu of that
 * workspace alone from its left edge: its row, by its tile with who shares it
 * under its name, which opens Settings on its page as Workspace settings
 * does; Invite people, for an owner or an admin, which opens the card
 * Members' Invite opens (`invite-dialog.tsx`); Workspace settings; and for
 * an admin of the app alone, Admin, which opens the window's Admin place
 * (`desktop-admin.tsx`) in the task's place, its chunk read as the pointer
 * comes onto it. Nothing else stands in the menu. New task's glyph closes
 * the row, the head keeping the rest of it, so its fill stops short of the
 * glyph and a long name fades out before it (`new-task-button.tsx`). The
 * head stands whenever an account is signed in and its workspaces are read.
 * While a signed-in account's workspaces are still out, or their read did
 * not land, the head stands as its own skeleton, a bone for the name with
 * New task beside it, rather than naming the app as though it were the
 * workspace; the failure itself is said once, under My tasks, whose one
 * refresh reads both again. Signed out, the sidebar's head is the app's.
 *
 * A phone draws no column of tiles, so its menu (`phone-account.tsx`) is
 * still the switcher: every workspace by its tile with who shares it under
 * its name, the listed one checked, and its card hung beside it while the
 * pointer rests on it;
 * then New workspace, Workspace settings, and Admin for an admin
 * (`workspaceMenuGroups`).
 */

/** What Admin's item opens, and reads ahead of a press as the pointer comes onto it. */
export interface AdminMenuDoor {
  readonly onOpen: () => void;
  readonly onPreload: () => void;
}

/** What the menus' items open: New workspace's cards, Settings, and for an admin, Admin; and the chords the workspaces are reached by. */
export interface WorkspaceMenuDoors {
  /** The chords that switch to the workspaces, in the menu's order, each printed at its row's end: ⌃1 through ⌃9 where the window answers them (`workspace-keys.ts`), none elsewhere. */
  readonly chords: readonly ShortcutChord[];
  readonly onNewWorkspace: () => void;
  readonly onOpenSettings: (link: SettingsLink) => void;
  /** Admin's door, for an admin alone; none offers no Admin item. */
  readonly admin?: AdminMenuDoor | undefined;
}

/** The window's doors the menus' items open, read where a menu is drawn, Admin's handed in and kept for an admin alone. */
export function useWorkspaceMenuDoors(admin: AdminMenuDoor): WorkspaceMenuDoors {
  const isAdmin = useQuery({ ...appStateQuery, select: selectAdminAccess }).data === true;

  return {
    chords: useWorkspaceChords(),
    onNewWorkspace: useOpenNewWorkspace(),
    onOpenSettings: useOpenSettings(),
    admin: isAdmin ? admin : undefined,
  };
}

/** A phone's menu's items: every workspace by its tile, with who shares it under its name, in the workspaces' order, the listed one checked, and the chord that switches to it at its end; then New workspace, Workspace settings, which opens Settings on the listed workspace's page, and Admin where its door is given. */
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
      // Note that choosing the workspace listed already, by a press or its chord, does nothing, as ⌃ and its number does outside the menu, so it never asks to leave a page holding unsaved work for no move.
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

/** Workspace settings, which opens Settings on `workspace`'s page. */
function settingsLink(workspace: Workspace): SettingsLink {
  return { page: SETTINGS_VIEW.WORKSPACE, workspaceId: workspace.id };
}

/** Admin's item, where its door is given; none otherwise. */
function adminItems(doors: WorkspaceMenuDoors): MenuAction[] {
  if (doors.admin === undefined) return [];

  return [
    {
      label: WORKSPACE_SWITCHER_WORDS.ADMIN,
      icon: <ShieldUserIcon />,
      onSelect: doors.admin.onOpen,
      // The pointer on the item is the way to the place, so its chunk, charts and all, is read now rather than at the press.
      onPoint: doors.admin.onPreload,
    },
  ];
}

/** The head's menu's items: the listed workspace's row, by its tile with who shares it under its name, opening its settings; Invite people where `onInvite` is given; Workspace settings; and Admin where its door is given. */
export function workspaceHeadGroups(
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

/** What New task's glyph at the row's end is drawn with and opens. */
export interface WorkspaceRowNewTask {
  /** Whether Home's composer is in sight, New task's words standing there. */
  readonly home: boolean;
  readonly onOpen: () => void;
}

/** The sidebar head's row: the switcher, then New task at its end. */
function HeadRow({ children }: { children: ReactNode }): React.JSX.Element {
  return <div className="sidebar-workspace flex flex-none items-center">{children}</div>;
}

/** The head's row for the listed workspace: its name opening its menu, the Invite card that menu opens, and New task. */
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
        // The name a reader hears says who shares it too, since the label stands for the button's text.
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
      <NewTaskButton tasks={tasks} home={newTask.home} onNewTask={newTask.onOpen} />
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

/** The sidebar's head while an account is signed in and its workspaces are read. */
export function WorkspaceSwitcher({
  tasks,
  inSight,
  newTask,
  admin,
}: {
  tasks: SidebarTasksControl;
  /** Whether the sidebar is in sight, so the menu closes with it folding away. */
  inSight: boolean;
  newTask: WorkspaceRowNewTask;
  admin: AdminMenuDoor;
}): React.JSX.Element | null {
  const listed = tasks.workspace;

  if (listed === undefined) return null;

  return (
    <WorkspaceHead
      // A workspace switched to is a new head, so a menu or an Invite card opened on the last one goes with it.
      key={listed.id}
      tasks={tasks}
      listed={listed}
      inSight={inSight}
      newTask={newTask}
      admin={admin}
    />
  );
}

/**
 * The sidebar's head while a signed-in account's workspaces are not read,
 * still out or failed: the head's row with its name as a bone, pressing
 * nothing, and New task at its end as the loaded head has it.
 */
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
      <NewTaskButton tasks={tasks} home={newTask.home} onNewTask={newTask.onOpen} />
    </HeadRow>
  );
}
