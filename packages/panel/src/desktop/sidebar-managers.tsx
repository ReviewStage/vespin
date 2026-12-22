import type { ListedAgent } from "@repo/features/agent-wire";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { OTHER_AGENTS_FOLD, SIDEBAR_AGENT_HEAD } from "@repo/features/sidebar-agents-model";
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
  GAP,
  GROUP_ACTION_STATE,
  GroupAction,
  GroupHeader,
  IconButton,
  NavItem,
  PlusIcon,
  Stack,
  Tooltip,
  useMenu,
} from "@repo/ui";
import {
  ArrowUpDownIcon,
  ChevronsDownUpIcon,
  ChevronsUpDownIcon,
  FolderPlusIcon,
  GLYPH,
  SlidersHorizontalIcon,
} from "@repo/ui/icons";
import { ReplayMask } from "@repo/ui/session-replay-marks";

import { m } from "motion/react";
import { type RefObject, useContext, useMemo, useRef } from "react";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { usePhoneRoom } from "../stage-room.js";
import { type ManagerSortControl, useManagerSort } from "../tasks/manager-sort.js";
import { useWorkspaceManagers } from "../tasks/workspace-managers.js";
import { selectFixtureStaged, useAppStateSlice } from "../use-app-state.js";
import { ActionMenu, type MenuAction, type MenuEntry, type MenuSubmenu } from "./action-menu.js";
import type { FoldedGroups } from "./folded-groups.js";
import { NEW_MANAGER, useNewManagerDialog } from "./new-manager-dialog.js";
import { useWithPendingManagers } from "./pending-managers.js";
import {
  AgentRun,
  ChiefOfStaffWorkContext,
  type SidebarAgentGroups,
  SidebarAgentGroupsContext,
  standsUnderFold,
} from "./sidebar-agent-rows.js";
import { sidebarHead } from "./sidebar-fold.js";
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

function ManagerViewOptions({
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

function NewManagerCard({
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

export function SidebarManagers({
  tasks,
  tops,
  drops,
  folds,
  inSight,
  runs,
  newSection,
  foldered,
  onOpen,
}: {
  tasks: SidebarTasksControl;
  tops: ManagerTops;
  foldered: boolean;
  drops: AgentDrops | undefined;
  folds: FoldedGroups;
  inSight: boolean;
  runs: SidebarRunsPlace;
  newSection:
    | { readonly ref: RefObject<HTMLButtonElement | null>; readonly onAsk: () => void }
    | undefined;
  onOpen: (agentId: string, home?: string, landed?: () => void) => void;
}): React.JSX.Element | null {
  const { listed, sorted, sorting } = tops;
  const askNewManager = useRef<() => void>(() => undefined);
  const phone = usePhoneRoom();
  const groups = useContext(SidebarAgentGroupsContext);

  if (!listed) return null;

  const folded = folds.managersFolded;
  const shown = tasks.shown && inSight;

  if (tops.none && !foldered) {
    return (
      <m.nav
        layout="position"
        className="sidebar-group"
        aria-label={SIDEBAR_AGENT_HEAD.MANAGERS}
        data-row-drop={drops === undefined ? undefined : MANAGERS_DROP_ZONE}
      >
        <NavItem icon={<PlusIcon />} onClick={() => askNewManager.current()}>
          {NEW_MANAGER}
        </NavItem>
        <NewManagerCard tasks={tasks} asking={askNewManager} onOpen={onOpen} />
      </m.nav>
    );
  }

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
    <m.nav
      layout="position"
      className="sidebar-group"
      aria-label={SIDEBAR_AGENT_HEAD.MANAGERS}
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
        label={SIDEBAR_AGENT_HEAD.MANAGERS}
        standing={standing.length === 0 ? undefined : rows(standing, true)}
        actions={
          <>
            <Tooltip label={NEW_MANAGER} fixedCopy>
              <IconButton
                icon={<PlusIcon />}
                label={NEW_MANAGER}
                size={BUTTON_SIZE.COMPACT}
                onClick={() => askNewManager.current()}
              />
            </Tooltip>
            {newSection === undefined ? null : (
              <Tooltip label={NEW_SECTION} fixedCopy>
                <IconButton
                  ref={newSection.ref}
                  icon={<FolderPlusIcon />}
                  label={NEW_SECTION}
                  size={BUTTON_SIZE.COMPACT}
                  onClick={newSection.onAsk}
                />
              </Tooltip>
            )}
            <ManagerViewOptions shown={shown} control={sorting} groups={groups} />
          </>
        }
      >
        {sorted.length === 0 ? null : rows(sorted, false)}
      </GroupHeader>
      <NewManagerCard tasks={tasks} asking={askNewManager} onOpen={onOpen} />
    </m.nav>
  );
}

export function chiefLineage(
  groups: SidebarAgentGroups,
  chief: ListedAgent | undefined,
  managers: readonly ListedAgent[],
  folds: Pick<FoldedGroups, "managersFolded" | "toggleManagers">,
): SidebarAgentGroups {
  if (chief === undefined) return groups;
  const byManager = new Map(groups.byManager);
  byManager.set(chief.id, [...managers, ...(groups.byManager.get(chief.id) ?? NO_TOPS)]);

  return {
    ...groups,
    byManager,
    folded: (managerId) =>
      managerId === chief.id ? folds.managersFolded : groups.folded(managerId),
    onToggle: (managerId) => {
      if (managerId === chief.id) folds.toggleManagers();
      else groups.onToggle(managerId);
    },
  };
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
      <Stack gap={GAP.ROW}>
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
        <NavItem icon={<PlusIcon />} onClick={() => askNewManager.current()}>
          {NEW_MANAGER}
        </NavItem>
      </Stack>
      <NewManagerCard tasks={tasks} asking={askNewManager} onOpen={onOpen} />
    </nav>
  );
}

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
    <m.nav
      layout="position"
      className="sidebar-group"
      aria-label={SIDEBAR_AGENT_HEAD.OTHER_AGENTS}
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
        label={SIDEBAR_AGENT_HEAD.OTHER_AGENTS}
        standing={standing.length === 0 ? undefined : rows(standing, true)}
      >
        {rows(agents, false)}
      </GroupHeader>
    </m.nav>
  );
}
