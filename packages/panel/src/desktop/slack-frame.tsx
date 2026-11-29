import { ACCOUNT_STATUS, type AccountSnapshot } from "@repo/credentials/snapshot";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { workspaceSharedWords } from "@repo/features/workspace-tile";
import { APP_COMMAND, APP_SHORTCUTS } from "@repo/settings/shortcuts";
import {
  CORNER_DOT_PLACE,
  CORNER_DOT_TONE,
  CornerDot,
  GearIcon,
  IconButton,
  PlusIcon,
  Rail,
  RailItem,
  RailTile,
  riseBeside,
  Shortcut,
  TitleSearch,
  Tooltip,
  useMenu,
} from "@repo/ui";
import { GLYPH, ShieldUserIcon } from "@repo/ui/icons";
import { ReplayMask, ReplayUnmask } from "@repo/ui/session-replay-marks";
import { useQuery } from "@tanstack/react-query";
import { runAppCommand } from "../app-commands.js";
import { useAutomationsPlace } from "../automations-route.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { useInboxOn } from "../inbox-on.js";
import { useMergeQueueOn } from "../merge-queue-route.js";
import { PANEL_TAB, type PanelTab } from "../panel-tabs.js";
import {
  useAdminDoor,
  useAutomationsDoor,
  useBoardDoor,
  useInboxDoor,
  useMergeQueueDoor,
} from "../places/routed-doors.js";
import { ROUTED_PLACE, useWindowPlace } from "../places/routed-places.js";
import type { NavigationHistory } from "../places/window-history.js";
import { SHELL_ROOM } from "../shell-room.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { useWorkspaceManagers } from "../tasks/workspace-managers.js";
import { appStateQuery, selectAdminAccess } from "../use-app-state.js";
import { ActionMenu } from "./action-menu.js";
import { HistoryButtons } from "./desktop-sidebar.js";
import { useOpenNewWorkspace } from "./new-workspace.js";
import { useInboxViewCount, useWorkspacesWaiting } from "./places-waiting.js";
import { AccountAvatar, AccountHeading, useAccountMenuGroups } from "./sidebar-foot.js";
import { TILE_SIZE, WorkspaceTile } from "./workspace-tile.js";

/**
 * slack-frame.tsx -- a prototype of the window laid out as a chat app's: a
 * title bar across the window's top with Back, Forward, and the search
 * centered in it; a column of the workspaces' tiles at the window's left
 * edge; a rail of the places beside it, each its glyph over its name, the
 * account at its foot; and then the sidebar and the work as they stand.
 *
 * It is a throwaway layout behind `?layout=slack`, which the window keeps
 * for the session once read, since the router drops the query on its
 * first move. Nothing but the shell asks it (`ShellPlaces`), and only in a
 * wide room: a phone keeps its own places bar.
 *
 * The places map onto the chat app's: Home is Home; DMs, the Managers and
 * agents a member talks to, opens the workspace's first Manager, whose page
 * is already a conversation with its threads; Activity is the Inbox; and
 * Tasks, Automations, the Merge queue, and Admin are the rail's further
 * places, as the chat app's Files and Later are.
 */

/** The query parameter that asks for the layout. */
const LAYOUT_PARAMETER = "layout";

/** The layouts the prototype knows. */
export const PROTOTYPE_LAYOUT = {
  SLACK: "slack",
} as const;

/**
 * Whether the address the window loaded at asked for the chat app's layout.
 * Note that it is read as the module loads, before the router's first move
 * drops the query, so the layout holds across the window's moves until a
 * reload of an address without it.
 */
const SLACK_ASKED =
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).get(LAYOUT_PARAMETER) === PROTOTYPE_LAYOUT.SLACK;

/** Whether the window stands in the chat app's layout. */
export function slackLayoutOn(): boolean {
  return SLACK_ASKED;
}

/** Whether the shell lays out the chat app's frame in this room. */
export function slackFrameShown(room: string): boolean {
  return room !== SHELL_ROOM.NARROW && slackLayoutOn();
}

