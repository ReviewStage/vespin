import type { ListedAgent } from "@repo/features/agent-wire";
import { SIDEBAR_AGENT_HEAD } from "@repo/features/sidebar-agents-model";
import { NEW_SECTION } from "@repo/features/task-sections-model";
import type { TaskAgentPin } from "@repo/features/task-wire";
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
  IconButton,
  PlusIcon,
  Tooltip,
  useMenu,
} from "@repo/ui";
import {
  ArrowUpDownIcon,
  ChevronsDownUpIcon,
  ChevronsUpDownIcon,
  FolderPlusIcon,
  SlidersHorizontalIcon,
} from "@repo/ui/icons";
import { ReplayMask } from "@repo/ui/session-replay-marks";

import { type RefObject, useContext, useMemo, useRef } from "react";
import { type ManagerSortControl, useManagerSort } from "../tasks/manager-sort.js";
import { useWorkspaceManagers } from "../tasks/workspace-managers.js";
import { selectFixtureStaged, useAppStateSlice } from "../use-app-state.js";
import { ActionMenu, type MenuAction, type MenuEntry, type MenuSubmenu } from "./action-menu.js";
import { NEW_MANAGER, useNewManagerDialog } from "./new-manager-dialog.js";
import { useWithPendingManagers } from "./pending-managers.js";
import {
  AgentRun,
  ChiefOfStaffWorkContext,
  type SidebarAgentGroups,
  SidebarAgentGroupsContext,
} from "./sidebar-agent-rows.js";
import type { SidebarTasksControl } from "./sidebar-open.js";
import type { SidebarRunsPlace } from "./sidebar-run.js";

const VIEW_OPTIONS = "View options";

const SORT_BY = "Sort by";

const FOLD_ALL = {
  EXPAND: "Expand all",
  COLLAPSE: "Collapse all",
} as const;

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

export function ManagerViewOptions({
  shown,
  control,
  groups,
}: {
  shown: boolean;
  control: ManagerSortControl;
  groups: SidebarAgentGroups;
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

  const foldAll: readonly MenuAction[] = [
    {
      label: FOLD_ALL.EXPAND,
      icon: <ChevronsUpDownIcon />,
      disabled: groups.everyOpen,
      onSelect: () => groups.onOpenAll(true),
    },
    {
      label: FOLD_ALL.COLLAPSE,
      icon: <ChevronsDownUpIcon />,
      disabled: groups.noneOpen,
      onSelect: () => groups.onOpenAll(false),
    },
  ];

  return (
    <GroupAction state={GROUP_ACTION_STATE.IDLE}>
      <Tooltip label={VIEW_OPTIONS} fixedCopy>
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
          groups={[[sortBy], foldAll]}
          onClose={menu.close}
        />
      )}
    </GroupAction>
  );
}

export function NewManagerCard({
  tasks,
  asking,
  onOpen,
}: {
  tasks: SidebarTasksControl;
  asking: RefObject<() => void>;
  onOpen: (agentId: string, home?: string, landed?: () => void) => void;
}): React.JSX.Element {
  const newManager = useNewManagerDialog({ tasks, onOpen });
  asking.current = newManager.ask;

  return newManager.dialog;
}

const NO_TOPS: readonly ListedAgent[] = [];

export interface ManagerTops {
  readonly listed: boolean;
  readonly none: boolean;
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
  const managers = useWithPendingManagers(tasks.workspace?.id, held.managers);
  const staged = useAppStateSlice(selectFixtureStaged) === true;
  const sorting = useManagerSort(tasks.workspace?.id, staged);

  const sorted = useMemo(() => {
    if (managers === undefined) return NO_TOPS;
    const pinned = new Set(pinnedManagersOf(managers, taskAgentPins).map((each) => each.agent.id));

    return sortedManagers(
      managers.filter((agent) => !pinned.has(agent.id) && !sectioned.has(agent.id)),
      sorting.sort,
    );
  }, [managers, taskAgentPins, sectioned, sorting.sort]);

  const none = managers !== undefined && managers.length === 0;

  return useMemo(() => ({ listed, none, sorted, sorting }), [listed, none, sorted, sorting]);
}

function chiefWork(
  control: ManagerSortControl,
  groups: SidebarAgentGroups,
  doors: { readonly onNewManager: () => void; readonly onNewSection: (() => void) | undefined },
): readonly MenuEntry[] {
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

  return [
    { label: NEW_MANAGER, icon: <PlusIcon />, onSelect: doors.onNewManager },
    ...(doors.onNewSection === undefined
      ? []
      : [{ label: NEW_SECTION, icon: <FolderPlusIcon />, onSelect: doors.onNewSection }]),
    sortBy,
    {
      label: FOLD_ALL.EXPAND,
      icon: <ChevronsUpDownIcon />,
      disabled: groups.everyOpen,
      onSelect: () => groups.onOpenAll(true),
    },
    {
      label: FOLD_ALL.COLLAPSE,
      icon: <ChevronsDownUpIcon />,
      disabled: groups.noneOpen,
      onSelect: () => groups.onOpenAll(false),
    },
  ];
}

export function ChiefOfStaffGroup({
  chief,
  tasks,
  tops: managerTops,
  drops,
  inSight,
  runs,
  newSection,
  onOpen,
}: {
  chief: ListedAgent | undefined;
  tasks: SidebarTasksControl;
  tops: ManagerTops;
  drops: AgentDrops | undefined;
  inSight: boolean;
  runs: SidebarRunsPlace;
  newSection:
    | { readonly ref: RefObject<HTMLButtonElement | null>; readonly onAsk: () => void }
    | undefined;
  onOpen: (agentId: string, home?: string, landed?: () => void) => void;
}): React.JSX.Element | null {
  const tops = useMemo(() => (chief === undefined ? NO_TOPS : [chief]), [chief]);
  const askNewManager = useRef<() => void>(() => undefined);
  const groups = useContext(SidebarAgentGroupsContext);
  const onNewSection = newSection?.onAsk;

  const work = useMemo(
    () =>
      chiefWork(managerTops.sorting, groups, {
        onNewManager: () => askNewManager.current(),
        onNewSection,
      }),
    [managerTops.sorting, groups, onNewSection],
  );

  if (chief === undefined || !tasks.signedIn) return null;
  const dropOut = drops?.onDropOut;

  return (
    <nav
      className="sidebar-group"
      aria-label={SIDEBAR_AGENT_HEAD.CHIEF_OF_STAFF}
      data-row-drop={drops === undefined ? undefined : MANAGERS_DROP_ZONE}
    >
      <ChiefOfStaffWorkContext value={work}>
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
      </ChiefOfStaffWorkContext>
      <NewManagerCard tasks={tasks} asking={askNewManager} onOpen={onOpen} />
    </nav>
  );
}
