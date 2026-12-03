/**
 * workspace-managers.ts -- the workspace's Managers, as the sidebar's Managers lists them: drawn from the window's live task list, newest started first.
 *
 * A Manager is an agent of kind `manager` on no task, which the live task
 * list carries beside the tasks' agents (`TASK_LIST_READ`), so the list
 * is the window's listed agents narrowed to the workspace's unarchived
 * Managers (`@repo/features/workspace-managers-model`, as the iOS app lists
 * them too), read as a live query of their own. It follows the live read, so a Manager made, renamed,
 * archived, or at work anywhere moves here as that read hears it, with no
 * read of its own to ask again. The ones the reader pinned stand under Pinned too
 * (`pinnedManagersOf`), each where its pin stands, as the same read
 * carries the reader's pins. The reader's own Chief of Staff is never among
 * them, and is found apart (`useChiefOfStaff`), heading the sidebar's places,
 * though a task may stand under it, so it is among the Managers the reader
 * may put a task under (`useManagerChoices`).
 */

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

/** No Managers, while the live list carries none yet. */
const NO_MANAGERS: readonly ListedAgent[] = [];

/** The workspace's Managers as the sidebar draws them. */
interface WorkspaceManagers {
  /** The Managers; none while the live list carries no agents yet. */
  readonly managers: readonly ListedAgent[] | undefined;
}

/**
 * The Managers a task of `workspaceId` may stand under while `listed` (the
 * reader signed in) and the window's live task list carries its agents
 * (`carried`), as `managerEligible` admits them, the reader's own Chief of
 * Staff among them; none until the read is ready. Note that the live query
 * holds those Managers alone, so a step of any other agent's turn tells it
 * nothing; its predicate narrows the read as `managerEligible` does, which
 * its callers then decide by, since a hook's live query cannot be keyed on
 * a function's `where`.
 */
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

/** The Managers of `workspaceId` the workspace shares (`workspaceManagersOf`), drawn from the Managers it may stand under (`useEligibleManagers`). */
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

/**
 * The Managers a task of `workspaceId` may be put under (`managerChoicesOf`):
 * the reader's own Chief of Staff, then the Managers the workspace shares;
 * none until the live list carries its agents. Note that it reads the live
 * list's agents whatever the window's gates.
 */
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

/** The reader's Chief of Staff as the window holds it. */
export interface ChiefOfStaff {
  /** The Manager that serves the reader in the workspace; none while the live list carries no agents yet, or carries none that serves them. */
  readonly agent: ListedAgent | undefined;
  /** Whether the live list carries the workspace's agents, so a Chief of Staff it holds none of is not there rather than unread. */
  readonly read: boolean;
}

/**
 * The reader's own Chief of Staff in `workspaceId` while `listed` (the
 * reader signed in) and the live task list carries its agents (`carried`):
 * the Manager the sidebar heads its places with and the window opens on
 * (`chiefOfStaffOf`). Note that the live query holds the workspace's
 * Managers alone, as the Managers section's does, so no other agent's turn
 * tells it anything.
 */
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

  // Note that the Chief of Staff is read only once the live list carries every agent (`carried`) and the query over it is ready, so a list still filling reads as unread, never as none.
  const read = reads && isReady && held !== undefined;

  return useMemo(
    () => ({
      agent:
        !read || held === undefined || workspaceId === undefined || readerId === undefined
          ? undefined
          : chiefOfStaffOf(held, workspaceId, readerId),
      read,
    }),
    [held, read, workspaceId, readerId],
  );
}

/** What the window's agents control holds of the open task alone, which a Manager, on no task, acts through none of. */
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

/** No words a dictation is likely to say, a Manager's row taking no dictation. */
const NO_KEYWORDS: readonly string[] = [];

/**
 * Whether a Manager's row acts through `now` as it acted through `was`:
 * all but the open task's own fields the same. Note that the control moves
 * as a task opens, and a Manager's row read it whole, so every Manager's row
 * drew again on every open though none of what it acts through moved.
 */
export function sameForManagers(was: TaskAgentsControl, now: TaskAgentsControl): boolean {
  const keys = Struct.keys(now);

  return (
    keys.length === Object.keys(was).length &&
    keys.every((key) => OPEN_TASK_AGENTS.has(key) || was[key] === now[key])
  );
}

/**
 * The agents control a Manager's row acts through, over `control`, the
 * window's agents control: none of the open task's own fields, so a row
 * holding a control from before a task opened (`sameForManagers`) acts
 * through what it would act through now.
 */
export function useManagerAgents(control: TaskAgentsControl): AgentsControl {
  const queryClient = useQueryClient();

  // Note that a Manager is read again by its own id before it is archived, because the window's control reads only the open task's agents.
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
