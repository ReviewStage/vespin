/**
 * use-start.ts -- what New agent and New task start from: the models the account may start an agent on and the model and effort picked among them, the repositories a workspace reaches and the one a task starts in, where its agent runs, and the two starts themselves.
 *
 * Each read is the panel's, followed on the host while a sheet holds it
 * (`ACT_KIND.AGENTS_MODELS_FOLLOW`, `ACT_KIND.TASKS_REPOSITORIES_FOLLOW`)
 * and read from the document the host writes it into. Each start is the act
 * the panel sends: New agent's `AGENTS_START` on the task, and New task's
 * one `TASKS_START`, which makes the task and starts its agent together, as
 * Home's composer does, the pictures attached going with its words as the
 * panel's attachments do, and in the relation picked, as New task's rows
 * start one. Fast, the panel's switch, or Speed in its place for a model
 * with an Ultrafast version, moves the pick among its model's versions,
 * offered where the catalog lists more than one and grayed out with why
 * where it lists one alone (`speedRead`), and a
 * pick of another model keeps the speed where that model has it
 * (`pickedModelId`), as the panel's menu reads them. A start names a model only
 * where one was picked, so an untouched sheet starts on the account's
 * default at the moment it goes, as the panel's does. A read that could not
 * be read before it listed anything says so, in the panel's words, with Try
 * again, which asks the host to read it again (`AGENTS_MODELS_RETRY`,
 * `TASKS_REPOSITORIES_RETRY`), as the panel's menus do.
 */

import { signedInAccountId } from "@repo/credentials/snapshot";
import { type AgentFork, forkStart } from "@repo/features/agent-fork-model";
import {
  billingRequiredWords,
  localAgentRefusalWords,
  type RefusedCall,
  startFailureWords,
} from "@repo/features/agent-refusal-words";
import { modelsInWorkspace } from "@repo/features/agent-runtime-models";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { AGENT_MACHINE, type AgentAttachment } from "@repo/features/agent-wire";
import type { DevicePlatform } from "@repo/features/device-agent-wire";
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

/** No models read yet. */
const NO_MODELS: readonly CatalogModel[] = [];

/** No devices read yet. */
const NO_DEVICES: readonly MacOffer[] = [];

/** The row Runs on picks for the cloud, beside each device's id. */
export const CLOUD = "cloud";

/** What a start that did not go says, or the agent or task it started. */
export type StartAnswer =
  | { readonly agentId: string; readonly taskId: string }
  | { readonly taskId: string; readonly agentId?: undefined; readonly note?: string | undefined }
  | { readonly refused: string };

/** What a refused agent Start says, by why, naming the device that would not take it where the service said, as the panel's note says it. */
export function startRefusalWords(refused: RefusedCall): string {
  if (refused.failure === AGENT_CALL_FAILURE.LOCAL_AGENT_REFUSED) {
    return localAgentRefusalWords(refused.localAgentRefusal, refused.refusedDevice);
  }

  if (refused.failure === AGENT_CALL_FAILURE.BILLING_REQUIRED) {
    return billingRequiredWords(refused.billingRefusal, refused.billingManager);
  }

  return startFailureWords(refused.failure);
}

/* ----- The model and effort ----- */

/** The model and effort a sheet starts on, and the pickers that change them. */
export interface ModelPick {
  /** The models offered, each once, its fast and Ultrafast versions folded under it as the panel's menu folds them. */
  readonly models: readonly ModelOption[];
  readonly efforts: readonly PickOption[];
  /** What the pickers show: the pick, or the account's default where none was made. */
  readonly shown: ModelChoice | undefined;
  /** What a start names: the pick, or none where nothing was picked. */
  readonly picked: ModelChoice | undefined;
  /** The model shown, by its base model's id (`readModelChoice`), as the models are listed; none before the default is read. */
  readonly model: string | undefined;
  readonly pickModel: (model: string) => void;
  readonly pickEffort: (effort: string) => void;
  /** The speeds the shown model runs at, the one picked, and the pick, or Fast resting where the catalog lists it at one speed alone (`speedRead`); none before the default and the catalog are read. */
  readonly speed: SpeedRowChoice | undefined;
  /** The devices that may run an agent, where the account may run one on its own device; none otherwise. */
  readonly devices: readonly MacOffer[];
  /** Why the models could not be read, where they listed nothing; none while they read or were read. */
  readonly failed: string | undefined;
  /** Reads the models again. */
  readonly retry: () => void;
}

