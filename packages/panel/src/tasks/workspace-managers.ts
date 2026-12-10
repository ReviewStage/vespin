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
  readonly heard: Set<() => void>;
  listed: readonly ListedAgent[] | undefined;
}

const managerIndexes = new WeakMap<Collection<ListedAgent, string>, ManagerIndex>();

function heldAsManager(agent: ListedAgent): boolean {
  return isManager(agent) && agent.archivedAt === undefined;
}

function fileManager(index: ManagerIndex, key: string, agent: ListedAgent | undefined): boolean {
  if (agent !== undefined && heldAsManager(agent)) {
    const moved = index.held.get(key) !== agent;
    index.held.set(key, agent);

    return moved;
  }

  return index.held.delete(key);
}

function tellManagersMoved(index: ManagerIndex): void {
  index.listed = undefined;

  for (const heard of index.heard) heard();
}

function managerIndexOf(agents: Collection<ListedAgent, string>): ManagerIndex {
  const known = managerIndexes.get(agents);

  if (known !== undefined) return known;
  const index: ManagerIndex = { held: new Map(), heard: new Set(), listed: undefined };

  for (const [key, agent] of agents.entries()) fileManager(index, key, agent);
  agents.subscribeChanges(
    (changes) => {
      let moved = false;

      for (const change of changes) {
        const agent = change.type === "delete" ? undefined : change.value;

        if (fileManager(index, change.key, agent)) moved = true;
      }

      if (moved) tellManagersMoved(index);
    },
    { includeInitialState: false },
  );
  agents.onFirstReady(() => tellManagersMoved(index));
  managerIndexes.set(agents, index);

  return index;
}

function listenToManagers(agents: Collection<ListedAgent, string>, heard: () => void): () => void {
  const { heard: listeners } = managerIndexOf(agents);
  listeners.add(heard);

  return () => listeners.delete(heard);
}

function managersHeld(agents: Collection<ListedAgent, string>): readonly ListedAgent[] | undefined {
  if (!agents.isReady()) return undefined;
  const index = managerIndexOf(agents);
  index.listed ??= [...index.held.values()];

  return index.listed;
}

function useEligibleManagers(
  workspaceId: string | undefined,
  listed: boolean,
  carried: boolean,
): readonly ListedAgent[] | undefined {
  const { agents } = useTaskListCollections();
  const reads = listed && carried && workspaceId !== undefined;

  const subscribe = useCallback(
    (heard: () => void) => (reads ? listenToManagers(agents, heard) : NOTHING_TO_STOP),
    [agents, reads],
  );

  const read = (): readonly ListedAgent[] | undefined => (reads ? managersHeld(agents) : undefined);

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
  "pullRequestNow",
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
