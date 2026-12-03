import type { ListedAgent } from "@repo/features/agent-wire";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { NEW_SECTION } from "@repo/features/task-sections-model";
import type { TaskAgentPin } from "@repo/features/task-wire";
import { TERM } from "@repo/features/words";
import {
  MANAGER_SORT,
  MANAGER_SORT_WORDS,
  pinnedManagersOf,
  sortedManagers,
} from "@repo/features/workspace-managers-model";
import {
  BUTTON_SIZE,
  GROUP_ACTION_STATE,
  GroupAction,
  GroupHeader,
  IconButton,
  PlusIcon,
  Tooltip,
  useMenu,
} from "@repo/ui";
import { ArrowUpDownIcon, FolderPlusIcon, GLYPH, SlidersHorizontalIcon } from "@repo/ui/icons";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { useQuery } from "@tanstack/react-query";
import { type RefObject, useContext, useMemo, useRef } from "react";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { usePhoneRoom } from "../stage-room.js";
import { type ManagerSortControl, useManagerSort } from "../tasks/manager-sort.js";
import { useWorkspaceManagers } from "../tasks/workspace-managers.js";
import { appStateQuery, selectFixtureStaged } from "../use-app-state.js";
import { ActionMenu, type MenuSubmenu } from "./action-menu.js";
import type { FoldedGroups } from "./folded-groups.js";
import { NEW_MANAGER, useNewManagerDialog } from "./new-manager-dialog.js";
import { useWithPendingManagers } from "./pending-managers.js";
import { AgentRun, SidebarAgentGroupsContext, standsUnderFold } from "./sidebar-agent-rows.js";
import { sidebarHead } from "./sidebar-fold.js";
import type { SidebarTasksControl } from "./sidebar-open.js";
import type { SidebarRunsPlace } from "./sidebar-run.js";

const MANAGERS_HEAD = "Managers";

const VIEW_OPTIONS = "View options";

const SORT_BY = "Sort by";

export const MANAGERS_DROP_ZONE = "managers";

function useListedManagers(tasks: SidebarTasksControl): ReturnType<typeof useWorkspaceManagers> & {
  readonly listed: boolean;
} {
  const workspaceId = tasks.workspace?.id;
  const listed = tasks.signedIn;

  return {
    listed,
    ...useWorkspaceManagers(workspaceId, listed, tasks.agentsCarried),
  };
}

export interface AgentDrops {
  readonly onDropOut: (agent: ListedAgent, zone: string, at: number) => void;
  readonly onCarried: (carried: boolean) => void;
}

function ManagerViewOptions({
  shown,
  control,
}: {
  shown: boolean;
  control: ManagerSortControl;
}): React.JSX.Element {
  const menu = useMenu(shown);

  const sortBy: MenuSubmenu = {
    label: SORT_BY,
    icon: <ArrowUpDownIcon />,
    items: Object.values(MANAGER_SORT).map((choice) => ({
      label: MANAGER_SORT_WORDS[choice],
      checked: control.sort === choice,
      stays: true,
      onSelect: () => control.onSort(choice),
    })),
  };

  return (
    <GroupAction state={GROUP_ACTION_STATE.IDLE}>
      <Tooltip label={VIEW_OPTIONS}>
        <IconButton
          icon={<SlidersHorizontalIcon />}
          label={VIEW_OPTIONS}
          size={BUTTON_SIZE.COMPACT}
          {...menu.trigger()}
        />
      </Tooltip>
      {menu.drawn === undefined ? null : (
        <ActionMenu
          label={VIEW_OPTIONS}
          menu={menu.drawn}
          replayUnmasked
          groups={[[sortBy]]}
          onClose={menu.close}
        />
      )}
    </GroupAction>
  );
}

function NewManagerCard({
  tasks,
  asking,
  onOpen,
}: {
  tasks: SidebarTasksControl;
  asking: RefObject<() => void>;
  onOpen: (agentId: string, home?: string) => void;
}): React.JSX.Element {
  const newManager = useNewManagerDialog({ tasks, onOpen });
  asking.current = newManager.ask;

  return newManager.dialog;
}