/**
 * The title bar across the window: Back and Forward left of the middle, the
 * search centered, and Send feedback at the right end, as the chat app keeps
 * its Help there.
 */
export function SlackTitleBar({
  history,
  tasks,
}: {
  history: NavigationHistory;
  tasks: TasksControl;
}): React.JSX.Element {
  const name = tasks.workspace?.name;

  return (
    <header className="slack-title-bar">
      <div className="slack-title-bar-start">
        <HistoryButtons history={history} room={SHELL_ROOM.WIDE} />
      </div>
      <div className="slack-title-bar-search">
        <ReplayUnmask>
          <TitleSearch
            shortcut={<Shortcut chord={APP_SHORTCUTS[APP_COMMAND.COMMAND_PALETTE].chord} />}
            onPress={() => runAppCommand(APP_COMMAND.COMMAND_PALETTE)}
          >
            {name === undefined ? "Search" : <ReplayMask>{`Search ${name}`}</ReplayMask>}
          </TitleSearch>
        </ReplayUnmask>
      </div>
      <div className="slack-title-bar-end">
        <Tooltip label="Send feedback">
          <IconButton
            icon={<GLYPH.FEEDBACK />}
            label="Send feedback"
            onClick={() => runAppCommand(APP_COMMAND.SEND_FEEDBACK)}
          />
        </Tooltip>
      </div>
    </header>
  );
}

/** The column of the workspaces' tiles, the one listed ringed, a dot on one where something waits, and New workspace under them. */
export function SlackWorkspaces({ tasks }: { tasks: TasksControl }): React.JSX.Element {
  const listed = tasks.workspace?.id;
  const waiting = useWorkspacesWaiting(tasks);
  const onNewWorkspace = useOpenNewWorkspace();
  const first = tasks.workspaces[0]?.id;

  return (
    <nav className="slack-workspaces" aria-label="Workspaces">
      {tasks.workspaces.map((workspace) => (
        <Tooltip key={workspace.id} label={workspace.name}>
          <RailTile
            label={`${workspace.name}, ${workspaceSharedWords(workspace.memberCount, workspace.id === first)}`}
            current={workspace.id === listed}
            onPress={() => {
              if (workspace.id !== listed) tasks.onChooseWorkspace(workspace.id);
            }}
          >
            <ReplayMask>
              <CornerDot
                shown={workspace.id !== listed && (waiting.get(workspace.id) ?? 0) > 0}
                tone={CORNER_DOT_TONE.ATTENTION}
                place={CORNER_DOT_PLACE.CUTOUT}
              >
                <WorkspaceTile workspace={workspace} size={TILE_SIZE.HEAD} />
              </CornerDot>
            </ReplayMask>
          </RailTile>
        </Tooltip>
      ))}
      <Tooltip label="New workspace">
        <IconButton icon={<PlusIcon />} label="New workspace" onClick={onNewWorkspace} />
      </Tooltip>
    </nav>
  );
}

/** The account's face at the rail's foot, which raises the account's menu beside it. */
function RailAccount({
  account,
  onSignOut,
}: {
  account: AccountSnapshot;
  onSignOut: () => Promise<void>;
}): React.JSX.Element {
  const { drawn, close, trigger } = useMenu(true);
  const groups = useAccountMenuGroups(account, onSignOut);

  return (
    <>
      <RailTile label="Account" menu={trigger(riseBeside)}>
        <AccountAvatar account={account} />
      </RailTile>
      {drawn === undefined ? null : (
        <ActionMenu
          label="Account"
          replayUnmasked
          menu={drawn}
          heading={
            account.status === ACCOUNT_STATUS.SIGNED_IN ? (
              <AccountHeading account={account} />
            ) : undefined
          }
          groups={groups}
          onClose={close}
        />
      )}
    </>
  );
}

