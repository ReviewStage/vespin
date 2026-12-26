import { AGENT_KIND, type ListedAgent, MANAGER_ROLE } from "@repo/features/agent-wire";
import {
  chiefOfStaffOf,
  isManager,
  managerChoicesOf,
  workspaceManagersOf,
} from "@repo/features/workspace-managers-model";
import { and, type Collection, eq, isNull, useLiveQuery } from "@tanstack/react-db";
import { useQueryClient } from "@tanstack/react-query";
import { Struct } from "effect";
import { useCallback, useMemo, useSyncExternalStore } from "react";
import { useTaskListCollections } from "../task-list-collections.js";
import {
  type AgentsControl,
  placeAgents,
  readAgentById,
  type TaskAgentsControl,
} from "./use-agents.js";

const NO_MANAGERS: readonly ListedAgent[] = [];

const NOTHING_TO_STOP = (): void => {};

interface WorkspaceManagers {
  readonly managers: readonly ListedAgent[] | undefined;
}

interface ManagerIndex {
  readonly held: Map<string, ListedAgent>;
  readonly heard: Map<string, Set<() => void>>;
  readonly listed: Map<string, readonly ListedAgent[]>;
}

const managerIndexes = new WeakMap<Collection<ListedAgent, string>, ManagerIndex>();

function byId(one: ListedAgent, other: ListedAgent): number {
  return one.id < other.id ? -1 : one.id > other.id ? 1 : 0;
}

function heldAsManager(agent: ListedAgent | undefined): agent is ListedAgent {
  return agent !== undefined && isManager(agent) && agent.archivedAt === undefined;
}

function fileManager(
  index: ManagerIndex,
  key: string,
  agent: ListedAgent | undefined,
  moved: Set<string>,
): void {
  const was = index.held.get(key);
  const now = heldAsManager(agent) ? agent : undefined;

  if (was === now) return;

  if (now === undefined) index.held.delete(key);
  else index.held.set(key, now);

  if (was !== undefined) moved.add(was.workspaceId);

  if (now !== undefined) moved.add(now.workspaceId);
}

function tellManagersMoved(index: ManagerIndex, moved: Iterable<string>): void {
  for (const workspaceId of moved) {
    index.listed.delete(workspaceId);

    for (const heard of index.heard.get(workspaceId) ?? []) heard();
  }
}

function managerIndexOf(agents: Collection<ListedAgent, string>): ManagerIndex {
  const known = managerIndexes.get(agents);

  if (known !== undefined) return known;
  const index: ManagerIndex = { held: new Map(), heard: new Map(), listed: new Map() };

  for (const [key, agent] of agents.entries()) fileManager(index, key, agent, new Set());
  agents.subscribeChanges(
    (changes) => {
      const moved = new Set<string>();

      for (const change of changes) {
        fileManager(index, change.key, change.type === "delete" ? undefined : change.value, moved);
      }

      tellManagersMoved(index, moved);
    },
    { includeInitialState: false },
  );
  agents.onFirstReady(() => tellManagersMoved(index, [...index.heard.keys()]));
  managerIndexes.set(agents, index);

  return index;
}

function listenToManagers(
  agents: Collection<ListedAgent, string>,
  workspaceId: string,
  heard: () => void,
): () => void {
  const index = managerIndexOf(agents);
  const listeners = index.heard.get(workspaceId) ?? new Set<() => void>();
  index.heard.set(workspaceId, listeners.add(heard));

  return () => {
    listeners.delete(heard);

    if (listeners.size === 0) index.heard.delete(workspaceId);
  };
}

function managersHeld(
  agents: Collection<ListedAgent, string>,
  workspaceId: string,
): readonly ListedAgent[] | undefined {
  if (!agents.isReady()) return undefined;
  const index = managerIndexOf(agents);
  const known = index.listed.get(workspaceId);

  if (known !== undefined) return known;

  const listed = [...index.held.values()]
    .filter((agent) => agent.workspaceId === workspaceId)
    .toSorted(byId);

  index.listed.set(workspaceId, listed);

  return listed;
}

