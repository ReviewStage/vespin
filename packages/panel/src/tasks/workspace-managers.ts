import { AGENT_KIND, type ListedAgent, MANAGER_ROLE } from "@repo/features/agent-wire";
import {
  chiefOfStaffOf,
  managerChoicesOf,
  workspaceManagersOf,
} from "@repo/features/workspace-managers-model";
import { and, eq, isNull, isUndefined, useLiveQuery } from "@tanstack/react-db";
import { useQueryClient } from "@tanstack/react-query";
import { Struct } from "effect";
import { useMemo } from "react";
import { useTaskListCollections } from "../task-list-collections.js";
import {
  type AgentsControl,
  placeAgents,
  readAgentById,
  type TaskAgentsControl,
} from "./use-agents.js";

const NO_MANAGERS: readonly ListedAgent[] = [];

interface WorkspaceManagers {
  readonly managers: readonly ListedAgent[] | undefined;
}

function useEligibleManagers(
  workspaceId: string | undefined,
  listed: boolean,
  carried: boolean,
): readonly ListedAgent[] | undefined {
  const collections = useTaskListCollections();

  const { data: held, isReady } = useLiveQuery((q) =>
    !listed || !carried || workspaceId === undefined
      ? undefined
      : q
          .from({ agent: collections.agents })
          .where(({ agent }) =>
            and(
              eq(agent.kind, AGENT_KIND.MANAGER),
              isNull(agent.taskId),
              eq(agent.workspaceId, workspaceId),
              isUndefined(agent.archivedAt),
            ),
          ),
  );

  return held === undefined || !isReady ? undefined : held;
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