/** The rail of the window's places; see the module's head. */
export function SlackRail({
  tasks,
  tab,
  onTabChange,
  account,
  onSignOut,
}: {
  tasks: TasksControl;
  tab: PanelTab;
  onTabChange: (tab: PanelTab) => void;
  account: AccountSnapshot;
  onSignOut: () => Promise<void>;
}): React.JSX.Element {
  const { place } = useWindowPlace();
  const inbox = useInboxDoor(tasks);
  const board = useBoardDoor(tasks);
  const automations = useAutomationsDoor(tasks);
  const mergeQueue = useMergeQueueDoor(tasks);
  const admin = useAdminDoor(tasks);
  const automationsOpen = useAutomationsPlace().open;
  const inboxCount = useInboxViewCount(tasks);
  const inboxOn = useInboxOn();
  const mergeQueueOn = useMergeQueueOn();
  const isAdmin = useQuery({ ...appStateQuery, select: selectAdminAccess }).data === true;

  const { managers } = useWorkspaceManagers(
    tasks.workspace?.id,
    tasks.signedIn,
    tasks.agentsCarried,
  );

  const firstManager = managers?.[0]?.id;
  const onTasks = tab === PANEL_TAB.TASKS;
  const inInbox = onTasks && place === ROUTED_PLACE.INBOX;
  const inAdmin = onTasks && place === ROUTED_PLACE.ADMIN;
  const inBoard = onTasks && place === ROUTED_PLACE.BOARD;
  const inMergeQueue = onTasks && place === ROUTED_PLACE.MERGE_QUEUE;
  const inAutomations = onTasks && automationsOpen;
  const inAgent = onTasks && !inInbox && tasks.agentView.agentId !== undefined;
  const atHome = onTasks && tasks.atHome && !inInbox && !inAgent && place !== ROUTED_PLACE.PERSON;

  // Note that a press brings the Tasks tab forward from Settings, as the sidebar's rows do.
  const go = (open: () => void) => () => {
    open();

    if (tab !== PANEL_TAB.TASKS) onTabChange(PANEL_TAB.TASKS);
  };

  return (
    <ReplayUnmask>
      <Rail
        label="Places"
        foot={
          <>
            <RailItem
              icon={<GearIcon />}
              current={tab === PANEL_TAB.SETTINGS}
              onPress={() => onTabChange(PANEL_TAB.SETTINGS)}
            >
              Settings
            </RailItem>
            <RailAccount account={account} onSignOut={onSignOut} />
          </>
        }
      >
        <RailItem
          icon={<EntityGlyph kind={ENTITY_KIND.HOME} />}
          current={atHome}
          onPress={go(tasks.onGoHome)}
        >
          Home
        </RailItem>
        <RailItem
          icon={<GLYPH.MANAGER />}
          current={inAgent}
          onPress={
            firstManager === undefined ? undefined : go(() => tasks.agentView.onOpen(firstManager))
          }
        >
          DMs
        </RailItem>
        {inboxOn ? (
          <RailItem
            icon={<EntityGlyph kind={ENTITY_KIND.INBOX} />}
            current={inInbox}
            count={inboxCount}
            onPress={go(inbox.open)}
          >
            Activity
          </RailItem>
        ) : null}
        <RailItem
          icon={<EntityGlyph kind={ENTITY_KIND.BOARD} />}
          current={inBoard}
          onPress={go(board.open)}
        >
          Tasks
        </RailItem>
        <RailItem
          icon={<EntityGlyph kind={ENTITY_KIND.AUTOMATIONS} />}
          current={inAutomations}
          onPress={go(() => automations.open())}
        >
          Automations
        </RailItem>
        {mergeQueueOn ? (
          <RailItem
            icon={<GLYPH.QUEUED />}
            current={inMergeQueue}
            onPress={go(() => mergeQueue.open())}
          >
            Queue
          </RailItem>
        ) : null}
        {isAdmin ? (
          <RailItem icon={<ShieldUserIcon />} current={inAdmin} onPress={go(admin.open)}>
            Admin
          </RailItem>
        ) : null}
      </Rail>
    </ReplayUnmask>
  );
}
