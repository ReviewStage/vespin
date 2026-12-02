/**
 * sidebar-agent-rows.tsx -- one agent as a row of the sidebar, a Manager's with the agents that work under it nested beneath, and the run every list of the sidebar's agents draws them in.
 *
 * The sidebar lists agents, not tasks (`@repo/features/sidebar-agents-model`).
 * Every agent's row is an `AgentListRow` in the sidebar's look, so its menu,
 * rename, pin, Move to section, unread weight, and pull request chip are the
 * row's own wherever it is drawn: Pinned, a section, Managers, or Other
 * agents. A Manager's row opens its page and wears a fold over the agents
 * working under it (`SidebarAgentGroups.byManager`), open until folded, the
 * fold kept on this device (`folded-groups.ts`); folded, the agent the window
 * shows still stands under it. Any other agent's row opens its tab on its
 * task, says how many of its threads wait on the reader, names its pull
 * request, and is marked while its tab stands open; like a Manager's, it
 * says nothing of where it runs, so its name keeps the room. A list is a run of these
 * rows (`AgentRun`): each list's own agents at the top, in its order, each
 * Manager's agents nested after it, a row dragged among the list's own or
 * out of it into Pinned, a section, or Managers.
 */

import type { AgentPullRequest, ListedAgent } from "@repo/features/agent-wire";
import { pullRequestAddressOf } from "@repo/features/link-grammar";
import { agentLastMovedAt } from "@repo/features/task-agents-model";
import { isManager } from "@repo/features/workspace-managers-model";
import type { ListRowFold, ListRowNest } from "@repo/ui";
import { agentTab, changesTab, sameTab } from "@repo/ui/tab-strip-model";
import type { VirtualRowPlace } from "@repo/ui/virtual-rows";
import { createContext, memo, useContext, useMemo, useRef } from "react";
import { useCoarsePointer } from "../coarse-pointer.js";
import { useSteadyDoor } from "../steady-door.js";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { AgentCard, listedRowSubject } from "../tasks/agent-ref.js";
import { sameForManagers, useManagerAgents } from "../tasks/workspace-managers.js";
import { AGENT_ROW_LOOK, AgentListRow } from "./agent-list-row.js";
import { ManagerRow } from "./manager-row.js";
import { movedBeside, nestsOf } from "./nested-rows.js";
import { RowPlaced, useRowMoveKeys, useRowPlaces } from "./row-moves.js";
import { type SidebarTasksControl, useSidebarOpen } from "./sidebar-open.js";
import { SidebarRun, type SidebarRunsPlace } from "./sidebar-run.js";
import { useRunRowDrag } from "./use-row-drag.js";

/** What the fold over a Manager's agents is called, before its name. */
const AGENTS_OF = "Agents of";

/** What every agent row of the sidebar reads beside its own agent, the column's, handed once to them all. */
export interface SidebarAgentGroups {
  /** The agents standing under each Manager (`sidebarAgentGroups`), by its id. */
  readonly byManager: ReadonlyMap<string, readonly ListedAgent[]>;
  /** Whether a Manager's agents stand folded under its row, by its id. */
  readonly folded: (managerId: string) => boolean;
  readonly onToggle: (managerId: string) => void;
  /** The agent the window shows, which stands under a fold. */
  readonly shown: string | undefined;
  /** Whether the open agent's row is marked: only while its own place stands on the Tasks tab. */
  readonly marking: boolean;
  /** The pull request each agent opened, which its row names. */
  readonly pullRequests: ReadonlyMap<string, AgentPullRequest>;
  /** How many threads of each agent wait on the reader. */
  readonly waits: ReadonlyMap<string, number>;
  /** Opens an agent: a Manager's page, or another agent's tab on its task. */
  readonly onOpen: (agent: ListedAgent) => void;
}

/** No groups, before the column hands its own. */
const NO_GROUPS: SidebarAgentGroups = {
  byManager: new Map(),
  folded: () => false,
  onToggle: () => undefined,
  shown: undefined,
  marking: false,
  pullRequests: new Map(),
  waits: new Map(),
  onOpen: () => undefined,
};

/** Where the column hands its rows the groups. */
export const SidebarAgentGroupsContext = createContext<SidebarAgentGroups>(NO_GROUPS);

/** One row of an agent list: the agent, and how deep it stands, a Manager's agent nested under it at one. */
export interface SidebarAgentEntry {
  readonly agent: ListedAgent;
  readonly depth: number;
}

/** No agents nested, the same list each time. */
const NONE: readonly ListedAgent[] = [];

