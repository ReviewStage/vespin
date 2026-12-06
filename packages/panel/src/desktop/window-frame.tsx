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
  TileColumnItem,
  TileColumnList,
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
import { useRowMoveKeys } from "./row-moves.js";
import { useRowDrag } from "./use-row-drag.js";
import { useWorkspaceChords } from "./workspace-keys.js";
import { useWorkspaceOrder } from "./workspace-order.js";
import { TILE_SIZE, WorkspaceTile } from "./workspace-tile.js";

function searchWords(name: string | undefined): ReactNode {
  return name === undefined ? "Search" : <ReplayMask>{`Search ${name}`}</ReplayMask>;
}

export function WindowTitleBar({
  lead,
  history,
  workspaceName,
  onPointerLeave,
}: {
  lead: ReactNode;
  history: NavigationHistory;
  workspaceName: string | undefined;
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

export function WorkspaceColumn({
  tasks,
  onPointerLeave,
}: {
  tasks: TasksControl;
  onPointerLeave: PointerEventHandler<HTMLElement>;
}): React.JSX.Element {
  const listed = tasks.workspace?.id;
  const waiting = useWorkspacesWaiting(tasks);
  const chords = useWorkspaceChords();
  const onNewWorkspace = useOpenNewWorkspace();
  const first = tasks.workspaces[0]?.id;
  const order = useWorkspaceOrder(tasks.workspaces);
  const drag = useRowDrag(order.move);
  const keys = useRowMoveKeys(order.move);

  return (
    <div className="window-workspaces" onPointerLeave={onPointerLeave}>
      <TileColumn label="Workspaces">
        <TileColumnList onPointerDown={drag} {...keys}>
          {order.workspaces.map((workspace, index) => {
            const shared = workspaceSharedWords(workspace.memberCount, workspace.id === first);
            const count = workspace.id === listed ? 0 : (waiting.get(workspace.id) ?? 0);

            return (
              <TileColumnItem key={workspace.id}>
                <Tooltip label={workspace.name} chord={chords[index]}>
                  <WorkspaceTilePress
                    label={workspaceTileWords(workspace.name, shared, count)}
                    current={workspace.id === listed}
                    onPress={() => {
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
              </TileColumnItem>
            );
          })}
        </TileColumnList>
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
