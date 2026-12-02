import { ENTITY_KIND, type Entity } from "@repo/features/entity-kind";
import { LINK_DESTINATION, taskNumberOf } from "@repo/features/link-grammar";
import { agentName } from "@repo/features/model-label";
import { workspaceOfSlug } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { selectWorkspaces } from "@repo/host/app-state-reads";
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
import { useHostActs } from "../host/host-provider.js";
import { useMemberMachines } from "../member-machines.js";
import { useMemberFaces } from "../member-pictures.js";
import { useAgentRow, useTaskRow } from "./task-windows.js";
import { useFoundTask } from "./use-found-task.js";

const NONE: ReadonlyMap<string, string> = new Map();

function namedIdsOf(entity: Entity | undefined) {
  return {
    taskId: entity !== undefined && "taskId" in entity ? entity.taskId : undefined,
    agentId: entity !== undefined && "agentId" in entity ? entity.agentId : undefined,
    userId: entity !== undefined && "userId" in entity ? entity.userId : undefined,
  };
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
  const taskName = task?.name;
  const agentNamed = agent === undefined ? undefined : agentName(agent);
  const outside = !numbered && task === undefined ? ids.taskId : undefined;
  const automationMark = useAutomationMark(namedAutomationOf(entity), workspace);
  const machineMark = useMachineMark(namedMachineOf(entity), workspace);
  const mark = automationMark ?? machineMark;

  useEffect(() => {
    if (outside !== undefined)
      void acts[ACT_KIND.TASKS_LOAD]({ taskId: outside }).catch(() => undefined);
  }, [acts, outside]);

  return useMemo(() => {
    if (taskName === undefined && agentNamed === undefined && person === undefined) {
      return { names: undefined, foundTaskId, mark };
    }

    return {
      names: {
        tasks: oneName(ids.taskId, taskName),
        agents: oneName(ids.agentId, agentNamed),
        agentModels: NONE,
        pages: NONE,
        pagesTaskId: undefined,
        inboxItems: NONE,
        people: oneName(ids.userId, person),
        automations: NONE,
      },
      foundTaskId,
      mark,
    };
  }, [ids.taskId, ids.agentId, ids.userId, taskName, agentNamed, person, foundTaskId, mark]);
}
