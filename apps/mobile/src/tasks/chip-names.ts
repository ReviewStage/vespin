import { signedInAccountId } from "@repo/credentials/snapshot";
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
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import {
  LINK_DESTINATION,
  linkOf,
  linkWorkspaceStep,
  taskNumberOf,
} from "@repo/features/link-grammar";
import { LIVE_READ } from "@repo/features/live-wire";
import {
  MACHINE_CARD_WORDS,
  machineOnlineWords,
  machineOwnerHeard,
  machineWhose,
  openMachineOwnerWords,
} from "@repo/features/machine-card-model";
import { mentionedAgentNames } from "@repo/features/model-label";
import { isAgentGone } from "@repo/features/shown-agent-read";
import { TASKS_READ } from "@repo/features/tasks-view";
import { workspaceOfSlug } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectAccount, selectWorkspaces } from "@repo/host/app-state-reads";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import {
  automationChipMark,
  CHIP_MARK,
  type ChipMark,
  type ChipNamed,
  GLYPH,
  machineChipMark,
  machinePreview,
} from "@repo/ui-native";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo } from "react";
import { useWorkspaceAutomations } from "../automations/use-automations.js";
import { useFeatureFlag } from "../early-access.js";
import { useHostActs, useHostFollow } from "../host/host-provider.js";
import { useAppState } from "../host/use-app-state.js";
import { useHeld } from "../host/use-held.js";
import { useMemberMachines } from "../member-machines.js";
import { useHeldMembers, useMemberFaces } from "../member-pictures.js";
import { SETTINGS_ROUTE } from "../settings-button.js";
import { useLinkWorkspaceId } from "./link-workspace.js";
import { useAgentRow, useTaskRow } from "./task-windows.js";
import { useFoundTask } from "./use-found-task.js";

const NONE: ReadonlyMap<string, string> = new Map();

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
  const data = useAppState(
    useCallback(
      (state: AppStateSnapshot) =>
        pageId === undefined ? undefined : heldPageTitle(state, pageId),
      [pageId],
    ),
  );

  return data;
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
  const workspaces = useAppState(selectWorkspaces);

  return asked === undefined || workspace === undefined
    ? undefined
    : workspaceOfSlug(workspaces ?? [], workspace)?.id;
}

type MachineNamed = Pick<ChipNamed, "mark" | "owner" | "heardAfter" | "card">;

const NO_MACHINE: MachineNamed = {};

function useNamedMachine(machineId: string | undefined): MachineNamed {
  const router = useRouter();
  const workspaceId = useLinkWorkspaceId();
  const machines = useMemberMachines(machineId === undefined ? undefined : workspaceId);
  useHeldMembers(machineId === undefined ? undefined : workspaceId);
  const member = useMemberFaces(workspaceId);
  const account = useAppState(selectAccount);
  const workspaces = useAppState(selectWorkspaces);
  const readerId = account === undefined ? undefined : signedInAccountId(account);
  const step = linkWorkspaceStep(workspaceId, workspaces ?? []);
  const machine = machines?.find((each) => each.id === machineId);
  const read = machines !== undefined;

  return useMemo(() => {
    if (machineId === undefined) return NO_MACHINE;

    if (machine === undefined || step === undefined) {
      return { card: { preview: (name) => machinePreview({ name, unlisted: read }) } };
    }

    const { name, userId } = machine;
    const yours = userId === readerId;
    const owner = yours ? undefined : member(userId);
    const whose = machineWhose(machine, { isThis: false, yours, owner: owner?.name });
    const online = machineOnlineWords(machine.online);

    return {
      mark: machineChipMark(machine),
      owner: owner === undefined ? undefined : { kind: CHIP_MARK.FACE, ...owner },
      heardAfter: `${owner === undefined ? "" : machineOwnerHeard(owner.name)}, ${online}`,
      card: {
        preview: () => machinePreview({ name, machine: { ...machine, whose }, unlisted: false }),
        open: yours
          ? {
              label: MACHINE_CARD_WORDS.OPEN_SETTINGS,
              symbol: GLYPH.SETTINGS,
              onPress: () => router.push(SETTINGS_ROUTE.MACHINES),
            }
          : {
              label: openMachineOwnerWords(owner?.name),
              symbol: GLYPH.PERSON,
              onPress: (openLink) =>
                openLink(linkOf({ kind: LINK_DESTINATION.PERSON, userId, machineId }, step)),
            },
      },
    };
  }, [machineId, machine, read, readerId, member, step, router]);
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

const selectWorkspacesRead = (state: AppStateSnapshot) => state.tasks.workspacesStatus;

function useWorkspaceMember(workspace: string | undefined): boolean | undefined {
  const workspaces = useAppState(selectWorkspaces);
  const read = useAppState(selectWorkspacesRead);

  if (workspace === undefined) return true;

  return workspaceMember(workspaces ?? [], read, workspace);
}

const notFollowed = (): undefined => undefined;

const selectTasksListStatus = (state: AppStateSnapshot) => state.tasks.listStatus;

function useAgentReach(agentId: string | undefined): ChipReach {
  const acts = useHostActs();
  const follow = useHostFollow();
  const row = useAgentRow(agentId);
  const list = useAppState(selectTasksListStatus);
  const listed = list === TASKS_READ.READY || list === TASKS_READ.FAILED;
  const asked = agentId !== undefined && row === undefined && listed ? agentId : undefined;

  useEffect(
    () =>
      asked === undefined
        ? undefined
        : follow(
            () => acts[ACT_KIND.AGENTS_SHOWN_FOLLOW]({ agentId: asked }),
            () => undefined,
          ),
    [acts, follow, asked],
  );

  const select = useMemo(
    () =>
      asked === undefined
        ? notFollowed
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
  const personalNames = useFeatureFlag(FEATURE_FLAG.MANAGER_PERSONAL_NAME);

  const agentNamed =
    agent === undefined ? undefined : mentionedAgentNames(agent, personalNames).name;

  const outside = !numbered && task === undefined ? ids.taskId : undefined;
  const automationMark = useAutomationMark(namedAutomationOf(entity), workspace);
  const machine = useNamedMachine(namedMachineOf(entity));
  const mark = automationMark ?? machine.mark;
  const reach = useEntityReach(entity, workspace);

  useEffect(() => {
    if (outside !== undefined)
      void acts[ACT_KIND.TASKS_LOAD]({ taskId: outside }).catch(() => undefined);
  }, [acts, outside]);

  return useMemo(() => {
    const unnamed = [taskName, agentNamed, person, page].every((name) => name === undefined);

    if (unnamed) {
      return { names: undefined, foundTaskId, reach, ...machine, mark };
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
      reach,
      ...machine,
      mark,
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
    machine,
  ]);
}