/** What a sheet's models say where they could not be read, in the panel's words. */
const MODELS_READ_FAILED = readFailedWords("the models");

/** Says on the console a Try again the host refused, which leaves the read as it stood. */
function retryRefused(what: string): (cause: unknown) => void {
  return (cause) => console.error(`Reading ${what} again did not land.`, cause);
}

/**
 * The models a picker offers, each once, its fast and Ultrafast versions folded under it,
 * in the order the panel's menu lists them and found as its search finds
 * them (`modelSearchRows`), named as the panel names them; `chosen`, by its
 * base model's id, stays listed before a search however old.
 */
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

/** The efforts a picker offers for the model, as the catalog lists them; none before a model is known. */
export function effortOptions(
  catalog: readonly CatalogModel[],
  model: string | undefined,
): readonly PickOption[] {
  return (model === undefined ? [] : effortsOf(catalog, model)).map((effort) => ({
    id: effort,
    label: effortLabel(effort),
  }));
}

/**
 * The platform of one of the account's devices, by its id, as the models'
 * read lists the devices a task may run its agents on; none while that read
 * hasn't landed, or for a device it doesn't name. Note that the read is
 * followed only while a device is named, so a row of a cloud agent reads
 * nothing, and a row of a device's agent draws its platform's mark on a
 * cold launch without waiting for a sheet to read the devices.
 */
export function useDevicePlatform(deviceId: string | undefined): DevicePlatform | undefined {
  const acts = useHostActs();
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  const following = deviceId === undefined ? undefined : signedInAccountId(account);
  useLiveFollow(following, () => acts[ACT_KIND.AGENTS_MODELS_FOLLOW]());
  const { data } = useQuery({ ...appStateQuery, select: selectModels });

  if (deviceId === undefined) return undefined;

  return data?.rows?.macs?.find((device) => device.deviceId === deviceId)?.platform;
}

/** The models the account may start an agent on, followed while the screen that reads them stands, and the read itself: none before it lands. */
export function useModelCatalog(): ModelsAnswer | undefined {
  return useModelsRead()?.rows;
}

/** The models' read as the host holds it, followed while the screen that reads it stands: its rows once read, and whether it failed. */
function useModelsRead(): AppHostRead<ModelsAnswer> | undefined {
  const acts = useHostActs();
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  useLiveFollow(signedInAccountId(account), () => acts[ACT_KIND.AGENTS_MODELS_FOLLOW]());

  return useQuery({ ...appStateQuery, select: selectModels }).data;
}

/** Whether the workspace has Gemini on, so its models are offered there (`modelsInWorkspace`); off while none is named or read. */
export function useGeminiOn(workspaceId: string | undefined): boolean {
  const select = useMemo(
    () => selectWorkspaceExperiment(workspaceId, EXPERIMENT.GEMINI),
    [workspaceId],
  );

  return useQuery({ ...appStateQuery, select }).data === true;
}

/**
 * The models the account may start an agent on in the workspace named,
 * Gemini's only where it has Gemini on, followed while the sheet
 * stands, and the model and effort picked among them: the account's default
 * until a pick is made, and on a change of model the effort the panel's
 * menu keeps (`effortFor`). A sheet opened from a suggestion starts on the
 * suggestion's model and effort (`seed`), as the panel's draft lays them on
 * its chip.
 */
export function useModelPick(workspaceId: string | undefined, seed?: ModelChoice): ModelPick {
  const acts = useHostActs();
  const held = useModelsRead();
  const reached = useServiceReached();
  const read = held?.rows;
  const { data: fallback } = useQuery({ ...appStateQuery, select: selectAgentDefault });
  const [kept, setPicked] = useState<ModelChoice | undefined>(seed);
  const geminiOn = useGeminiOn(workspaceId);

  // Note that a pick of Gemini's stands only while the workspace has Gemini on, so a sheet moved to a workspace with it off stands on the default again.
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

  // Note that a move between models or speeds keeps the effort where the new one lists it, else the nearest it lists, as the panel's menu does.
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
    // Note that a device still setting itself up takes no agent, so it is not offered.
    devices: (read?.macs ?? NO_DEVICES).filter((device) => device.setup === undefined),
    // Note that a read that failed while the phone does not reach the service says nothing, since the app's one offline notice said why.
    failed: reached && held?.failed === true && read === undefined ? MODELS_READ_FAILED : undefined,
    retry: () => {
      acts[ACT_KIND.AGENTS_MODELS_RETRY]().catch(retryRefused("the models"));
    },
  };
}