const NO_TOPS: readonly ListedAgent[] = [];

export interface ManagerTops {
  readonly listed: boolean;
  readonly sorted: readonly ListedAgent[];
  readonly sorting: ManagerSortControl;
}

export function useManagerTops(
  tasks: SidebarTasksControl,
  taskAgentPins: readonly TaskAgentPin[],
  sectioned: ReadonlySet<string>,
): ManagerTops {
  const held = useListedManagers(tasks);
  const { listed } = held;
  // Note that a Manager still on its way stands among them as Starting, sorted as the one it becomes is.
  const managers = useWithPendingManagers(tasks.workspace?.id, held.managers);
  const staged = useQuery({ ...appStateQuery, select: selectFixtureStaged }).data === true;
  const sorting = useManagerSort(tasks.workspace?.id, staged);

  const sorted = useMemo(() => {
    if (managers === undefined) return NO_TOPS;
    const pinned = new Set(pinnedManagersOf(managers, taskAgentPins).map((each) => each.agent.id));

    return sortedManagers(
      managers.filter((agent) => !pinned.has(agent.id) && !sectioned.has(agent.id)),
      sorting.sort,
    );
  }, [managers, taskAgentPins, sectioned, sorting.sort]);

  return { listed, sorted, sorting };
}

export function SidebarManagers({
  tasks,
  tops,
  drops,
  folds,
  inSight,
  runs,
  newSection,
  onOpen,
}: {
  tasks: SidebarTasksControl;
  tops: ManagerTops;
  drops: AgentDrops | undefined;
  folds: FoldedGroups;
  inSight: boolean;
  runs: SidebarRunsPlace;
  newSection:
    | { readonly ref: RefObject<HTMLButtonElement | null>; readonly onAsk: () => void }
    | undefined;
  onOpen: (agentId: string, home?: string) => void;
}): React.JSX.Element | null {
  const { listed, sorted, sorting } = tops;
  const askNewManager = useRef<() => void>(() => undefined);
  const phone = usePhoneRoom();
  const groups = useContext(SidebarAgentGroupsContext);

  if (!listed) return null;

  const folded = folds.managersFolded;
  const shown = tasks.shown && inSight;

  const standing = sorted.filter((agent) => standsUnderFold(agent, groups));

  const rows = (tops: readonly ListedAgent[], drawnFolded: boolean) => (
    <ReplayMask>
      <AgentRun
        tops={tops}
        tasks={tasks}
        shown={shown}
        runs={runs}
        drops={false}
        onMove={undefined}
        onDropOut={drawnFolded ? undefined : drops?.onDropOut}
        onCarried={drops?.onCarried}
        folded={drawnFolded}
      />
    </ReplayMask>
  );

  return (
    <nav
      className="sidebar-group"
      aria-label={MANAGERS_HEAD}
      data-row-drop={drops === undefined ? undefined : MANAGERS_DROP_ZONE}
    >
      <GroupHeader
        {...sidebarHead(
          {
            folded,
            onToggle: folds.toggleManagers,
            count: sorted.length,
            noun: TERM.MANAGER,
          },
          phone,
        )}
        glyph={<GLYPH.MANAGER />}
        label={MANAGERS_HEAD}
        standing={standing.length === 0 ? undefined : rows(standing, true)}
        actions={
          <>
            <Tooltip label={NEW_MANAGER}>
              <IconButton
                icon={<PlusIcon />}
                label={NEW_MANAGER}
                size={BUTTON_SIZE.COMPACT}
                onClick={() => askNewManager.current()}
              />
            </Tooltip>
            {newSection === undefined ? null : (
              <Tooltip label={NEW_SECTION}>
                <IconButton
                  ref={newSection.ref}
                  icon={<FolderPlusIcon />}
                  label={NEW_SECTION}
                  size={BUTTON_SIZE.COMPACT}
                  onClick={newSection.onAsk}
                />
              </Tooltip>
            )}
            <ManagerViewOptions shown={shown} control={sorting} />
          </>
        }
      >
        {sorted.length === 0 ? null : rows(sorted, false)}
      </GroupHeader>
      <NewManagerCard tasks={tasks} asking={askNewManager} onOpen={onOpen} />
    </nav>
  );
}