/** The agents nested under `manager`'s row: all of them while it and its group stand open, the shown one alone while either is folded. */
function nestedUnder(
  manager: ListedAgent,
  groups: SidebarAgentGroups,
  groupFolded: boolean,
): readonly ListedAgent[] {
  if (!isManager(manager)) return NONE;
  const agents = groups.byManager.get(manager.id) ?? NONE;

  return groupFolded || groups.folded(manager.id)
    ? agents.filter((agent) => agent.id === groups.shown)
    : agents;
}

/** Whether a top row stands under its group's fold: the agent the window shows, or a Manager with that agent under it. Every folded list, and the walk, read this one rule. */
export function standsUnderFold(agent: ListedAgent, groups: SidebarAgentGroups): boolean {
  return (
    agent.id === groups.shown ||
    (groups.byManager.get(agent.id) ?? NONE).some((each) => each.id === groups.shown)
  );
}

/**
 * The rows a list draws of `tops`, its own agents in its order: each, then
 * the agents nested under it where it is a Manager. Under its group's fold
 * (`groupFolded`), a Manager standing there nests only the agent the window
 * shows, as its own fold does.
 */
export function withNested(
  tops: readonly ListedAgent[],
  groups: SidebarAgentGroups,
  groupFolded = false,
): SidebarAgentEntry[] {
  return tops.flatMap((agent) => [
    { agent, depth: 0 },
    ...nestedUnder(agent, groups, groupFolded).map((nested) => ({ agent: nested, depth: 1 })),
  ]);
}

/**
 * One Manager as a row of agents, an `AgentListRow` saying nothing of where
 * it runs, its press opening its page, marked where its page stands open,
 * and folding the agents under it where any stand.
 */
function SidebarManagerRow({
  agent,
  tasks,
  shown,
  place,
  nest,
  groupFolded,
  onOpen,
}: {
  agent: ListedAgent;
  tasks: SidebarTasksControl;
  /** Whether it stands under its group's fold, where its own fold is offered no press, since the group's holds its agents. */
  groupFolded: boolean;
  /** Whether the row is in sight, which its menu asks on. */
  shown: boolean;
  /** Where it stands in its list's run, where the list draws only the rows near the view (`SidebarRun`). */
  place?: VirtualRowPlace | undefined;
  /** Where it stands among the rows nested beside it. */
  nest?: ListRowNest | undefined;
  onOpen: (agentId: string) => void;
}): React.JSX.Element {
  const more = !useCoarsePointer();
  const groups = useContext(SidebarAgentGroupsContext);
  // Note that the row acts through the window's agents control as it stands, which moves as a task opens, so it reads it itself rather than the sidebar handing it on (`sidebar-open.tsx`).
  const agents = useManagerAgents(useSidebarOpen((open) => open.tasks.agents, sameForManagers));
  // Note that the press stands across draws, because the column hands one made anew on each, and the row holds while what it is handed does (`ManagerRow`).
  const open = useSteadyDoor(onOpen);
  const toggle = useSteadyDoor(() => groups.onToggle(agent.id));
  const folded = groups.folded(agent.id);
  const holds = !groupFolded && (groups.byManager.get(agent.id)?.length ?? 0) > 0;

  const fold = useMemo(
    (): ListRowFold | undefined =>
      holds
        ? {
            open: !folded,
            onOpenChange: (asked) => {
              if (asked === folded) toggle();
            },
            label: `${AGENTS_OF} ${agent.title ?? agent.model}`,
          }
        : undefined,
    [holds, folded, toggle, agent.title, agent.model],
  );

  return (
    <ManagerRow
      agent={agent}
      agents={agents}
      me={tasks.me}
      shown={shown}
      more={more}
      current={agent.id === tasks.agentView.agentId}
      chosen={undefined}
      place={place}
      nest={nest}
      fold={fold}
      look={AGENT_ROW_LOOK.SIDEBAR}
      onOpen={open}
    />
  );
}

/**
 * Any agent but a Manager as a row of the sidebar: its own agent read by its
 * id, so a step of its turn draws this row alone; its waiting threads, its
 * pull request, and where it runs; marked while its tab stands open on its
 * task, or its page where it stands on none. Held while what it is handed
 * does (`memo`).
 */
