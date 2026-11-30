import {
  WORKSPACE_SWITCHER_WORDS,
  waitingInOthers,
  waitingWords,
  workspaceSharedWords,
} from "@repo/features/workspace-tile";
import type { Workspace } from "@repo/features/workspace-wire";
import { SETTINGS_VIEW, type SettingsLink } from "@repo/settings/settings-views";
import type { ShortcutChord } from "@repo/settings/shortcuts";
import {
  ChevronDownIcon,
  CORNER_DOT_PLACE,
  CORNER_DOT_TONE,
  CornerDot,
  dropBelowStart,
  GearIcon,
  NavItem,
  PlusIcon,
  useMenu,
} from "@repo/ui";
import { ShieldUserIcon } from "@repo/ui/icons";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useOpenSettings } from "../open-settings.js";
import { appStateQuery, selectAdminAccess } from "../use-app-state.js";
import { ActionMenu, type MenuAction } from "./action-menu.js";
import { NewTaskButton } from "./new-task-button.js";
import { useOpenNewWorkspace } from "./new-workspace.js";
import { useWorkspacesWaiting } from "./places-waiting.js";
import type { SidebarTasksControl } from "./sidebar-open.js";
import { useWorkspaceChords } from "./workspace-keys.js";
import {
  WORKSPACE_REF_SIZE,
  WorkspaceCard,
  WorkspaceRef,
  WorkspaceRefSkeleton,
} from "./workspace-ref.js";
import { WorkspaceTile } from "./workspace-tile.js";

/**
 * workspace-switcher.tsx -- the sidebar's head: the workspace listed, by its tile and name and who shares it, the menu that lists another, and New task at the row's end.
 *
 * A workspace is a team's shared tasks, the first one made for the account
 * among them, and the sidebar lists one at a time. Its head stands at the
 * sidebar's top left, where Slack, Linear, and Vercel name the scope
 * everything under it belongs to: one control's row, standing on the line
 * the agents' tabs beside it stand on, its middle where theirs is
 * (`shell.css`), holding the workspace's tile and its name alone, as
 * Linear's and Slack's do. Who shares it, "5 members", or "Personal
 * workspace" for the account's own first workspace while no one else is in
 * it (`automations-page.tsx` reads the first listed as the account's own
 * too), is what a reader hears after its name and what its menu's row says,
 * since beside the name on one control's row it would be cut short. Each
 * other workspace's row wears the attention dot on its tile while a thread
 * waits on the reader there, saying no count, and the head's tile wears it
 * while any does, heard as waiting in another workspace (`waitingInOthers`), since
 * the Dock counts every workspace's threads and the sidebar the listed
 * one's alone. A press
 * drops the menu of every workspace the account is a member of from its left
 * edge, each by its tile with who shares it under its name, the listed one
 * checked and the workspace's card hung beside it while the pointer rests on it, then New workspace, which
 * opens its cards over the window (`new-workspace-steps.tsx`), and Workspace settings, which
 * opens Settings on the listed workspace's page, where its members and its
 * GitHub are managed, and for an admin alone, Admin, which opens the
 * window's Admin place (`desktop-admin.tsx`) in the task's place, its chunk
 * read as the pointer comes onto it; a non-admin is offered nothing in its
 * place, and the service's own gate decides every read the place makes.
 * Nothing else stands in the menu. New task's glyph closes the row, the
 * switcher keeping the rest of it, so its fill stops short of the glyph and
 * a long name fades out before it (`new-task-button.tsx`). The head stands
 * whenever an account is signed in and its workspaces are read, its first
 * workspace alone included, because its menu is where a workspace is made.
 * While a signed-in account's workspaces are still out, or their read did
 * not land, the head stands as its own skeleton, the tile and a bone for the
 * name with New task beside them, rather than naming the app as though it
 * were the workspace; the failure itself is said once, under My tasks, whose
 * one refresh reads both again. Signed out, the sidebar's head is the app's.
 */

/** What Admin's item opens, and reads ahead of a press as the pointer comes onto it. */
export interface AdminMenuDoor {
  readonly onOpen: () => void;
  readonly onPreload: () => void;
}

/** What the menu's last items open: New workspace's cards, Settings, and for an admin, Admin; and the chords its workspaces are reached by. */
export interface WorkspaceMenuDoors {
  /** The chords that switch to the workspaces, in the menu's order, each printed at its row's end: ⌃1 through ⌃9 where the window answers them (`workspace-keys.ts`), none elsewhere. */
  readonly chords: readonly ShortcutChord[];
  readonly onNewWorkspace: () => void;
  readonly onOpenSettings: (link: SettingsLink) => void;
  /** Admin's door, for an admin alone; none offers no Admin item. */
  readonly admin?: AdminMenuDoor | undefined;
}

