import { goalRuns } from "@repo/features/agent-goal-model";
import { chooseFailureNote } from "@repo/features/agent-refusal-words";
import {
  modelsInWorkspace,
  runtimeModelRule,
  runtimeModels,
  switchModels,
} from "@repo/features/agent-runtime-models";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { choiceAtModel, effortLabel } from "@repo/features/model-effort";
import { modelLabel, providerOf } from "@repo/features/model-label";
import { pickedModelId, readModelChoice, speedRead } from "@repo/features/model-search";
import type { CatalogModel, ModelChoice } from "@repo/features/models-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  type FollowedAgent,
  selectInboxReader,
  selectWorkspaceExperiment,
} from "@repo/host/app-state-reads";
import { EXPERIMENT } from "@repo/settings";
import type { ModelOption, PickOption, SpeedRowChoice } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { effortOptions, modelOptions, useGeminiOn, useModelCatalog } from "../tasks/use-start.js";
import { useWrite } from "../use-write.js";
import { useHeldTranscript, useKeepAgentChoice } from "./use-agent.js";

const NO_MODELS: readonly CatalogModel[] = [];

export interface AgentModelPick {
  readonly models: readonly ModelOption[];
  readonly efforts: readonly PickOption[];
  readonly model: string | undefined;
  readonly effort: string | undefined;
  readonly note: string | undefined;
  readonly pickModel: (model: string) => void;
  readonly pickEffort: (effort: string) => void;
  readonly speed: SpeedRowChoice | undefined;
}

function withRunning<Option extends PickOption>(
  options: readonly Option[],
  running: Option | undefined,
): readonly Option[] {
  if (running === undefined || options.some(({ id }) => id === running.id)) return options;

  return [...options, running];
}

function runningOption(
  model: string | undefined,
  catalog: readonly CatalogModel[],
): ModelOption | undefined {
  const provider = model === undefined ? undefined : providerOf(model);

  if (model === undefined || provider === undefined) return undefined;
  const name = catalog.find((each) => each.id === model)?.name;

  return {
    id: model,
    label: modelLabel(model, catalog),
    provider,
    terms: name === undefined ? [provider] : [name, provider],
  };
}

export function useAgentModelPick(
  agentId: string,
  agent: FollowedAgent | undefined,
): AgentModelPick {
  const acts = useHostActs();
  const send = useWrite();
  const read = useModelCatalog();
  const [note, setNote] = useState<string | undefined>(undefined);
  const writes = useRef(0);
  const keepChoice = useKeepAgentChoice(agentId);
  const geminiOn = useGeminiOn(agent?.workspaceId);
  const listed = read?.models ?? NO_MODELS;
  const catalog = useMemo(() => modelsInWorkspace(listed, geminiOn), [listed, geminiOn]);
  const runtime = agent?.runtime;
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });

  const experimentSelect = useMemo(
    () => selectWorkspaceExperiment(agent?.workspaceId, EXPERIMENT.HARNESS_SWITCH),
    [agent?.workspaceId],
  );

  const { data: switchOn = false } = useQuery({ ...appStateQuery, select: experimentSelect });
  const transcript = useHeldTranscript(agentId)?.rows;
  const messages = transcript?.messages;
  const older = transcript?.before !== undefined;

  const transcriptRead = transcript !== undefined && transcript.pages > 0;

  const goalRunning = useMemo(
    () =>
      !transcriptRead || messages === undefined ? undefined : goalRuns(messages, older, runtime),
    [transcriptRead, messages, older, runtime],
  );

  const switches =
    switchOn &&
    readerId !== undefined &&
    agent?.startedBy?.userId === readerId &&
    goalRunning === false;

  const permissionMode = agent?.permissionMode;
  const onMac = agent?.mac !== undefined;
  const deviceId = agent?.mac?.deviceId;
  const macs = read?.macs;

  const offered = useMemo(() => {
    if (!switches) return runtimeModels(catalog, runtime);
    const device = macs?.find((each) => each.deviceId === deviceId);
    const macProviders = onMac ? (device?.providers ?? []) : undefined;

    return switchModels(catalog, runtime, { permissionMode, macProviders });
  }, [switches, catalog, runtime, macs, onMac, deviceId, permissionMode]);

  const model = agent === undefined ? undefined : readModelChoice(catalog, agent.model).base;

  const models = useMemo(
    () => withRunning(modelOptions(offered, model), runningOption(model, catalog)),
    [offered, model, catalog],
  );

  const choose = (choice: ModelChoice) => {
    writes.current += 1;
    const write = writes.current;
    setNote(undefined);
    send(() => acts[ACT_KIND.AGENTS_CHOOSE]({ agentId, ...choice }), {
      refused: (answer) => ("failure" in answer ? chooseFailureNote(answer.failure) : undefined),
      unanswered: chooseFailureNote(AGENT_CALL_FAILURE.UNANSWERED),
      inPlace: (words) => {
        if (write === writes.current) setNote(words);
      },
    }).then((went) => {
      if (went && write === writes.current) keepChoice();
    });
  };

  const speeds =
    agent === undefined || !runtimeModelRule(runtime).fast
      ? undefined
      : speedRead(offered, agent.model);

  const chooseAt = (id: string) => {
    if (agent === undefined || id === agent.model) return;
    const next = choiceAtModel(offered, id, agent);

    if (next !== undefined) choose(next);
  };

  return {
    models,
    efforts: withRunning(
      effortOptions(offered, model),
      agent?.effort === undefined
        ? undefined
        : { id: agent.effort, label: effortLabel(agent.effort) },
    ),
    model,
    effort: agent?.effort,
    note,
    pickModel: (picked) => {
      if (agent === undefined || picked === model) return;
      chooseAt(pickedModelId(offered, picked, agent.model));
    },
    pickEffort: (effort) => {
      if (agent === undefined || effort === agent.effort) return;
      choose({
        model: agent.model,
        effort,
        ...(agent.contextWindow === undefined ? undefined : { contextWindow: agent.contextWindow }),
      });
    },
    speed:
      speeds === undefined || "resting" in speeds
        ? speeds
        : {
            speeds: speeds.speeds,
            picked: speeds.speed,
            onPick: (speed) => chooseAt(speeds.idAt(speed)),
          },
  };
}