function useEligibleManagers(
  workspaceId: string | undefined,
  listed: boolean,
  carried: boolean,
): readonly ListedAgent[] | undefined {
  const { agents } = useTaskListCollections();
  const reads = listed && carried ? workspaceId : undefined;

  const subscribe = useCallback(
    (heard: () => void) =>
      reads === undefined ? NOTHING_TO_STOP : listenToManagers(agents, reads, heard),
    [agents, reads],
  );

  const read = (): readonly ListedAgent[] | undefined =>
    reads === undefined ? undefined : managersHeld(agents, reads);

  return useSyncExternalStore(subscribe, read, read);
}

export function useWorkspaceManagers(
  workspaceId: string | undefined,
  listed: boolean,
  carried: boolean,
): WorkspaceManagers {
  const eligible = useEligibleManagers(workspaceId, listed, carried);

  const managers = useMemo(
    () =>
      eligible === undefined || workspaceId === undefined
        ? undefined
        : workspaceManagersOf(eligible, workspaceId),
    [eligible, workspaceId],
  );

  return { managers };
}

export function useManagerChoices(workspaceId: string | undefined): readonly ListedAgent[] {
  const eligible = useEligibleManagers(workspaceId, true, true);

  return useMemo(
    () =>
      eligible === undefined || workspaceId === undefined
        ? NO_MANAGERS
        : managerChoicesOf(eligible, workspaceId),
    [eligible, workspaceId],
  );
}

export interface ChiefOfStaff {
  readonly agent: ListedAgent | undefined;
}

export function useChiefOfStaff(
  workspaceId: string | undefined,
  readerId: string | undefined,
  listed: boolean,
  carried: boolean,
): ChiefOfStaff {
  const collections = useTaskListCollections();
  const reads = listed && carried && workspaceId !== undefined && readerId !== undefined;

  const { data: held, isReady } = useLiveQuery((q) =>
    !reads
      ? undefined
      : q
          .from({ agent: collections.agents })
          .where(({ agent }) =>
            and(
              eq(agent.kind, AGENT_KIND.MANAGER),
              isNull(agent.taskId),
              eq(agent.workspaceId, workspaceId),
              eq(agent.managerRole, MANAGER_ROLE.CHIEF_OF_STAFF),
            ),
          ),
  );

  const read = reads && isReady && held !== undefined;

  return useMemo(
    () => ({
      agent:
        !read || held === undefined || workspaceId === undefined || readerId === undefined
          ? undefined
          : chiefOfStaffOf(held, workspaceId, readerId),
    }),
    [held, read, workspaceId, readerId],
  );
}

const OPEN_TASK_AGENTS: ReadonlySet<keyof TaskAgentsControl> = new Set([
  "rows",
  "rowNow",
  "pullRequestsNow",
  "archivedIds",
  "workingIds",
  "agentIds",
  "heldIds",
  "draft",
  "keywords",
  "readSkills",
] as const);

const NO_KEYWORDS: readonly string[] = [];

export function sameForManagers(was: TaskAgentsControl, now: TaskAgentsControl): boolean {
  const keys = Struct.keys(now);

  return (
    keys.length === Object.keys(was).length &&
    keys.every((key) => OPEN_TASK_AGENTS.has(key) || was[key] === now[key])
  );
}

export function useManagerAgents(control: TaskAgentsControl): AgentsControl {
  const queryClient = useQueryClient();

  return useMemo(
    (): AgentsControl => ({
      ...placeAgents(control),
      agentIds: undefined,
      heldIds: undefined,
      draft: undefined,
      keywords: NO_KEYWORDS,
      readSkills: undefined,
      readAgent: (agentId: string) => readAgentById(queryClient, agentId),
    }),
    [control, queryClient],
  );
}
