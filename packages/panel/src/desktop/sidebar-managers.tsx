/**
 * sidebar-managers.tsx -- the workspace's Managers in the sidebar, under Pinned and the reader's sections, each with the agents working under it nested beneath; and Other agents after them, the open agents under no Manager the reader sees.
 *
 * A Manager is an agent on no task that its workspace shares, so every
 * member's stands here, as the live task list carries them
 * (`workspace-managers.ts`), its archived ones left out. Each is an agent's
 * row (`SidebarManagerRow`), its press opening its page, folding the open
 * agents that work under it (`@repo/features/sidebar-agents-model`), every
 * member's alike. Its head wears the Manager's glyph (`GLYPH.MANAGER`) and
 * folds the section, kept across launches, the open Manager still standing
 * under the fold; its + opens New Manager (`new-manager-dialog.tsx`), standing
 * at rest while there is none, beside a line saying what a Manager does; its
 * New section names a section of the reader's own at the foot of the
 * sections, and its View options' Sort by lists the Managers by recent
 * activity, name, or date created, kept per workspace on the account, so
 * every device lists them alike (`manager-sort.ts`), newest started first
 * until one is chosen. A Manager the reader pinned stands under Pinned
 * alone, its agents nested under it there, until Unpin; one put in one of
 * the reader's sections stands there alone, until it is dragged back here.
 * It stands while the reader is signed in, and says so where it holds none.
 *
 * Other agents, at the end, holds the open agents working under no Manager
 * the reader sees: none at all, an archived one, or another member's Chief
 * of Staff, which only that member sees. It stands only while it holds one,
 * and folds as Managers does.
 */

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
  GROUP_ACTIONS,
  GroupAction,
  GroupHeader,
  IconButton,
  NOTE_LINE_LOOK,
  NoteLine,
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
import { MANAGER_ABOUT, NEW_MANAGER, useNewManagerDialog } from "./new-manager-dialog.js";
import { AgentRun, SidebarAgentGroupsContext, standsUnderFold } from "./sidebar-agent-rows.js";
import { sidebarHead } from "./sidebar-fold.js";
import type { SidebarTasksControl } from "./sidebar-open.js";
import type { SidebarRunsPlace } from "./sidebar-run.js";

/** What the section is called, on its head and its list alike. */
const MANAGERS_HEAD = "Managers";

/** What View options is called, on its button and its menu alike, as the Tasks head's is. */
const VIEW_OPTIONS = "View options";

/** The submenu that chooses how the Managers are sorted. */
const SORT_BY = "Sort by";

/** The zone Managers is as a drop zone, which takes a Manager out of every section. */
export const MANAGERS_DROP_ZONE = "managers";

/** The workspace's Managers, while the reader is signed in; none while signed out. */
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

/** Where a row dragged out of Managers or Other agents goes, while the reader keeps sections. */
export interface AgentDrops {
  /** Hears an agent's row let go over a section, by its id, or Pinned, at the place among its rows it lands at. */
  readonly onDropOut: (agent: ListedAgent, zone: string, at: number) => void;
  /** Hears a row lifted into a drag and that drag ended, while which an empty Pinned stands to take it. */
  readonly onCarried: (carried: boolean) => void;
}