/** Runs on's options: Cloud, then each device that may run the agent, by its name. */
export function runsOnOptions(devices: readonly MacOffer[]): readonly PickOption[] {
  return [
    { id: CLOUD, label: RUNS_ON_WORDS.CLOUD },
    ...devices.map((device) => ({ id: device.deviceId, label: device.name })),
  ];
}

/**
 * Runs on's pick: the account's last, the place its last Start named on any
 * device (`selectRunsOnPick`), where that device is offered, else Cloud,
 * until the sheet picks another.
 */
export function useRunsOnPick(
  devices: readonly MacOffer[],
): readonly [string, (place: string) => void] {
  const { data: last } = useQuery({ ...appStateQuery, select: selectRunsOnPick });
  const [picked, setPicked] = useState<string | undefined>(undefined);

  const lastRow =
    last?.machine === AGENT_MACHINE.DEVICE &&
    devices.some((device) => device.deviceId === last.deviceId)
      ? last.deviceId
      : CLOUD;

  return [picked ?? lastRow, setPicked];
}

/** Where a start runs its agent, as it names it: the cloud, or a device by its id. */
export function runsOnOf(place: string) {
  return place === CLOUD
    ? { machine: AGENT_MACHINE.VERCEL }
    : { machine: AGENT_MACHINE.DEVICE, deviceId: place };
}

/* ----- The repository ----- */

/** The repositories a task may start in, and the one it starts in until another is picked. */
export interface RepositoryPick {
  readonly options: readonly PickOption[];
  readonly picked: string | undefined;
  /** The repository chosen for this task, picked or the draft's, as a draft keeps it; none where `picked` is the starting default. */
  readonly chosen: string | undefined;
  readonly pick: (repository: string) => void;
  /** Whether the repositories were read, live or as the phone kept them, so their rows stand to draw. */
  readonly read: boolean;
  /** Whether the service answered the list this session, so none listed means the workspace reaches none; a list the phone kept says no such thing. */
  readonly live: boolean;
  /** Why the repositories could not be read, where they listed nothing; none while they read or were read. */
  readonly failed: string | undefined;
  /** Reads the workspace's repositories again. */
  readonly retry: () => void;
}

/** The repositories a workspace's GitHub reaches, by full name, whether their list has been read or could not be, and what reads it again. */
export interface WorkspaceRepositories {
  /** The repositories as the service answered them this session, or as the phone kept them until it does. */
  readonly listed: readonly string[];
  /** Whether the list was read, live or as the phone kept it, so its rows stand to draw. */
  readonly read: boolean;
  /** Whether the service answered the list this session, so none listed means the workspace reaches none, and a repository it doesn't list is gone; a list the phone kept says neither. */
  readonly live: boolean;
  /** Whether the list could not be read before it listed anything. */
  readonly failed: boolean;
  /** Reads the workspace's repositories again. */
  readonly retry: () => void;
}

/** No repositories read yet. */
const NO_REPOSITORIES: readonly string[] = [];

/**
 * The repositories the workspace's GitHub reaches, followed while the
 * screen that reads them stands, as the panel's chooser follows them
 * (`TASKS_REPOSITORIES_FOLLOW`); none before a workspace is named. Note
 * that the list the phone kept from an earlier read stands as read, so a
 * sheet offers it at once while the service is asked again (`useHeld`).
 */