const CHIEF_OF_STAFF_HEAD = "Chief of Staff";

/**
 * The reader's own Chief of Staff, heading the list below the places as a
 * Manager's row with the agents under it nested beneath, as any Manager's
 * are; nothing while the live list carries none. It is never pinned or put
 * in a section, so an agent of its own carried out is dropped where it lands,
 * and it itself is dropped nowhere.
 */
export function ChiefOfStaffGroup({
  chief,
  tasks,
  drops,
  inSight,
  runs,
}: {
  chief: ListedAgent | undefined;
  tasks: SidebarTasksControl;
  drops: AgentDrops | undefined;
  inSight: boolean;
  runs: SidebarRunsPlace;
}): React.JSX.Element | null {
  const tops = useMemo(() => (chief === undefined ? NO_TOPS : [chief]), [chief]);

  if (chief === undefined || !tasks.signedIn) return null;
  const dropOut = drops?.onDropOut;

  return (
    <nav className="sidebar-group" aria-label={CHIEF_OF_STAFF_HEAD}>
      <ReplayMask>
        <AgentRun
          tops={tops}
          tasks={tasks}
          shown={tasks.shown && inSight}
          runs={runs}
          drops={false}
          onMove={undefined}
          onDropOut={
            dropOut === undefined
              ? undefined
              : (agent, zone, at) => {
                  if (agent.id !== chief.id) dropOut(agent, zone, at);
                }
          }
          onCarried={drops?.onCarried}
        />
      </ReplayMask>
    </nav>
  );
}

const OTHER_AGENTS_HEAD = "Other agents";

export const OTHER_AGENTS_FOLD = "other-agents";

export function OtherAgents({
  agents,
  tasks,
  drops,
  folds,
  inSight,
  runs,
}: {
  agents: readonly ListedAgent[];
  tasks: SidebarTasksControl;
  drops: AgentDrops | undefined;
  folds: FoldedGroups;
  inSight: boolean;
  runs: SidebarRunsPlace;
}): React.JSX.Element | null {
  const phone = usePhoneRoom();
  const groups = useContext(SidebarAgentGroupsContext);

  if (agents.length === 0) return null;
  const folded = folds.folded(OTHER_AGENTS_FOLD);
  const shown = tasks.shown && inSight;
  const standing = agents.filter((agent) => standsUnderFold(agent, groups));

  const rows = (tops: readonly ListedAgent[], drawnFolded: boolean) => (
    <ReplayMask>
      <AgentRun
        tops={tops}
        tasks={tasks}
        shown={shown}
        runs={runs}
        drops={false}
        onMove={undefined}
        onDropOut={drawnFolded ? undefined : drops?.onDropOut}
        onCarried={drops?.onCarried}
        folded={drawnFolded}
      />
    </ReplayMask>
  );

  return (
    <nav
      className="sidebar-group"
      aria-label={OTHER_AGENTS_HEAD}
      data-row-drop={drops === undefined ? undefined : MANAGERS_DROP_ZONE}
    >
      <GroupHeader
        {...sidebarHead(
          {
            folded,
            onToggle: () => folds.toggle(OTHER_AGENTS_FOLD),
            count: agents.length,
            noun: TERM.AGENT,
          },
          phone,
        )}
        glyph={<EntityGlyph kind={ENTITY_KIND.AGENT} />}
        label={OTHER_AGENTS_HEAD}
        standing={standing.length === 0 ? undefined : rows(standing, true)}
      >
        {rows(agents, false)}
      </GroupHeader>
    </nav>
  );
}