/** The Managers head's View options: a button dropping the window's menu, whose Sort by chooses how the Managers are sorted. */
function ManagerViewOptions({
  shown,
  control,
}: {
  /** Whether the sidebar is on screen, for the menu not to outlive it. */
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

/**
 * The New Manager card, which the Managers head's + asks through `asking`.
 * Note that it is a component of its own, because the card reads the newest
 * read of the models, which moves as New task opens (`useNewTaskShown`), so
 * New task opening draws it alone rather than the Managers and their rows.
 */
function NewManagerCard({
  tasks,
  asking,
  onOpen,
}: {
  tasks: SidebarTasksControl;
  /** Where the card hands the + its ask, the newest at each draw. */
  asking: RefObject<() => void>;
  /** Opens a Manager's page, the sidebar put away where it floats. */
  onOpen: (agentId: string) => void;
}): React.JSX.Element {
  const newManager = useNewManagerDialog({ tasks, onOpen });
  asking.current = newManager.ask;

  return newManager.dialog;
}

/** No Manager, the same list each time. */
const NO_TOPS: readonly ListedAgent[] = [];

/** The Managers the section lists and how they are sorted, read once by the column, which walks them too. */
export interface ManagerTops {
  /** Whether the reader is signed in, while which the section stands. */
  readonly listed: boolean;
  /** The workspace's Managers; none while the live list carries no agents yet. */
  readonly managers: readonly ListedAgent[] | undefined;
  /** Those no pin and no section of the reader's holds, in the order the reader chose. */
  readonly sorted: readonly ListedAgent[];
  readonly sorting: ManagerSortControl;
}

/** The Managers the section lists (`ManagerTops`): a pinned Manager stands under Pinned alone, as a pinned agent does, and returns here on Unpin; and one in a section stands there alone. */
export function useManagerTops(
  tasks: SidebarTasksControl,
  taskAgentPins: readonly TaskAgentPin[],
  sectioned: ReadonlySet<string>,
): ManagerTops {
  const { listed, managers } = useListedManagers(tasks);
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

  return { listed, managers, sorted, sorting };
}

/** The Managers section; see the module's head. Nothing while signed out. */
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
  /** The Managers it lists, and how they are sorted (`useManagerTops`). */
  tops: ManagerTops;
  /** Where a row dragged out goes, and whether the section takes one dropped on it; none while the reader keeps no sections. */
  drops: AgentDrops | undefined;
  folds: FoldedGroups;
  /** Whether the sidebar is in sight, which its rows' menus ask on. */
  inSight: boolean;
  runs: SidebarRunsPlace;
  /** New section on its head, which names a new section of the reader's own; none while the reader keeps none here. */
  newSection:
    | { readonly ref: RefObject<HTMLButtonElement | null>; readonly onAsk: () => void }
    | undefined;
  /** Opens a Manager's page, the sidebar put away where it floats. */
  onOpen: (agentId: string) => void;
}): React.JSX.Element | null {
  const { listed, managers, sorted, sorting } = tops;
  const askNewManager = useRef<() => void>(() => undefined);
  const phone = usePhoneRoom();
  const groups = useContext(SidebarAgentGroupsContext);

  if (!listed) return null;

  const folded = folds.managersFolded;
  const shown = tasks.shown && inSight;
  const none = managers?.length === 0;

  // The open Manager's row, and the Manager of the agent the window shows, stand under the head while the section is folded, as Pinned's open rows do.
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
        // Note that with no Manager the head's + stands at rest, since nothing else here says how to make one.
        actionsShown={none ? GROUP_ACTIONS.AT_REST : GROUP_ACTIONS.ON_HOVER}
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
        {none ? (
          <NoteLine look={NOTE_LINE_LOOK.ROWS}>No Managers yet. {MANAGER_ABOUT}</NoteLine>
        ) : null}
        {sorted.length === 0 ? null : rows(sorted, false)}
      </GroupHeader>
      <NewManagerCard tasks={tasks} asking={askNewManager} onOpen={onOpen} />
    </nav>
  );
}

/** What Other agents is called, on its head and its list alike. */
const OTHER_AGENTS_HEAD = "Other agents";

/** The key Other agents' fold is kept under among the Managers' (`FoldedGroups.folded`), which no agent's id or repository's name takes. */
export const OTHER_AGENTS_FOLD = "other-agents";

/** Other agents; see the module's head. Nothing while it holds none. */
export function OtherAgents({
  agents,
  tasks,
  drops,
  folds,
  inSight,
  runs,
}: {
  /** The open agents under no Manager the reader sees (`SidebarAgentGroups`'s other). */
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
