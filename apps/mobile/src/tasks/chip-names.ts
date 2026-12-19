import {
  agentChipReach,
  CHIP_REACH,
  type ChipReach,
  entityChipReach,
  heldInWorkspace,
  MESSAGE_QUOTE,
  reachAgentOf,
  workspaceMember,
} from "@repo/features/chip-reach";
import { ENTITY_KIND, type Entity } from "@repo/features/entity-kind";
import { LINK_DESTINATION, taskNumberOf } from "@repo/features/link-grammar";
import { LIVE_READ } from "@repo/features/live-wire";
import { agentName } from "@repo/features/model-label";
import { isAgentGone } from "@repo/features/shown-agent-read";
import { TASKS_READ } from "@repo/features/tasks-view";
import { workspaceOfSlug } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { type SharedFollows, sharedFollows } from "@repo/host/shared-follows";
import {
  automationChipMark,
  type ChipMark,
  type ChipNamed,
  machineChipMark,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import { useWorkspaceAutomations } from "../automations/use-automations.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs, useHostFollow } from "../host/host-provider.js";
import type { HostFollow } from "../host/mobile-runtime.js";
import { useHeld } from "../host/use-held.js";
import { useMemberMachines } from "../member-machines.js";
import { useMemberFaces } from "../member-pictures.js";
import { useAgentRow, useTaskRow } from "./task-windows.js";
import { useFoundTask } from "./use-found-task.js";

const NONE: ReadonlyMap<string, string> = new Map();

const unasked = (): undefined => undefined;

function namedIdsOf(entity: Entity | undefined) {
  return {
    taskId: entity !== undefined && "taskId" in entity ? entity.taskId : undefined,
    agentId: entity !== undefined && "agentId" in entity ? entity.agentId : undefined,
    userId: entity !== undefined && "userId" in entity ? entity.userId : undefined,
    pageId: entity !== undefined && "pageId" in entity ? entity.pageId : undefined,
  };
}

function heldPageTitle(state: AppStateSnapshot, pageId: string): string | undefined {
  return Object.values(state[LIVE_READ.PAGES])
    .flatMap((owner) => Object.values(owner))
    .flatMap((held) => held.rows ?? [])
    .find((page) => page.id === pageId)?.title;
}

function usePageTitle(pageId: string | undefined): string | undefined {
  const select = useMemo(
    () =>
      pageId === undefined ? unasked : (state: AppStateSnapshot) => heldPageTitle(state, pageId),
    [pageId],
  );

  return useQuery({ ...appStateQuery, select }).data;
}

function namedAutomationOf(entity: Entity | undefined): string | undefined {
  return entity?.kind === ENTITY_KIND.AUTOMATION || entity?.kind === ENTITY_KIND.AUTOMATION_RUN
    ? entity.automationId
    : undefined;
}

function namedMachineOf(entity: Entity | undefined): string | undefined {
  return entity?.kind === ENTITY_KIND.MACHINE ? entity.machineId : undefined;
}

function useAskedWorkspaceId(
  asked: string | undefined,
  workspace: string | undefined,
): string | undefined {
  const { data: workspaces } = useQuery({ ...appStateQuery, select: selectWorkspaces });

  return asked === undefined || workspace === undefined
    ? undefined
    : workspaceOfSlug(workspaces ?? [], workspace)?.id;
}

function useMachineMark(
  machineId: string | undefined,
  workspace: string | undefined,
): ChipMark | undefined {
  const machines = useMemberMachines(useAskedWorkspaceId(machineId, workspace));
  const machine = machines?.find((each) => each.id === machineId);
  const platform = machine?.platform;
  const online = machine?.online;

  return useMemo(
    () =>
      platform === undefined || online === undefined
        ? undefined
        : machineChipMark({ platform, online }),
    [platform, online],
  );
}

function useAutomationMark(
  automationId: string | undefined,
  workspace: string | undefined,
): ChipMark | undefined {
  const { rows } = useWorkspaceAutomations(useAskedWorkspaceId(automationId, workspace));
  const automation = rows?.find((each) => each.id === automationId);

  return useMemo(
    () => (automation === undefined ? undefined : automationChipMark(automation)),
    [automation],
  );
}

function useWorkspaceMember(workspace: string | undefined): boolean | undefined {
  const select = useMemo(
    () =>
      workspace === undefined
        ? unasked
        : (state: AppStateSnapshot) =>
            workspaceMember(state.tasks.workspaces, state.tasks.workspacesStatus, workspace),
    [workspace],
  );

  const { data } = useQuery({ ...appStateQuery, select });

  return workspace === undefined ? true : data;
}

const SHOWN_AGENT_LINGER_MS = 30_000;

const shownAgentFollows = new WeakMap<HostFollow, SharedFollows>();

function shownAgentFollowsOf(follow: HostFollow): SharedFollows {
  const held = shownAgentFollows.get(follow) ?? sharedFollows(SHOWN_AGENT_LINGER_MS);

  shownAgentFollows.set(follow, held);

  return held;
}

const selectTasksListStatus = (state: AppStateSnapshot) => state.tasks.listStatus;

function useAgentReach(agentId: string | undefined): ChipReach {
  const acts = useHostActs();
  const follow = useHostFollow();
  const row = useAgentRow(agentId);
  const { data: list } = useQuery({ ...appStateQuery, select: selectTasksListStatus });
  const listed = list === TASKS_READ.READY || list === TASKS_READ.FAILED;
  const asked = agentId !== undefined && row === undefined && listed ? agentId : undefined;

  useEffect(
    () =>
      asked === undefined
        ? undefined
        : shownAgentFollowsOf(follow)(asked, () =>
            follow(
              () => acts[ACT_KIND.AGENTS_SHOWN_FOLLOW]({ agentId: asked }),
              () => undefined,
            ),
          ),
    [acts, follow, asked],
  );

  const select = useMemo(
    () =>
      asked === undefined
        ? unasked
        : (state: AppStateSnapshot) => state[LIVE_READ.SHOWN_AGENTS][asked],
    [asked],
  );

  const read = useHeld(select);

  if (agentId === undefined) return CHIP_REACH.OPEN;

  return agentChipReach({
    listed: row !== undefined,
    found: heldValue(read) !== undefined,
    gone: read.standing === HELD_STANDING.NEVER_FAILED && isAgentGone(read.cause),
  });
}

function useEntityReach(entity: Entity | undefined, workspace: string | undefined): ChipReach {
  const held = entity !== undefined && heldInWorkspace(entity);
  const member = useWorkspaceMember(held ? workspace : undefined);
  const agent = useAgentReach(held ? reachAgentOf(entity) : undefined);

  if (entity === undefined) return CHIP_REACH.OPEN;

  return entityChipReach(entity, { member, agent, quote: MESSAGE_QUOTE.REFUSED });
}

function oneName(id: string | undefined, name: string | undefined): ReadonlyMap<string, string> {
  return id === undefined || name === undefined ? NONE : new Map([[id, name]]);
}

export function useChipNames(entity: Entity | undefined, workspace: string | undefined): ChipNamed {
  const acts = useHostActs();
  const ids = namedIdsOf(entity);

  const numbered =
    ids.taskId !== undefined &&
    taskNumberOf({ kind: LINK_DESTINATION.TASK, taskId: ids.taskId }) !== undefined;

  const found = useFoundTask(numbered ? ids.taskId : undefined, workspace);
  const foundTaskId = numbered ? found.taskId : undefined;
  const task = useTaskRow(numbered ? foundTaskId : ids.taskId);
  const agent = useAgentRow(ids.agentId);
  const member = useMemberFaces();
  const person = ids.userId === undefined ? undefined : member(ids.userId)?.name;
  const page = usePageTitle(ids.pageId);
  const taskName = task?.name;
  const agentNamed = agent === undefined ? undefined : agentName(agent);
  const outside = !numbered && task === undefined ? ids.taskId : undefined;
  const automationMark = useAutomationMark(namedAutomationOf(entity), workspace);
  const machineMark = useMachineMark(namedMachineOf(entity), workspace);
  const mark = automationMark ?? machineMark;
  const reach = useEntityReach(entity, workspace);

  useEffect(() => {
    if (outside !== undefined)
      void acts[ACT_KIND.TASKS_LOAD]({ taskId: outside }).catch(() => undefined);
  }, [acts, outside]);

  return useMemo(() => {
    const unnamed = [taskName, agentNamed, person, page].every((name) => name === undefined);

    if (unnamed) {
      return { names: undefined, foundTaskId, mark, reach };
    }

    return {
      names: {
        tasks: oneName(ids.taskId, taskName),
        agents: oneName(ids.agentId, agentNamed),
        agentModels: NONE,
        pages: oneName(ids.pageId, page),
        inboxItems: NONE,
        people: oneName(ids.userId, person),
        automations: NONE,
      },
      foundTaskId,
      mark,
      reach,
    };
  }, [
    ids.taskId,
    ids.agentId,
    ids.userId,
    ids.pageId,
    taskName,
    agentNamed,
    person,
    page,
    foundTaskId,
    mark,
    reach,
  ]);
}
