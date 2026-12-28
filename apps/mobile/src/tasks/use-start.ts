import { signedInAccountId } from "@repo/credentials/snapshot";
import { type AgentFork, forkStart } from "@repo/features/agent-fork-model";
import { startRefusalWords } from "@repo/features/agent-refusal-words";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import {
  AGENT_MACHINE,
  type AgentAttachment,
  type AgentRunsOnRequest,
  CONTEXT_WINDOW,
} from "@repo/features/agent-wire";
import type { DevicePlatform } from "@repo/features/device-agent-wire";
import { machineName } from "@repo/features/machine-name";
import { modelsRunOn } from "@repo/features/model-connect";
import {
  choiceAtModel,
  choiceOn,
  contextWindowsOf,
  effortDescription,
  effortLabel,
  effortsOf,
  longWindowNote,
  windowLabel,
  windowOf,
} from "@repo/features/model-effort";
import {
  modelSearchRows,
  pickedModelId,
  readModelChoice,
  speedRead,
} from "@repo/features/model-search";
import {
  type CatalogModel,
  type MacOffer,
  MODEL_PROVIDERS,
  type ModelChoice,
  type ModelsAnswer,
  macsIn,
  pickableMacs,
} from "@repo/features/models-wire";
import { RUNS_ON_WORDS } from "@repo/features/task-agents-model";
import {
  recentRepositories,
  repositoryFailureNote,
  workspaceReaches,
} from "@repo/features/tasks-model";
import { TASK_CALL_FAILURE } from "@repo/features/tasks-view";
import { readFailedWords } from "@repo/features/words";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppHostRead } from "@repo/host/app-state";
import {
  selectAccount,
  selectAgentDefault,
  selectModels,
  selectRepositoryList,
} from "@repo/host/app-state-reads";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import {
  CHOICE_MARK,
  type ContextChoice,
  type ModelOption,
  type PickOption,
  type SpeedRowChoice,
  useServiceReached,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { useMemo, useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollow } from "../host/live-follow.js";
import { useHeld } from "../host/use-held.js";
import { logRefused } from "../log-refused.js";
import { useMenuRepositoryPictures } from "../menu-photos.js";
import { startRequest } from "./start-request.js";
import { useRecentTasks } from "./task-windows.js";
import { useTasksWorkspace } from "./tasks-workspace.js";

const NO_MODELS: readonly CatalogModel[] = [];

const NO_DEVICES: readonly MacOffer[] = [];

export const CLOUD = "cloud";

export type StartAnswer =
  | { readonly agentId: string; readonly taskId: string }
  | { readonly taskId: string; readonly agentId?: undefined; readonly note?: string | undefined }
  | { readonly refused: string };

export interface ModelPick {
  readonly models: readonly ModelOption[];
  readonly efforts: readonly PickOption[];
  readonly shown: ModelChoice | undefined;
  readonly picked: ModelChoice | undefined;
  readonly model: string | undefined;
  readonly pickModel: (model: string) => void;
  readonly pickEffort: (effort: string) => void;
  readonly speed: SpeedRowChoice | undefined;
  readonly context: ContextChoice | undefined;
  readonly device: MacOffer | undefined;
  readonly devices: readonly MacOffer[];
  readonly failed: string | undefined;
  readonly retry: () => void;
}

const MODELS_READ_FAILED = readFailedWords("the models");

export function modelOptions(
  catalog: readonly CatalogModel[],
  chosen?: string,
): readonly ModelOption[] {
  return modelSearchRows(catalog, chosen).map(({ model, label, terms, searchOnly }) => ({
    id: model.id,
    label,
    provider: model.provider,
    terms,
    searchOnly,
    disabled: model.credentialMissing === true,
    lead: { kind: CHOICE_MARK.HARNESS, provider: model.provider },
  }));
}

export function effortOptions(
  catalog: readonly CatalogModel[],
  model: string | undefined,
): readonly PickOption[] {
  return (model === undefined ? [] : effortsOf(catalog, model)).map((effort) => ({
    id: effort,
    label: effortLabel(effort),
    hint: effortDescription(effort),
  }));
}

export interface ContextRead extends Omit<ContextChoice, "onPick"> {
  readonly choiceAt: (window: string) => ModelChoice;
}

export function contextRead(
  catalog: readonly CatalogModel[],
  choice: ModelChoice,
): ContextRead | undefined {
  const windows = contextWindowsOf(catalog, choice.model);

  if (windows === undefined) return undefined;

  return {
    options: [
      { id: CONTEXT_WINDOW.STANDARD, label: windowLabel(windows.standardTokens) },
      { id: CONTEXT_WINDOW.LONG, label: windowLabel(windows.longTokens) },
    ],
    picked: windowOf(catalog, choice),
    note: longWindowNote(windows),
    choiceAt: (window) =>
      choiceOn(
        catalog,
        choice,
        window === CONTEXT_WINDOW.STANDARD ? CONTEXT_WINDOW.STANDARD : CONTEXT_WINDOW.LONG,
      ),
  };
}

export function useDevicePlatform(deviceId: string | undefined): DevicePlatform | undefined {
  const acts = useHostActs();
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  const following = deviceId === undefined ? undefined : signedInAccountId(account);
  useLiveFollow(following, () => acts[ACT_KIND.AGENTS_MODELS_FOLLOW]());
  const workspaceId = useTasksWorkspace()?.id;
  const { data } = useQuery({ ...appStateQuery, select: selectModels(workspaceId) });

  if (deviceId === undefined) return undefined;

  return data?.rows?.macs?.find((device) => device.deviceId === deviceId)?.platform;
}

export function useModelCatalog(): ModelsAnswer | undefined {
  return useModelsRead()?.rows;
}

export function useCatalogElsewhere(workspaceId: string | undefined): boolean {
  const shown = useTasksWorkspace()?.id;

  return workspaceId !== undefined && workspaceId !== shown;
}

function useModelsRead(): AppHostRead<ModelsAnswer> | undefined {
  const acts = useHostActs();
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  useLiveFollow(signedInAccountId(account), () => acts[ACT_KIND.AGENTS_MODELS_FOLLOW]());
  const workspaceId = useTasksWorkspace()?.id;

  return useQuery({ ...appStateQuery, select: selectModels(workspaceId) }).data;
}

export function useModelPick(
  workspaceId: string | undefined,
  runsOn: string,
  seed?: ModelChoice,
): ModelPick {
  const acts = useHostActs();
  const held = useModelsRead();
  const reached = useServiceReached();
  const read = held?.rows;

  const { data: fallback } = useQuery({
    ...appStateQuery,
    select: selectAgentDefault(workspaceId),
  });

  const [picked, setPicked] = useState<ModelChoice | undefined>(seed);

  const devices = pickableMacs(
    macsIn(read?.macs ?? NO_DEVICES, read?.teammateMacs, workspaceId),
  ).filter((device) => device.setup === undefined);

  const device = devices.find(({ deviceId }) => deviceId === runsOn);

  const elsewhere = useCatalogElsewhere(workspaceId);

  const catalog = useMemo(
    () =>
      modelsRunOn(read?.models, elsewhere ? { providers: MODEL_PROVIDERS } : device) ?? NO_MODELS,
    [read?.models, elsewhere, device],
  );

  const shown = picked ?? fallback;
  const model = shown === undefined ? undefined : readModelChoice(catalog, shown.model).base;
  const models = useMemo(() => modelOptions(catalog, model), [catalog, model]);
  const speeds = shown === undefined ? undefined : speedRead(catalog, shown.model);
  const context = shown === undefined ? undefined : contextRead(catalog, shown);

  const pickAt = (id: string) => {
    const next = choiceAtModel(catalog, id, shown ?? {});

    if (next !== undefined) setPicked(next);
  };

  return {
    models,
    efforts: effortOptions(catalog, shown?.model),
    shown,
    picked,
    model,
    pickModel: (picked) => pickAt(pickedModelId(catalog, picked, shown?.model)),
    pickEffort: (effort) => {
      if (shown !== undefined) setPicked({ ...shown, effort });
    },
    speed:
      speeds === undefined || "resting" in speeds
        ? speeds
        : {
            speeds: speeds.speeds,
            picked: speeds.speed,
            onPick: (speed) => pickAt(speeds.idAt(speed)),
          },
    context:
      context === undefined
        ? undefined
        : { ...context, onPick: (window) => setPicked(context.choiceAt(window)) },
    device,
    devices,
    failed: reached && held?.failed === true && read === undefined ? MODELS_READ_FAILED : undefined,
    retry: () => {
      acts[ACT_KIND.AGENTS_MODELS_RETRY]().catch(logRefused("Reading the models again"));
    },
  };
}

export function runsOnOptions(devices: readonly MacOffer[]): readonly PickOption[] {
  return [
    { id: CLOUD, label: RUNS_ON_WORDS.CLOUD },
    ...devices.map((device) => ({
      id: device.deviceId,
      label: machineName(device, [], undefined),
    })),
  ];
}

export function runsOnPicked(runsOn: AgentRunsOnRequest): string {
  return runsOn.machine === AGENT_MACHINE.DEVICE ? runsOn.deviceId : CLOUD;
}

export function runsOnOf(place: string) {
  return place === CLOUD
    ? { machine: AGENT_MACHINE.VERCEL }
    : { machine: AGENT_MACHINE.DEVICE, deviceId: place };
}

export interface RepositoryPick {
  readonly options: readonly PickOption[];
  readonly picked: string | undefined;
  readonly chosen: string | undefined;
  readonly pick: (repository: string) => void;
  readonly read: boolean;
  readonly live: boolean;
  readonly failed: string | undefined;
  readonly retry: () => void;
}

export interface WorkspaceRepositories {
  readonly listed: readonly string[];
  readonly read: boolean;
  readonly live: boolean;
  readonly failed: boolean;
  readonly retry: () => void;
}

const NO_REPOSITORIES: readonly string[] = [];

export function useWorkspaceRepositories(workspaceId: string | undefined): WorkspaceRepositories {
  const acts = useHostActs();
  useLiveFollow(workspaceId, (id) => acts[ACT_KIND.TASKS_REPOSITORIES_FOLLOW]({ workspaceId: id }));
  const read = useHeld(useMemo(() => selectRepositoryList(workspaceId ?? ""), [workspaceId]));
  const rows = heldValue(read);
  const failed = read.standing === HELD_STANDING.NEVER_FAILED;
  const live = read.standing === HELD_STANDING.LIVE;

  return useMemo(
    () => ({
      listed: rows?.repositories.map(({ fullName }) => fullName) ?? NO_REPOSITORIES,
      read: rows !== undefined,
      live,
      failed,
      retry: () => {
        if (workspaceId === undefined) return;
        acts[ACT_KIND.TASKS_REPOSITORIES_RETRY]({ workspaceId }).catch(
          logRefused("Reading the repositories again"),
        );
      },
    }),
    [rows, live, failed, workspaceId, acts],
  );
}

export function useRepositoryPick(
  workspace: Workspace | undefined,
  drafted?: string | undefined,
): RepositoryPick {
  const { listed, read, live, failed, retry } = useWorkspaceRepositories(workspace?.id);
  const serviceReached = useServiceReached();
  const pictureOf = useMenuRepositoryPictures(listed);
  const tasks = useRecentTasks();
  const [picked, setPicked] = useState<string | undefined>(undefined);
  const recent = useMemo(() => recentRepositories(tasks), [tasks]);

  const reached = (repository: string) =>
    workspace !== undefined &&
    workspaceReaches(workspace, repository) &&
    (!live || listed.includes(repository));

  const starting = recent.find(reached) ?? listed[0];

  const pickStands = picked !== undefined && (!live || listed.includes(picked));

  const chosen =
    (pickStands ? picked : undefined) ??
    (drafted !== undefined && reached(drafted) ? drafted : undefined);

  return {
    options: listed.map((repository) => ({
      id: repository,
      label: repository,
      lead: { kind: CHOICE_MARK.REPOSITORY, repository, picture: pictureOf(repository) },
    })),
    picked: chosen ?? starting,
    chosen,
    pick: setPicked,
    read,
    live,
    failed:
      failed && serviceReached ? repositoryFailureNote(TASK_CALL_FAILURE.UNANSWERED) : undefined,
    retry,
  };
}

interface StartAsk {
  readonly prompt: string | undefined;
  readonly attachments: readonly AgentAttachment[] | undefined;
  readonly picked: ModelChoice | undefined;
  readonly runsOn: string;
}

export function useStartAgent(taskId: string): (ask: StartAsk) => Promise<StartAnswer> {
  const acts = useHostActs();
  const [key] = useState(randomUUID);

  return async ({ prompt, attachments, picked, runsOn }) => {
    const answer = await acts[ACT_KIND.AGENTS_START](
      startRequest({
        taskId,
        idempotencyKey: key,
        prompt,
        attachments,
        picked,
        runsOn: runsOn === CLOUD ? undefined : runsOnOf(runsOn),
      }),
    ).catch(unanswered("The agent's start"));

    if ("failure" in answer) return { refused: startRefusalWords(answer, taskId) };

    return { agentId: answer.agent.id, taskId };
  };
}

export function useStartFork(
  taskId: string,
  fork: AgentFork,
): (ask: Omit<StartAsk, "runsOn">) => Promise<StartAnswer> {
  const acts = useHostActs();
  const [key] = useState(randomUUID);

  return async ({ prompt, attachments, picked }) => {
    const answer = await acts[ACT_KIND.AGENTS_START]({
      taskId,
      ...forkStart({
        draftId: key,
        fork,
        words: prompt ?? "",
        attachments: attachments ?? [],
        choice: picked,
      }),
    }).catch(unanswered("The fork's start"));

    if ("failure" in answer) return { refused: startRefusalWords(answer, taskId) };

    return { agentId: answer.agent.id, taskId };
  };
}

function unanswered(what: string) {
  return (cause: unknown) => {
    console.error(`${what} failed.`, cause);

    return { failure: AGENT_CALL_FAILURE.UNANSWERED } as const;
  };
}