/** The window's doors the menu's last items open, read where the menu is drawn, Admin's handed in and kept for an admin alone. */
export function useWorkspaceMenuDoors(admin: AdminMenuDoor): WorkspaceMenuDoors {
  const isAdmin = useQuery({ ...appStateQuery, select: selectAdminAccess }).data === true;

  return {
    chords: useWorkspaceChords(),
    onNewWorkspace: useOpenNewWorkspace(),
    onOpenSettings: useOpenSettings(),
    admin: isAdmin ? admin : undefined,
  };
}

/** The menu's items: every workspace by its tile, wearing the attention dot while `waiting` counts a thread there, which a reader hears as "3 waiting", with who shares it under its name, in the workspaces' order, the listed one checked, and the chord that switches to it at its end; then New workspace, Workspace settings, which opens Settings on the listed workspace's page, and Admin where its door is given. */
export function workspaceMenuGroups(
  listed: Workspace,
  tasks: SidebarTasksControl,
  doors: WorkspaceMenuDoors,
  waiting: readonly number[] = [],
): MenuAction[][] {
  const first = tasks.workspaces[0]?.id;

  const choices = tasks.workspaces.map((workspace, index): MenuAction => {
    const count = waiting[index] ?? 0;

    return {
      label: workspace.name,
      key: workspace.id,
      replayMasked: true,
      icon: (
        <ReplayMask>
          <CornerDot
            shown={count > 0}
            tone={CORNER_DOT_TONE.ATTENTION}
            place={CORNER_DOT_PLACE.CUTOUT}
          >
            <WorkspaceTile workspace={workspace} />
          </CornerDot>
        </ReplayMask>
      ),
      detail: workspaceSharedWords(workspace.memberCount, workspace.id === first),
      // The dot is hidden from a reader, so the row says how many threads wait there in words.
      markWords: count > 0 ? waitingWords(count) : undefined,
      card: <WorkspaceCard workspace={workspace} personal={workspace.id === first} />,
      checked: workspace.id === listed.id,
      chord: doors.chords[index],
      // Note that choosing the workspace listed already, by a press or its chord, does nothing, as ⌃ and its number does outside the menu, so it never asks to leave a page holding unsaved work for no move.
      onSelect: () => {
        if (workspace.id !== listed.id) tasks.onChooseWorkspace(workspace.id);
      },
    };
  });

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
        onSelect: () =>
          doors.onOpenSettings({ page: SETTINGS_VIEW.WORKSPACE, workspaceId: listed.id }),
      },
      ...(doors.admin === undefined
        ? []
        : [
            {
              label: WORKSPACE_SWITCHER_WORDS.ADMIN,
              icon: <ShieldUserIcon />,
              onSelect: doors.admin.onOpen,
              // The pointer on the item is the way to the place, so its chunk, charts and all, is read now rather than at the press.
              onPoint: doors.admin.onPreload,
            },
          ]),
    ],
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
  const menu = useMenu(tasks.shown && inSight);
  const doors = useWorkspaceMenuDoors(admin);
  const totals = useWorkspacesWaiting(tasks);
  const listed = tasks.workspace;

  if (listed === undefined) return null;
  const personal = tasks.workspaces[0]?.id === listed.id;

  const waiting = waitingInOthers(
    tasks.workspaces.map((workspace) => workspace.id),
    listed.id,
    (id) => totals.get(id) ?? 0,
  );

  return (
    <HeadRow>
      <NavItem
        // The name a reader hears says who shares it too, since the label stands for the button's text.
        aria-label={[
          `Workspace: ${listed.name}`,
          workspaceSharedWords(listed.memberCount, personal),
          waiting.elsewhere ? WORKSPACE_SWITCHER_WORDS.WAITING_ELSEWHERE : undefined,
        ]
          .filter((part) => part !== undefined)
          .join(", ")}
        menu={menu.trigger(dropBelowStart)}
        mark={<ChevronDownIcon />}
      >
        <WorkspaceRef
          workspace={listed}
          size={WORKSPACE_REF_SIZE.HEAD}
          marked={waiting.elsewhere}
        />
      </NavItem>
      <NewTaskButton tasks={tasks} home={newTask.home} onNewTask={newTask.onOpen} />
      {menu.drawn === undefined ? null : (
        <ActionMenu
          label={WORKSPACE_SWITCHER_WORDS.MENU}
          replayUnmasked
          menu={menu.drawn}
          groups={workspaceMenuGroups(listed, tasks, doors, waiting.counts)}
          onClose={menu.close}
        />
      )}
    </HeadRow>
  );
}

/**
 * The sidebar's head while a signed-in account's workspaces are not read,
 * still out or failed: the switcher's row with its tile and name as blocks,
 * pressing nothing, and New task at its end as the loaded head has it.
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
        <WorkspaceRefSkeleton />
      </NavItem>
      <NewTaskButton tasks={tasks} home={newTask.home} onNewTask={newTask.onOpen} />
    </HeadRow>
  );
}
