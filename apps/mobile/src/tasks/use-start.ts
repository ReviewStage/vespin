import { signedInAccountId } from "@repo/credentials/snapshot";
import { type AgentFork, forkStart } from "@repo/features/agent-fork-model";
import { startRefusalWords } from "@repo/features/agent-refusal-words";
import { modelsInWorkspace } from "@repo/features/agent-runtime-models";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { AGENT_MACHINE, type AgentAttachment } from "@repo/features/agent-wire";
import type { DevicePlatform } from "@repo/features/device-agent-wire";
import { machineName } from "@repo/features/machine-name";
import { choiceAtModel, effortLabel, effortsOf } from "@repo/features/model-effort";
import { providerOf } from "@repo/features/model-label";
import {
  modelSearchRows,
  pickedModelId,
  readModelChoice,
  speedRead,
} from "@repo/features/model-search";
import {
  type CatalogModel,
  type MacOffer,
  MODEL_PROVIDER,
  type ModelChoice,
  type ModelsAnswer,
  macsIn,
  pickableMacs,
} from "@repo/features/models-wire";
import { RUNS_ON_WORDS } from "@repo/features/task-agents-model";
import { TASK_CREATE_RELATION_KIND, type TaskCreateRelation } from "@repo/features/task-wire";
import {
  recentRepositories,
  repositoryFailureNote,
  startFailureNote,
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
  selectRunsOnPick,
  selectWorkspaceExperiment,
} from "@repo/host/app-state-reads";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { EXPERIMENT } from "@repo/settings";
import {
  CHOICE_MARK,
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
import { useMenuRepositoryPictures } from "../menu-photos.js";
import { useRecentTasks } from "./task-windows.js";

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
  readonly devices: readonly MacOffer[];
  readonly failed: string | undefined;
  readonly retry: () => void;
}

const MODELS_READ_FAILED = readFailedWords("the models");

function retryRefused(what: string): (cause: unknown) => void {
  return (cause) => console.error(`Reading ${what} again did not land.`, cause);
}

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
  }));
}

export function useDevicePlatform(deviceId: string | undefined): DevicePlatform | undefined {
  const acts = useHostActs();
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  const following = deviceId === undefined ? undefined : signedInAccountId(account);
  useLiveFollow(following, () => acts[ACT_KIND.AGENTS_MODELS_FOLLOW]());
  const { data } = useQuery({ ...appStateQuery, select: selectModels });

  if (deviceId === undefined) return undefined;

  return data?.rows?.macs?.find((device) => device.deviceId === deviceId)?.platform;
}

export function useModelCatalog(): ModelsAnswer | undefined {
  return useModelsRead()?.rows;
}

function useModelsRead(): AppHostRead<ModelsAnswer> | undefined {
  const acts = useHostActs();
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  useLiveFollow(signedInAccountId(account), () => acts[ACT_KIND.AGENTS_MODELS_FOLLOW]());

  return useQuery({ ...appStateQuery, select: selectModels }).data;
}

export function useGeminiOn(workspaceId: string | undefined): boolean {
  const select = useMemo(
    () => selectWorkspaceExperiment(workspaceId, EXPERIMENT.GEMINI),
    [workspaceId],
  );

  return useQuery({ ...appStateQuery, select }).data === true;
}

export function useModelPick(workspaceId: string | undefined, seed?: ModelChoice): ModelPick {
  const acts = useHostActs();
  const held = useModelsRead();
  const reached = useServiceReached();
  const read = held?.rows;
  const { data: fallback } = useQuery({ ...appStateQuery, select: selectAgentDefault });
  const [kept, setPicked] = useState<ModelChoice | undefined>(seed);
  const geminiOn = useGeminiOn(workspaceId);

  const picked =
    kept !== undefined && !geminiOn && providerOf(kept.model) === MODEL_PROVIDER.GOOGLE
      ? undefined
      : kept;

  const listed = read?.models ?? NO_MODELS;
  const catalog = useMemo(() => modelsInWorkspace(listed, geminiOn), [listed, geminiOn]);
  const shown = picked ?? fallback;
  const model = shown === undefined ? undefined : readModelChoice(catalog, shown.model).base;
  const models = useMemo(() => modelOptions(catalog, model), [catalog, model]);
  const speeds = shown === undefined ? undefined : speedRead(catalog, shown.model);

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
    devices: pickableMacs(macsIn(read?.macs ?? NO_DEVICES, read?.teammateMacs, workspaceId)).filter(
      (device) => device.setup === undefined,
    ),
    failed: reached && held?.failed === true && read === undefined ? MODELS_READ_FAILED : undefined,
    retry: () => {
      acts[ACT_KIND.AGENTS_MODELS_RETRY]().catch(retryRefused("the models"));
    },
  };
}

