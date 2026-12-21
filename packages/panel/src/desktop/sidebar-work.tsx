import type { ListedAgent } from "@repo/features/agent-wire";
import { machineAsksByAgent } from "@repo/features/machine-ask-live";
import { isPendingManager } from "@repo/features/pending-managers-model";
import { SIDEBAR_AGENT_HEAD } from "@repo/features/sidebar-agents-model";
import {
  type AgentWork,
  foldedTaskLeads,
  type SidebarWork,
  sidebarWork,
  WORK_ROW,
  WORK_SECTION,
  WORK_SECTION_HEAD,
  type WorkFolds,
  type WorkRow,
  type WorkSectionKind,
  workAgentIds,
  workAgentsDrawn,
  workRows,
} from "@repo/features/sidebar-work-model";
import { agentLastMovedAt } from "@repo/features/task-agents-model";
import { NEW_SECTION } from "@repo/features/task-sections-model";
import { TERM } from "@repo/features/words";
import {
  BUTTON_SIZE,
  GROUP_LOOK,
  GroupHeader,
  IconButton,
  type ListRowNest,
  NavItem,
  PlusIcon,
  Tooltip,
} from "@repo/ui";
import { FolderPlusIcon } from "@repo/ui/icons";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import type { VirtualRowPlace } from "@repo/ui/virtual-rows";
import { m } from "motion/react";
import { type RefObject, useContext, useMemo, useRef } from "react";
import { useCoarsePointer } from "../coarse-pointer.js";
import { PendingManagerRow } from "../entities/pending-manager-row.js";
import { useMachineAsks } from "../machine-asks.js";
import { usePhoneRoom } from "../stage-room.js";
import { useNamedTask, useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import type { FoldedGroups } from "./folded-groups.js";
import { nestsOf } from "./nested-rows.js";
import { NEW_MANAGER } from "./new-manager-dialog.js";
import {
  type SidebarAgentGroups,
  SidebarAgentGroupsContext,
  SidebarAgentRowsContext,
  SidebarCoderRow,
  SidebarManagerRow,
} from "./sidebar-agent-rows.js";
import { type SidebarAgentLists, shownAgentOf } from "./sidebar-agents.js";
import { sidebarHead } from "./sidebar-fold.js";
import {
  type AgentDrops,
  MANAGERS_DROP_ZONE,
  type ManagerTops,
  ManagerViewOptions,
  NewManagerCard,
} from "./sidebar-managers.js";
import { type SidebarTasksControl, useSidebarOpen } from "./sidebar-open.js";
import { SidebarRun, type SidebarRunsPlace } from "./sidebar-run.js";
import { taskRowTab } from "./task-actions.js";
import { taskCardOf } from "./task-card.js";
import { SidebarTaskListRow } from "./task-list-row.js";
import { useRunRowDrag } from "./use-row-drag.js";

type Row = WorkRow<ListedAgent>;

const NO_AGENTS: readonly ListedAgent[] = [];

export interface SidebarWorkDrawn {
  readonly work: SidebarWork<ListedAgent>;
  readonly folds: WorkFolds;
  readonly rows: Readonly<Record<WorkSectionKind, readonly Row[]>>;
  readonly groups: SidebarAgentGroups;
  readonly toggleSection: (section: WorkSectionKind) => void;
  readonly toggleManager: (section: WorkSectionKind, managerId: string) => void;
  readonly toggleTask: (taskId: string) => void;
}

function rowsOf(
  work: SidebarWork<ListedAgent>,
  folds: WorkFolds,
  shown: string | undefined,
): SidebarWorkDrawn["rows"] {
  return {
    [WORK_SECTION.IN_PROGRESS]: workRows(work.inProgress, folds, shown),
    [WORK_SECTION.WAITING]: workRows(work.waiting, folds, shown),
  };
}

export function useSidebarWork(
  lists: SidebarAgentLists,
  managers: readonly ListedAgent[],
  chief: ListedAgent | undefined,
  workOf: (agent: ListedAgent) => AgentWork,
  foldedGroups: FoldedGroups,
): SidebarWorkDrawn {
  const { agents, groups, other, taskListed } = lists;
  const { byManager } = groups;

  const work = useMemo(
    () => sidebarWork({ chief, managers, byManager, other, everyone: agents, taskListed, workOf }),
    [chief, managers, byManager, other, agents, taskListed, workOf],
  );

  const folds = useMemo(
    (): WorkFolds => ({
      sectionOpen: (section) =>
        section === WORK_SECTION.IN_PROGRESS
          ? !foldedGroups.folded(section)
          : foldedGroups.managerOpened(section),
      managerOpen: (section, managerId) =>
        section === WORK_SECTION.IN_PROGRESS
          ? !foldedGroups.folded(managerId)
          : foldedGroups.managerOpened(managerId),
      taskOpen: foldedGroups.taskOpened,
    }),
    [foldedGroups],
  );

  const unshown = useMemo(() => rowsOf(work, folds, undefined), [work, folds]);

  const hidden = useMemo(() => {
    const drawn = new Set(
      Object.values(unshown).flatMap((rows) =>
        rows.flatMap((row) =>
          row.kind === WORK_ROW.TASK ? row.agents.map(({ id }) => id) : [row.agent.id],
        ),
      ),
    );

    return new Set(
      [work.inProgress, work.waiting].flatMap(workAgentIds).filter((id) => !drawn.has(id)),
    );
  }, [work, unshown]);

  const shown = useSidebarOpen((open) => {
    const agentId = shownAgentOf(open);

    return agentId !== undefined && hidden.has(agentId) ? agentId : undefined;
  });

  const rows = useMemo(
    () => (shown === undefined ? unshown : rowsOf(work, folds, shown)),
    [shown, unshown, work, folds],
  );

  const drawnGroups = useMemo((): SidebarAgentGroups => {
    const holding = (section: SidebarWork<ListedAgent>["inProgress"]) =>
      section.managers.flatMap(({ manager, tasks }) => (tasks.length === 0 ? [] : [manager.id]));

    const inWork = new Set([...managers.map(({ id }) => id), ...(chief ? [chief.id] : [])]);
    const apart = [...byManager.keys()].filter((id) => !inWork.has(id));
    const busy = holding(work.inProgress);
    const opened = [...apart, ...holding(work.waiting)];

    const states = [
      ...busy.map((id) => folds.managerOpen(WORK_SECTION.IN_PROGRESS, id)),
      ...opened.map(foldedGroups.managerOpened),
    ];

    return {
      ...groups,
      byManager: new Map(apart.map((id) => [id, byManager.get(id) ?? NO_AGENTS])),
      everyOpen: states.every(Boolean),
      noneOpen: !states.some(Boolean),
      onOpenAll: (open) => {
        foldedGroups.setGroupsFolded(busy, !open);
        foldedGroups.setManagersOpened(opened, open);
      },
    };
  }, [groups, byManager, managers, chief, work, folds, foldedGroups]);

  return useMemo(
    () => ({
      work,
      folds,
      rows,
      groups: drawnGroups,
      toggleSection: (section) =>
        section === WORK_SECTION.IN_PROGRESS
          ? foldedGroups.toggle(section)
          : foldedGroups.toggleManager(section),
      toggleManager: (section, managerId) =>
        section === WORK_SECTION.IN_PROGRESS
          ? foldedGroups.toggle(managerId)
          : foldedGroups.toggleManager(managerId),
      toggleTask: foldedGroups.toggleTask,
    }),
    [work, folds, rows, drawnGroups, foldedGroups],
  );
}

export function workStandIns(drawn: SidebarWorkDrawn): ReadonlyMap<string, string> {
  return foldedTaskLeads(Object.values(drawn.rows).flat());
}

export function workWalked(drawn: SidebarWorkDrawn): readonly ListedAgent[] {
  return Object.values(drawn.rows).flatMap(workAgentsDrawn);
}

function WorkTaskRow({
  row,
  tasks,
  shown,
  place,
  nest,
  onToggle,
}: {
  row: Extract<Row, { kind: typeof WORK_ROW.TASK }>;
  tasks: SidebarTasksControl;
  shown: boolean;
  place: VirtualRowPlace;
  nest: ListRowNest | undefined;
  onToggle: () => void;
}): React.JSX.Element {
  const { taskId, agents, open } = row;
  const { waits, onOpen } = useContext(SidebarAgentRowsContext);
  const lead = useTaskListRow(useTaskListCollections().agents, row.agent.id) ?? row.agent;
  const task = useNamedTask(taskId, tasks.typedNames);
  const asked = machineAsksByAgent(useMachineAsks());
  const opened = useSidebarOpen((sidebar) => sidebar.opened);
  const onSelect = useSidebarOpen((sidebar) => sidebar.tasks.onSelect);

  const current = useSidebarOpen((sidebar) => {
    const agentId = shownAgentOf(sidebar);

    return !open && agents.some((agent) => agent.id === agentId);
  });

  return (
    <SidebarTaskListRow
      tasks={{ ...taskRowTab(tasks), shown }}
      taskId={taskId}
      handed={task}
      opened={opened}
      lead={lead}
      waits={agents.reduce((sum, { id }) => sum + (waits.get(id) ?? 0) + (asked.get(id) ?? 0), 0)}
      at={agentLastMovedAt(lead)}
      card={task === undefined ? null : taskCardOf({ ...tasks, onSelect }, task, undefined)}
      current={current}
      more={!useCoarsePointer()}
      place={place}
      nest={nest}
      depth={row.depth}
      fold={{
        open,
        onOpenChange: onToggle,
        label: `${TERM.AGENT.many} of ${task?.name ?? TERM.TASK.one}`,
      }}
      onOpen={() => onOpen(lead)}
    />
  );
}

function WorkRowDrawn({
  row,
  section,
  drawn,
  tasks,
  shown,
  place,
  nest,
}: {
  row: Row;
  section: WorkSectionKind;
  drawn: SidebarWorkDrawn;
  tasks: SidebarTasksControl;
  shown: boolean;
  place: VirtualRowPlace;
  nest: ListRowNest | undefined;
}): React.JSX.Element {
  const { onOpen } = useContext(SidebarAgentRowsContext);
  const { agent, depth } = row;

  if (row.kind === WORK_ROW.TASK) {
    return (
      <WorkTaskRow
        row={row}
        tasks={tasks}
        shown={shown}
        place={place}
        nest={nest}
        onToggle={() => drawn.toggleTask(row.taskId)}
      />
    );
  }

  if (row.kind === WORK_ROW.AGENT) {
    return (
      <SidebarCoderRow
        agent={agent}
        tasks={tasks}
        shown={shown}
        place={place}
        nest={nest}
        depth={depth}
        namedByTask={row.taskId}
      />
    );
  }

  if (isPendingManager(agent))
    return <PendingManagerRow agent={agent} place={place} nest={nest} depth={depth} />;

  return (
    <SidebarManagerRow
      agent={agent}
      tasks={tasks}
      shown={shown}
      place={place}
      nest={nest}
      depth={depth}
      holds={row.tasks > 0 && drawn.folds.sectionOpen(section)}
      folded={!row.open}
      repeats={row.repeats}
      taskCount={section === WORK_SECTION.WAITING && row.tasks > 0 ? row.tasks : undefined}
      onToggle={() => drawn.toggleManager(section, agent.id)}
      onOpen={() => onOpen(agent)}
    />
  );
}

const rowKey = (row: Row) => row.key;

function WorkRun({
  section,
  drawn,
  tasks,
  shown,
  runs,
  drops,
}: {
  section: WorkSectionKind;
  drawn: SidebarWorkDrawn;
  tasks: SidebarTasksControl;
  shown: boolean;
  runs: SidebarRunsPlace;
  drops: AgentDrops | undefined;
}): React.JSX.Element {
  const rows = drawn.rows[section];
  const keys = useMemo(() => rows.map(rowKey), [rows]);
  const nests = useMemo(() => nestsOf(rows), [rows]);
  const pressed = useRef(rows);

  const open = drawn.folds.sectionOpen(section);

  const drag = useRunRowDrag(undefined, {
    onDropOut:
      drops === undefined || !open
        ? undefined
        : (from, zone, at) => {
            const row = pressed.current[from];

            if (row === undefined || row.kind === WORK_ROW.TASK || isPendingManager(row.agent))
              return;
            drops.onDropOut(row.agent, zone, at);
          },
    onCarried: drops?.onCarried,
    carries: (at) => rows[at]?.kind !== WORK_ROW.TASK,
  });

  return (
    <ReplayMask>
      <SidebarRun
        place={runs}
        keys={keys}
        onPointerDown={
          drag === undefined
            ? undefined
            : (event) => {
                pressed.current = rows;
                drag(event);
              }
        }
      >
        {(index, place) => {
          const row = rows[index];

          return row === undefined ? null : (
            <WorkRowDrawn
              key={row.key}
              row={row}
              section={section}
              drawn={drawn}
              tasks={tasks}
              shown={shown}
              place={place}
              nest={nests[index]}
            />
          );
        }}
      </SidebarRun>
    </ReplayMask>
  );
}

function WorkSectionGroup({
  section,
  count,
  drawn,
  actions,
  drops,
  ...run
}: {
  section: WorkSectionKind;
  count: number;
  drawn: SidebarWorkDrawn;
  tasks: SidebarTasksControl;
  shown: boolean;
  runs: SidebarRunsPlace;
  drops: AgentDrops | undefined;
  actions?: React.ReactNode;
}): React.JSX.Element {
  const phone = usePhoneRoom();
  const label = WORK_SECTION_HEAD[section];
  const open = drawn.folds.sectionOpen(section);

  const rows =
    drawn.rows[section].length === 0 ? null : (
      <WorkRun section={section} drawn={drawn} drops={drops} {...run} />
    );

  return (
    <m.nav
      layout="position"
      className="sidebar-group"
      aria-label={label}
      data-row-drop={drops === undefined ? undefined : MANAGERS_DROP_ZONE}
    >
      <GroupHeader
        {...sidebarHead(
          { folded: !open, onToggle: () => drawn.toggleSection(section), count, noun: TERM.TASK },
          phone,
        )}
        look={GROUP_LOOK.ROW}
        count={{ value: count, noun: count === 1 ? TERM.TASK.one : TERM.TASK.many }}
        label={label}
        standing={open ? undefined : rows}
        actions={actions}
      >
        {open ? rows : null}
      </GroupHeader>
    </m.nav>
  );
}

export function SidebarWorkSections({
  drawn,
  tasks,
  tops,
  chiefStands,
  drops,
  inSight,
  runs,
  newSection,
  foldered,
  onOpen,
}: {
  drawn: SidebarWorkDrawn;
  tasks: SidebarTasksControl;
  tops: ManagerTops;
  chiefStands: boolean;
  drops: AgentDrops | undefined;
  inSight: boolean;
  runs: SidebarRunsPlace;
  newSection:
    | { readonly ref: RefObject<HTMLButtonElement | null>; readonly onAsk: () => void }
    | undefined;
  foldered: boolean;
  onOpen: (agentId: string, home?: string, landed?: () => void) => void;
}): React.JSX.Element | null {
  const askNewManager = useRef<() => void>(() => undefined);
  const groups = useContext(SidebarAgentGroupsContext);

  if (!tops.listed) return null;

  const { inProgress, waiting } = drawn.work;
  const shown = tasks.shown && inSight;
  const run = { drawn, tasks, shown, runs, drops };
  const firstManager = !chiefStands && tops.none && !foldered;
  const heads = !chiefStands && !firstManager;

  const actions = heads ? (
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
      <ManagerViewOptions shown={shown} control={tops.sorting} groups={groups} />
    </>
  ) : undefined;

  return (
    <>
      {firstManager ? (
        <m.nav
          layout="position"
          className="sidebar-group"
          aria-label={SIDEBAR_AGENT_HEAD.MANAGERS}
          data-row-drop={drops === undefined ? undefined : MANAGERS_DROP_ZONE}
        >
          <NavItem icon={<PlusIcon />} onClick={() => askNewManager.current()}>
            {NEW_MANAGER}
          </NavItem>
        </m.nav>
      ) : null}
      {inProgress.count > 0 || heads ? (
        <WorkSectionGroup
          section={WORK_SECTION.IN_PROGRESS}
          count={inProgress.count}
          actions={actions}
          {...run}
        />
      ) : null}
      {waiting.count > 0 ? (
        <WorkSectionGroup section={WORK_SECTION.WAITING} count={waiting.count} {...run} />
      ) : null}
      {chiefStands ? null : <NewManagerCard tasks={tasks} asking={askNewManager} onOpen={onOpen} />}
    </>
  );
}