export function useWorkspaceRepositories(workspaceId: string | undefined): WorkspaceRepositories {
  const acts = useHostActs();
  useLiveFollow(workspaceId, (id) => acts[ACT_KIND.TASKS_REPOSITORIES_FOLLOW]({ workspaceId: id }));
  const read = useHeld(useMemo(() => selectRepositoryList(workspaceId ?? ""), [workspaceId]));
  const rows = heldValue(read);
  const failed = read.standing === HELD_STANDING.NEVER_FAILED;
  // Note that a kept list is drawn but never taken as the service's word, so a pick or a draft's repository newer than the kept one stands until the live list answers; the flag is its own, since a live answer the same as the kept one moves no rows.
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

/**
 * The repositories the workspace's GitHub reaches, followed while the sheet
 * stands, and the one a task starts in: the pick, else the newest the
 * account's tasks were about that the workspace reaches, else the first it
 * lists, as Home's chip starts. A draft's repository (`drafted`) stands
 * until another is picked while the workspace reaches it, and gives way
 * otherwise; it may be named after the sheet opens, as a saved draft is
 * once its workspace is known.
 */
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

  // Note that a pick, made from the list the sheet offers, stands while the live list still holds it, one its member's own token reaches among it, and a list the phone kept says nothing against it; a draft's repository stands only while the workspace still reaches it.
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
    // Note that a read that failed while the phone does not reach the service says nothing here, since the app's one offline notice said why; the list's own `failed` still stands for a screen that draws its region's state.
    failed:
      failed && serviceReached ? repositoryFailureNote(TASK_CALL_FAILURE.UNANSWERED) : undefined,
    retry,
  };
}

/* ----- The starts ----- */

/** The words, pictures, and choices a start carries. */
interface StartAsk {
  /** The words the agent starts on; none for Talk's, which starts it blank, its first words said on the call. */
  readonly prompt: string | undefined;
  /** The pictures attached, in the order attached; none where nothing is. */
  readonly attachments: readonly AgentAttachment[] | undefined;
  readonly picked: ModelChoice | undefined;
  readonly runsOn: string;
}

/** What a start hands its agent: the words, or nothing for Talk's blank start. */
function briefOf(prompt: string | undefined) {
  return prompt === undefined ? { blank: true } : { prompt };
}

/**
 * New agent's start on a task, as the panel's draft sends it
 * (`AGENTS_START`): under one key for the sheet, so a retry after no answer
 * starts the agent once.
 */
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

    if ("failure" in answer) return { refused: startRefusalWords(answer) };

    return { agentId: answer.agent.id, taskId };
  };
}

/**
 * New agent's start as a fork, as the panel's forked draft sends it
 * (`forkStart`): from the source at its message, the words and pictures as
 * a note, the choice only where one was picked, since a fork otherwise runs
 * on its source's, and where it runs left to its source's; under one key
 * for the page, so a retry after no answer starts the agent once.
 */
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

    if ("failure" in answer) return { refused: startRefusalWords(answer) };

    return { agentId: answer.agent.id, taskId };
  };
}

/** Where a new task stands: the workspace and repository it starts in, and the relation it starts in where one was picked. */
interface TaskPlace {
  readonly repository: string | undefined;
  readonly relation: TaskCreateRelation | undefined;
}

/** Whether a relation puts the new task in another's tree, which works in that task's repository. */
export function inTree(relation: TaskCreateRelation | undefined): boolean {
  return (
    relation?.kind === TASK_CREATE_RELATION_KIND.SUB_TASK_OF ||
    relation?.kind === TASK_CREATE_RELATION_KIND.PARENT_OF
  );
}

/** What a start names of where its task stands: its workspace, its repository but in another's tree, whose repository the service takes, and its relation. */
function placeOf(workspaceId: string | undefined, { repository, relation }: TaskPlace) {
  return {
    ...(workspaceId === undefined ? undefined : { workspaceId }),
    ...(repository === undefined || inTree(relation) ? undefined : { repository }),
    ...(relation === undefined ? undefined : { relations: [relation] }),
  };
}

/** A start the host refused or never answered, said as the panel's note says it. */
function unanswered(what: string) {
  return (cause: unknown) => {
    console.error(`${what} did not go.`, cause);

    return { failure: AGENT_CALL_FAILURE.UNANSWERED } as const;
  };
}

/**
 * New task's one start, as Home's composer sends it (`TASKS_START`): the
 * task in the workspace and repository picked, in the relation picked, and
 * its agent on the words, under one key for the sheet. A task made whose
 * agent was refused stands, with why its agent did not start.
 */
export function useStartTask(
  workspaceId: string | undefined,
): (ask: StartAsk & TaskPlace) => Promise<StartAnswer> {
  const acts = useHostActs();
  const [key] = useState(randomUUID);
  // Note that the task's id is minted once, as the agent's key is, so a start sent again makes no second task.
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
      return { taskId: answer.taskId, note: startRefusalWords(started) };
    }

    return { agentId: started.agent.id, taskId: answer.taskId };
  };
}
