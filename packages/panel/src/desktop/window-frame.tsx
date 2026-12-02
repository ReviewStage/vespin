import {
  WORKSPACE_SWITCHER_WORDS,
  workspaceSharedWords,
  workspaceTileWords,
} from "@repo/features/workspace-tile";
import { APP_COMMAND, APP_SHORTCUTS } from "@repo/settings/shortcuts";
import {
  CORNER_DOT_PLACE,
  CORNER_DOT_TONE,
  CornerDot,
  PlusIcon,
  Shortcut,
  TileColumn,
  TileColumnAction,
  TitleSearch,
  Tooltip,
  WorkspaceTilePress,
} from "@repo/ui";
import { ReplayMask, ReplayUnmask } from "@repo/ui/session-replay-marks";
import type { PointerEventHandler, ReactNode } from "react";
import { runAppCommand } from "../app-commands.js";
import type { NavigationHistory } from "../places/window-history.js";
import { SHELL_ROOM } from "../shell-room.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { HistoryButtons } from "./desktop-sidebar.js";
import { useOpenNewWorkspace } from "./new-workspace.js";
import { useWorkspacesWaiting } from "./places-waiting.js";
import { useWorkspaceChords } from "./workspace-keys.js";
import { TILE_SIZE, WorkspaceTile } from "./workspace-tile.js";

/**
 * window-frame.tsx -- the frame a wide room's window stands its one panel
 * on, as a chat app does: a title bar across the window's top and a column
 * of the workspaces down its left edge, round the sidebar and the work,
 * which stand side by side as one rounded panel (shell.css's frame).
 *
 * The title bar holds what belongs to the window rather than a column: the
 * sidebar's toggle just past the traffic lights (the shell's `lead`), Back
 * and Forward flush against the search's start, and the search centered on
 * the window, which opens the command palette (⌘K). The column is the
 * window's workspace switcher, as a chat app's is: one tile to a workspace,
 * the one listed ringed and a dot on another where a thread waits, which its
 * tile is heard saying ("Relay, 2 waiting"), and a press lists that workspace, as ⌃1–9 do, each tile's hint naming the
 * workspace and its chord where the window answers one (`workspace-keys.ts`).
 * Under the tiles stands +, which opens New workspace's cards
 * (`new-workspace-steps.tsx`). The sidebar's head beside it names the listed
 * workspace alone and holds that workspace's own menu
 * (`workspace-switcher.tsx`). A narrow room draws neither: a phone and a window
 * zoomed down to one pane keep their own bars (`desktop-shell.tsx`).
 */

/** The search's words: what it searches, the listed workspace by name where one is listed. */
function searchWords(name: string | undefined): ReactNode {
  return name === undefined ? "Search" : <ReplayMask>{`Search ${name}`}</ReplayMask>;
}

/** The title bar; see the module's head. */
export function WindowTitleBar({
  lead,
  history,
  workspaceName,
  onPointerLeave,
}: {
  /** What stands at the bar's start: the sidebar's toggle, and while the sidebar is folded, New task and the offline mark. */
  lead: ReactNode;
  history: NavigationHistory;
  workspaceName: string | undefined;
  /** The pointer leaving the bar, which puts a peeking sidebar away unless it left for the sidebar or the frame (`desktop-shell.tsx`). */
  onPointerLeave: PointerEventHandler<HTMLElement>;
}): React.JSX.Element {
  return (
    <header className="window-title-bar" onPointerLeave={onPointerLeave}>
      <div className="window-title-bar-start">
        {lead}
        <HistoryButtons history={history} room={SHELL_ROOM.WIDE} />
      </div>
      <ReplayUnmask>
        <TitleSearch
          shortcut={<Shortcut chord={APP_SHORTCUTS[APP_COMMAND.COMMAND_PALETTE].chord} />}
          onPress={() => runAppCommand(APP_COMMAND.COMMAND_PALETTE)}
        >
          {searchWords(workspaceName)}
        </TitleSearch>
      </ReplayUnmask>
    </header>
  );
}

/** The column of the workspaces' tiles; see the module's head. */
export function WorkspaceColumn({
  tasks,
  onPointerLeave,
}: {
  tasks: TasksControl;
  /** The pointer leaving the column, as the title bar's. */
  onPointerLeave: PointerEventHandler<HTMLElement>;
}): React.JSX.Element {
  const listed = tasks.workspace?.id;
  const waiting = useWorkspacesWaiting(tasks);
  const chords = useWorkspaceChords();
  const onNewWorkspace = useOpenNewWorkspace();
  const first = tasks.workspaces[0]?.id;

  return (
    <div className="window-workspaces" onPointerLeave={onPointerLeave}>
      <TileColumn label="Workspaces">
        {tasks.workspaces.map((workspace, index) => {
          const shared = workspaceSharedWords(workspace.memberCount, workspace.id === first);
          // The listed workspace's own Inbox counts what waits there, so only another's tile is marked.
          const count = workspace.id === listed ? 0 : (waiting.get(workspace.id) ?? 0);

          return (
            <Tooltip key={workspace.id} label={workspace.name} chord={chords[index]}>
              <WorkspaceTilePress
                label={workspaceTileWords(workspace.name, shared, count)}
                current={workspace.id === listed}
                onPress={() => {
                  // Note that pressing the workspace listed already does nothing, as its menu row does, so it never asks to leave unsaved work for no move.
                  if (workspace.id !== listed) tasks.onChooseWorkspace(workspace.id);
                }}
              >
                <ReplayMask>
                  <CornerDot
                    shown={count > 0}
                    tone={CORNER_DOT_TONE.ATTENTION}
                    place={CORNER_DOT_PLACE.CUTOUT}
                  >
                    <WorkspaceTile workspace={workspace} size={TILE_SIZE.HEAD} />
                  </CornerDot>
                </ReplayMask>
              </WorkspaceTilePress>
            </Tooltip>
          );
        })}
        <Tooltip label={WORKSPACE_SWITCHER_WORDS.NEW_WORKSPACE}>
          <TileColumnAction
            label={WORKSPACE_SWITCHER_WORDS.NEW_WORKSPACE}
            icon={<PlusIcon />}
            onPress={onNewWorkspace}
          />
        </Tooltip>
      </TileColumn>
    </div>
  );
}