const SidebarCoderRow = memo(function SidebarCoderRow({
  agent: handed,
  tasks,
  shown,
  place,
  nest,
  depth,
}: {
  agent: ListedAgent;
  tasks: SidebarTasksControl;
  shown: boolean;
  place: VirtualRowPlace | undefined;
  nest: ListRowNest | undefined;
  depth: number;
}): React.JSX.Element {
  const agent = useTaskListRow(useTaskListCollections().agents, handed.id) ?? handed;
  const groups = useContext(SidebarAgentGroupsContext);
  const control = useManagerAgents(useSidebarOpen((open) => open.tasks.agents, sameForManagers));
  const more = !useCoarsePointer();
  const { taskId, id } = agent;
  const { marking } = groups;

  const current = useSidebarOpen(
    (open) =>
      open.tasks.agentView.agentId === id ||
      (marking &&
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

  // The pull request's chip opens its Pull request tab on the agent's task, as the agent's row on a person's page does.
  const openPullRequest = () => {
    const url = pullRequest?.url;
    const address = url === undefined ? undefined : pullRequestAddressOf(url);

    if (taskId === null || address === undefined) open();
    else tasks.onShowPanelTab(taskId, changesTab(address));
  };

  return (
    <AgentListRow
      agent={agent}
      agents={control}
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
});

/** One row of an agent list, a Manager's or another agent's, at its depth. */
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
  /** Whether the list is in sight, which a row's menu asks on. */
  shown: boolean;
  place: VirtualRowPlace | undefined;
  nest: ListRowNest | undefined;
  /** Whether its list is a folded group's standing rows. */
  groupFolded: boolean;
}): React.JSX.Element {
  const groups = useContext(SidebarAgentGroupsContext);
  const { agent, depth } = entry;

  // Note that the row stands in the run bare, wrapped in nothing, because the run counts its rows as its own items; the row masks its name itself.
  return isManager(agent) ? (
    <SidebarManagerRow
      agent={agent}
      tasks={tasks}
      shown={shown}
      place={place}
      nest={nest}
      groupFolded={groupFolded}
      onOpen={() => groups.onOpen(agent)}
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

/** A row's key in a run: its agent's id, since a list draws an agent once, a nested one never also at its top. */
function entryKey(entry: SidebarAgentEntry): string {
  return entry.agent.id;
}

/** No depth, read off an entry, for the nest helpers. */
const depthOf = (entry: SidebarAgentEntry) => ({ depth: entry.depth });

/**
 * A list of the sidebar's agents as one run (`SidebarRun`): `tops`, its own
 * agents in its order, each Manager's agents nested after it. A row at the
 * top moves among the others by a drag or Move up and Move down where the
 * list keeps an order (`onMove`, counted among `tops`); any row is dragged
 * out of it into another list (`onDropOut`).
 */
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
  /** Whether the list is in sight, which a row's menu asks on. */
  shown: boolean;
  runs: SidebarRunsPlace;
  /** Whether a row carried in from another list lands at a place among these. */
  drops: boolean;
  /** Stands the top row at `from` at `to`; none where the list keeps its own order. */
  onMove: ((from: number, to: number) => void) | undefined;
  /** Hears a row let go over another list, by its zone, at the place among its rows it lands at; none where a row stays. */
  onDropOut: ((agent: ListedAgent, zone: string, at: number) => void) | undefined;
  /** Hears a row lifted into a drag and that drag ended. */
  onCarried?: ((carried: boolean) => void) | undefined;
  /** Whether these are the rows a folded group leaves standing, whose Managers nest only the agent shown. */
  folded?: boolean | undefined;
}): React.JSX.Element {
  const groups = useContext(SidebarAgentGroupsContext);
  const entries = useMemo(() => withNested(tops, groups, folded), [tops, groups, folded]);
  const keys = useMemo(() => entries.map(entryKey), [entries]);
  const depths = entries.map(depthOf);
  const nests = nestsOf(depths);
  const topAt = new Map(tops.map((agent, at) => [agent.id, at]));

  // The rows as they stood when a row was pressed, so a drop acts on the agent picked even where a live update moved the rows since.
  const pressed = useRef<readonly SidebarAgentEntry[]>(entries);

  // Note that a move counts the rows drawn, nested ones among them, so a row lands beside the top row it was let go among; the landing is read among the rows as they stand now, since the run reads the slot from the row drawn there.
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
    // The source is the row pressed, read among the rows as they stood at the press.
    onMove === undefined ? undefined : (from, to) => moveAgent(pressed.current[from]?.agent.id, to),
    {
      onDropOut:
        onDropOut === undefined
          ? undefined
          : (from, zone, at) => {
              const entry = pressed.current[from];

              if (entry !== undefined) onDropOut(entry.agent, zone, at);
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
