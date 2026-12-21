import type { AgentPullRequest, ListedAgent } from "@repo/features/agent-wire";
import { pullRequestAddressOf } from "@repo/features/link-grammar";
import { isPendingManager } from "@repo/features/pending-managers-model";
import { agentLastMovedAt } from "@repo/features/task-agents-model";
import { isChiefOfStaff, isManager } from "@repo/features/workspace-managers-model";
import { APP_COMMAND, APP_SHORTCUTS } from "@repo/settings/shortcuts";
import {
  commandKeyshortcuts,
  type ListRowFold,
  type ListRowNest,
  type ListRowShortcut,
  Shortcut,
} from "@repo/ui";
import { agentTab, changesTab, sameTab } from "@repo/ui/tab-strip-model";
import { useInlineRename } from "@repo/ui/use-inline-rename";
import type { VirtualRowPlace } from "@repo/ui/virtual-rows";
import { useMutation } from "@tanstack/react-query";
import { createContext, memo, useContext, useMemo, useRef } from "react";
import { useCoarsePointer } from "../coarse-pointer.js";
import { PendingManagerRow } from "../entities/pending-manager-row.js";
import { renameWrite } from "../rename-write.js";
import { useSteadyDoor } from "../steady-door.js";
import { useNamedTask, useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { AgentCard, listedRowSubject } from "../tasks/agent-ref.js";
import { TASK_RENAME_TERMS, useTaskRename } from "../tasks/task-rename.js";
import { sameForManagers, useManagerAgents } from "../tasks/workspace-managers.js";
import type { MenuEntry } from "./action-menu.js";
import { AGENT_ROW_LOOK, AgentListRow, type AgentRowTask } from "./agent-list-row.js";
import { ManagerRow } from "./manager-row.js";
import { movedBeside, nestsOf } from "./nested-rows.js";
import { RowPlaced, useRowMoveKeys, useRowPlaces } from "./row-moves.js";
import { type SidebarTasksControl, useSidebarOpen } from "./sidebar-open.js";
import { SidebarRun, type SidebarRunsPlace } from "./sidebar-run.js";
import { useRunRowDrag } from "./use-row-drag.js";

const AGENTS_OF = "Agents of";

const CHIEF_OF_STAFF_SHORTCUT: ListRowShortcut = {
  chord: <Shortcut chord={APP_SHORTCUTS[APP_COMMAND.HOME].chord} />,
  keys: commandKeyshortcuts(APP_COMMAND.HOME),
};

export interface SidebarAgentRows {
  readonly pullRequests: ReadonlyMap<string, AgentPullRequest>;
  readonly waits: ReadonlyMap<string, number>;
  readonly onOpen: (agent: ListedAgent) => void;
}

export interface SidebarAgentGroups {
  readonly byManager: ReadonlyMap<string, readonly ListedAgent[]>;
  readonly folded: (managerId: string) => boolean;
  readonly onToggle: (managerId: string) => void;
  readonly everyOpen: boolean;
  readonly noneOpen: boolean;
  readonly onOpenAll: (open: boolean) => void;
  readonly shown: string | undefined;
  readonly rows: SidebarAgentRows;
}

const NO_ROWS: SidebarAgentRows = {
  pullRequests: new Map(),
  waits: new Map(),
  onOpen: () => undefined,
};

const NO_GROUPS: SidebarAgentGroups = {
  byManager: new Map(),
  folded: () => true,
  onToggle: () => undefined,
  everyOpen: false,
  noneOpen: true,
  onOpenAll: () => undefined,
  shown: undefined,
  rows: NO_ROWS,
};

export const SidebarAgentGroupsContext = createContext<SidebarAgentGroups>(NO_GROUPS);

export const ChiefOfStaffWorkContext = createContext<readonly MenuEntry[] | undefined>(undefined);

export const SidebarAgentRowsContext = createContext<SidebarAgentRows>(NO_ROWS);

export function SidebarAgentContexts({
  groups,
  children,
}: {
  groups: SidebarAgentGroups;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <SidebarAgentGroupsContext value={groups}>
      <SidebarAgentRowsContext value={groups.rows}>{children}</SidebarAgentRowsContext>
    </SidebarAgentGroupsContext>
  );
}

export interface SidebarAgentEntry {
  readonly agent: ListedAgent;
  readonly depth: number;
}

const NONE: readonly ListedAgent[] = [];

const NO_RAILS: readonly boolean[] = [];

const DEEPEST = 2;

function holdsShown(agent: ListedAgent, groups: SidebarAgentGroups, depth = 0): boolean {
  return (
    agent.id === groups.shown ||
    (depth < DEEPEST &&
      (groups.byManager.get(agent.id) ?? NONE).some((each) => holdsShown(each, groups, depth + 1)))
  );
}

function nestedUnder(
  manager: ListedAgent,
  groups: SidebarAgentGroups,
  folded: boolean,
  depth: number,
): SidebarAgentEntry[] {
  if (!isManager(manager) || depth > DEEPEST) return [];
  const agents = groups.byManager.get(manager.id) ?? NONE;
  const hides = folded || groups.folded(manager.id);
  const drawn = hides ? agents.filter((agent) => holdsShown(agent, groups, depth)) : agents;

  return drawn.flatMap((agent) => [
    { agent, depth },
    ...nestedUnder(agent, groups, hides, depth + 1),
  ]);
}

export function standsUnderFold(agent: ListedAgent, groups: SidebarAgentGroups): boolean {
  return holdsShown(agent, groups);
}

export function withNested(
  tops: readonly ListedAgent[],
  groups: SidebarAgentGroups,
  groupFolded = false,
): SidebarAgentEntry[] {
  return tops.flatMap((agent) => [
    { agent, depth: 0 },
    ...nestedUnder(agent, groups, groupFolded, 1),
  ]);
}

export function SidebarManagerRow({
  agent,
  tasks,
  shown,
  place,
  nest,
  depth,
  holds,
  folded,
  repeats = false,
  taskCount,
  onToggle,
  onOpen,
}: {
  agent: ListedAgent;
  tasks: SidebarTasksControl;
  depth: number;
  holds: boolean;
  folded: boolean;
  repeats?: boolean | undefined;
  taskCount?: number | undefined;
  onToggle: () => void;
  shown: boolean;
  place?: VirtualRowPlace | undefined;
  nest?: ListRowNest | undefined;
  onOpen: (agentId: string) => void;
}): React.JSX.Element {
  const more = !useCoarsePointer();
  const groups = useContext(SidebarAgentGroupsContext);
  const agents = useManagerAgents(useSidebarOpen((open) => open.tasks.agents, sameForManagers));
  const open = useSteadyDoor(onOpen);
  const toggle = useSteadyDoor(onToggle);
  const openAll = useSteadyDoor((open: boolean) => groups.onOpenAll(open));
  const current = useSidebarOpen((open) => !repeats && open.tasks.agentView.agentId === agent.id);
  const chief = isChiefOfStaff(agent);
  const chiefWork = useContext(ChiefOfStaffWorkContext);

  const fold = useMemo(
    (): ListRowFold | undefined =>
      holds
        ? {
            open: !folded,
            onOpenChange: (asked) => {
              if (asked === folded) toggle();
            },
            onOpenAll: openAll,
            label: `${AGENTS_OF} ${agent.title ?? agent.model}`,
          }
        : undefined,
    [holds, folded, toggle, openAll, agent.title, agent.model],
  );

  return (
    <ManagerRow
      agent={agent}
      agents={agents}
      me={tasks.me}
      shown={shown}
      more={more}
      current={current}
      chosen={undefined}
      place={place}
      nest={nest}
      depth={depth}
      fold={fold}
      look={AGENT_ROW_LOOK.SIDEBAR}
      work={chief && !repeats ? chiefWork : undefined}
      shortcut={chief && !repeats ? CHIEF_OF_STAFF_SHORTCUT : undefined}
      taskCount={taskCount}
      onOpen={open}
    />
  );
}

interface SidebarCoderRowProps {
  agent: ListedAgent;
  tasks: SidebarTasksControl;
  shown: boolean;
  place: VirtualRowPlace | undefined;
  nest: ListRowNest | undefined;
  depth: number;
  namedByTask?: string | undefined;
}

function sameRails(was: ListRowNest | undefined, now: ListRowNest | undefined): boolean {
  const before = was?.rails ?? NO_RAILS;
  const after = now?.rails ?? NO_RAILS;

  return before.length === after.length && before.every((rail, at) => rail === after[at]);
}

function sameNest(was: ListRowNest | undefined, now: ListRowNest | undefined): boolean {
  return (
    was === now ||
    (was?.position === now?.position && was?.size === now?.size && sameRails(was, now))
  );
}

function sameCoderRow(was: SidebarCoderRowProps, now: SidebarCoderRowProps): boolean {
  return (
    was.agent === now.agent &&
    was.tasks === now.tasks &&
    was.shown === now.shown &&
    was.place === now.place &&
    was.depth === now.depth &&
    was.namedByTask === now.namedByTask &&
    sameNest(was.nest, now.nest)
  );
}

function NamedByTask({
  taskId,
  tasks,
  children,
}: {
  taskId: string;
  tasks: SidebarTasksControl;
  children: (task: AgentRowTask | undefined) => React.JSX.Element;
}): React.JSX.Element {
  const task = useNamedTask(taskId, tasks.typedNames);
  const renaming = useMutation(useTaskRename(tasks.typedNamesNow));
  const rename = useInlineRename(taskId, renameWrite(renaming, TASK_RENAME_TERMS));

  return children(
    task === undefined ? undefined : { name: task.name, status: task.status, rename },
  );
}

export const SidebarCoderRow = memo(function SidebarCoderRow({
  agent: handed,
  tasks,
  shown,
  place,
  nest,
  depth,
  namedByTask,
}: SidebarCoderRowProps): React.JSX.Element {
  const agent = useTaskListRow(useTaskListCollections().agents, handed.id) ?? handed;
  const groups = useContext(SidebarAgentRowsContext);
  const control = useManagerAgents(useSidebarOpen((open) => open.tasks.agents, sameForManagers));
  const more = !useCoarsePointer();
  const { taskId, id } = agent;

  const current = useSidebarOpen(
    (open) =>
      open.tasks.agentView.agentId === id ||
      (open.marking &&
        taskId !== null &&
        open.tasks.boundFor === taskId &&
        sameTab(open.tasks.mainTabs.tab, agentTab(id))),
  );

  const at = agentLastMovedAt(agent);
  const { pullRequests } = groups;

  const subject = listedRowSubject(agent, at, {
    models: control.models,
    me: tasks.me,
    pullRequests,
  });

  const pullRequest = pullRequests.get(id);
  const open = () => groups.onOpen(agent);

  const openPullRequest = () => {
    const url = pullRequest?.url;
    const address = url === undefined ? undefined : pullRequestAddressOf(url);

    if (taskId === null || address === undefined) open();
    else tasks.onShowPanelTab(taskId, changesTab(address));
  };

  const row = (task: AgentRowTask | undefined) => (
    <AgentListRow
      agent={agent}
      agents={control}
      task={task}
      shown={shown}
      subject={subject}
      at={at}
      card={<AgentCard subject={subject} models={control.models} />}
      pullRequest={pullRequest}
      waits={groups.waits.get(id) ?? 0}
      chosen={undefined}
      place={place}
      nest={nest}
      depth={depth}
      more={more}
      current={current}
      runsOn={false}
      look={AGENT_ROW_LOOK.SIDEBAR}
      onPress={open}
      onOpenPullRequest={openPullRequest}
    />
  );

  return namedByTask === undefined ? (
    row(undefined)
  ) : (
    <NamedByTask taskId={namedByTask} tasks={tasks}>
      {row}
    </NamedByTask>
  );
}, sameCoderRow);

function SidebarAgentEntryRow({
  entry,
  tasks,
  shown,
  place,
  nest,
  groupFolded,
}: {
  entry: SidebarAgentEntry;
  tasks: SidebarTasksControl;
  shown: boolean;
  place: VirtualRowPlace | undefined;
  nest: ListRowNest | undefined;
  groupFolded: boolean;
}): React.JSX.Element {
  const rows = useContext(SidebarAgentRowsContext);
  const groups = useContext(SidebarAgentGroupsContext);
  const { agent, depth } = entry;

  if (isPendingManager(agent))
    return <PendingManagerRow agent={agent} place={place} nest={nest} depth={depth} />;

  return isManager(agent) ? (
    <SidebarManagerRow
      agent={agent}
      tasks={tasks}
      shown={shown}
      place={place}
      nest={nest}
      depth={depth}
      holds={!groupFolded && (groups.byManager.get(agent.id)?.length ?? 0) > 0}
      folded={groups.folded(agent.id)}
      onToggle={() => groups.onToggle(agent.id)}
      onOpen={() => rows.onOpen(agent)}
    />
  ) : (
    <SidebarCoderRow
      agent={agent}
      tasks={tasks}
      shown={shown}
      place={place}
      nest={nest}
      depth={depth}
    />
  );
}

function entryKey(entry: SidebarAgentEntry): string {
  return entry.agent.id;
}

const depthOf = (entry: SidebarAgentEntry) => ({ depth: entry.depth });

export function AgentRun({
  tops,
  tasks,
  shown,
  runs,
  drops,
  onMove,
  onDropOut,
  onCarried,
  folded = false,
}: {
  tops: readonly ListedAgent[];
  tasks: SidebarTasksControl;
  shown: boolean;
  runs: SidebarRunsPlace;
  drops: boolean;
  onMove: ((from: number, to: number) => void) | undefined;
  onDropOut: ((agent: ListedAgent, zone: string, at: number) => void) | undefined;
  onCarried?: ((carried: boolean) => void) | undefined;
  folded?: boolean | undefined;
}): React.JSX.Element {
  const groups = useContext(SidebarAgentGroupsContext);
  const entries = useMemo(() => withNested(tops, groups, folded), [tops, groups, folded]);
  const keys = useMemo(() => entries.map(entryKey), [entries]);
  const depths = entries.map(depthOf);
  const nests = nestsOf(depths);
  const topAt = new Map(tops.map((agent, at) => [agent.id, at]));

  const pressed = useRef<readonly SidebarAgentEntry[]>(entries);

  const moveAgent = (agentId: string | undefined, to: number) => {
    const from = entries.findIndex((entry) => entry.agent.id === agentId);
    const beside = from < 0 ? undefined : movedBeside(depths, from, to);
    const by = beside === undefined ? undefined : entries[beside];
    const fromTop = agentId === undefined ? undefined : topAt.get(agentId);
    const toTop = by === undefined ? undefined : topAt.get(by.agent.id);

    if (onMove !== undefined && fromTop !== undefined && toTop !== undefined)
      onMove(fromTop, toTop);
  };

  const move =
    onMove === undefined
      ? undefined
      : (from: number, to: number) => moveAgent(entries[from]?.agent.id, to);

  const drag = useRunRowDrag(
    onMove === undefined ? undefined : (from, to) => moveAgent(pressed.current[from]?.agent.id, to),
    {
      onDropOut:
        onDropOut === undefined
          ? undefined
          : (from, zone, at) => {
              const entry = pressed.current[from];

              if (entry !== undefined && !isPendingManager(entry.agent)) {
                onDropOut(entry.agent, zone, at);
              }
            },
      onCarried,
    },
  );

  const press =
    drag === undefined
      ? undefined
      : (event: React.PointerEvent<HTMLElement>) => {
          pressed.current = entries;
          drag(event);
        };

  const moveKeys = useRowMoveKeys(move);
  const keptPlace = useRowPlaces();

  const placeOf = (entry: SidebarAgentEntry, key: string) => {
    const at = entry.depth === 0 ? topAt.get(entry.agent.id) : undefined;

    return keptPlace(
      key,
      onMove === undefined || at === undefined ? undefined : { at, count: tops.length, onMove },
    );
  };

  return (
    <SidebarRun place={runs} keys={keys} drops={drops} onPointerDown={press} block={moveKeys}>
      {(index, place) => {
        const entry = entries[index];
        const key = keys[index];

        if (entry === undefined || key === undefined) return null;

        return (
          <RowPlaced key={key} place={placeOf(entry, key)}>
            <SidebarAgentEntryRow
              entry={entry}
              tasks={tasks}
              shown={shown}
              place={place}
              nest={nests[index]}
              groupFolded={folded}
            />
          </RowPlaced>
        );
      }}
    </SidebarRun>
  );
}