export function runsOnOptions(devices: readonly MacOffer[]): readonly PickOption[] {
  return [
    { id: CLOUD, label: RUNS_ON_WORDS.CLOUD },
    ...devices.map((device) => ({
      id: device.deviceId,
      label: machineName(device, [], undefined),
      ...(device.commandsOff === true
        ? { hint: RUNS_ON_WORDS.COMMANDS_OFF, disabled: true }
        : undefined),
    })),
  ];
}

export function useRunsOnPick(
  devices: readonly MacOffer[],
): readonly [string, (place: string) => void] {
  const { data: last } = useQuery({ ...appStateQuery, select: selectRunsOnPick });
  const [picked, setPicked] = useState<string | undefined>(undefined);

  // Note that a Mac no longer listed, or whose commands turned to Never, takes no agent, so the pick falls back to the cloud.
  const takes = (deviceId: string) =>
    devices.some((device) => device.deviceId === deviceId && device.commandsOff !== true);

  const lastRow =
    last?.machine === AGENT_MACHINE.DEVICE && takes(last.deviceId) ? last.deviceId : CLOUD;

  const row = picked === undefined || picked === CLOUD || takes(picked) ? picked : CLOUD;

  return [row ?? lastRow, setPicked];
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
          retryRefused("the repositories"),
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

function briefOf(prompt: string | undefined) {
  return prompt === undefined ? { blank: true } : { prompt };
}

export function useStartAgent(taskId: string): (ask: StartAsk) => Promise<StartAnswer> {
  const acts = useHostActs();
  const [key] = useState(randomUUID);

  return async ({ prompt, attachments, picked, runsOn }) => {
    const answer = await acts[ACT_KIND.AGENTS_START]({
      taskId,
      idempotencyKey: key,
      ...briefOf(prompt),
      ...(attachments === undefined ? undefined : { attachments: [...attachments] }),
      ...(picked === undefined ? undefined : { model: picked.model, effort: picked.effort }),
      ...(runsOn === CLOUD ? undefined : { runsOn: runsOnOf(runsOn) }),
    }).catch(unanswered("The agent's start"));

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

interface TaskPlace {
  readonly repository: string | undefined;
  readonly relation: TaskCreateRelation | undefined;
}

export function inTree(relation: TaskCreateRelation | undefined): boolean {
  return (
    relation?.kind === TASK_CREATE_RELATION_KIND.SUB_TASK_OF ||
    relation?.kind === TASK_CREATE_RELATION_KIND.PARENT_OF
  );
}

function placeOf(workspaceId: string | undefined, { repository, relation }: TaskPlace) {
  return {
    ...(workspaceId === undefined ? undefined : { workspaceId }),
    ...(repository === undefined || inTree(relation) ? undefined : { repository }),
    ...(relation === undefined ? undefined : { relations: [relation] }),
  };
}

function unanswered(what: string) {
  return (cause: unknown) => {
    console.error(`${what} did not go.`, cause);

    return { failure: AGENT_CALL_FAILURE.UNANSWERED } as const;
  };
}

export function useStartTask(
  workspaceId: string | undefined,
): (ask: StartAsk & TaskPlace) => Promise<StartAnswer> {
  const acts = useHostActs();
  const [key] = useState(randomUUID);
  const [id] = useState(randomUUID);

  return async ({ prompt, attachments, picked, runsOn, ...place }) => {
    const answer = await acts[ACT_KIND.TASKS_START]({
      id,
      ...placeOf(workspaceId, place),
      planning: false,
      agent: {
        idempotencyKey: key,
        ...briefOf(prompt),
        ...(attachments === undefined ? undefined : { attachments: [...attachments] }),
        ...(picked === undefined ? undefined : { model: picked.model, effort: picked.effort }),
        ...(runsOn === CLOUD ? undefined : { runsOn: runsOnOf(runsOn) }),
      },
    }).catch(unanswered("The task's start"));

    if ("failure" in answer) return { refused: startFailureNote(answer.failure) };
    const started = answer.agentStart;

    if (started === undefined) return { taskId: answer.taskId };

    if ("failure" in started) {
      return { taskId: answer.taskId, note: startRefusalWords(started, answer.taskId) };
    }

    return { agentId: started.agent.id, taskId: answer.taskId };
  };
}
