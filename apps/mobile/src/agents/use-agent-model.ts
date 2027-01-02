import { goalRuns } from "@repo/features/agent-goal-model";
import { chooseFailureNote } from "@repo/features/agent-refusal-words";
import {
  runtimeModelRule,
  runtimeModels,
  switchModels,
  withRunnableWindows,
} from "@repo/features/agent-runtime-models";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { connectedModels, modelsRunOn } from "@repo/features/model-connect";
import {
  choiceAtModel,
  choiceOn,
  effortDescription,
  effortLabel,
} from "@repo/features/model-effort";
import { MODEL_RUNNING_WORD, modelFallbackWords } from "@repo/features/model-fallback";
import { modelLabel, providerOf } from "@repo/features/model-label";
import { pickedModelId, readModelChoice, speedRead } from "@repo/features/model-search";
import { type CatalogModel, MODEL_PROVIDERS, type ModelChoice } from "@repo/features/models-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { FollowedAgent } from "@repo/host/app-state-reads";
import { heldValue } from "@repo/host/held-read";
import {
  type ContextChoice,
  type ModelOption,
  type PickOption,
  type SpeedRowChoice,
  useServiceReached,
} from "@repo/ui-native";
import { useMemo, useRef, useState } from "react";
import { useHostActs } from "../host/host-provider.js";
import {
  contextRead,
  effortOptions,
  modelOptions,
  useCatalogElsewhere,
  useModelsRead,
} from "../tasks/use-start.js";
import { useWrite } from "../use-write.js";
import { modelsSettled } from "./models-settled.js";
import { useHeldTranscript, useKeepAgentChoice } from "./use-agent.js";
import { type AgentPaying, useAgentPaying } from "./use-agent-usage.js";

const NO_MODELS: readonly CatalogModel[] = [];

interface RunningModel {
  readonly id: string;
  readonly label: string;
  readonly why: string;
}

export interface AgentModelPick {
  readonly loading: boolean;
  readonly models: readonly ModelOption[];
  readonly efforts: readonly PickOption[];
  readonly model: string | undefined;
  readonly fallback: RunningModel | undefined;
  readonly effort: string | undefined;
  readonly note: string | undefined;
  readonly pickModel: (model: string) => void;
  readonly pickEffort: (effort: string) => void;
  readonly speed: SpeedRowChoice | undefined;
  readonly context: ContextChoice | undefined;
  readonly paying: AgentPaying;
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

function withFallback(
  options: readonly ModelOption[],
  chosen: string | undefined,
  fallback: RunningModel | undefined,
): readonly ModelOption[] {
  if (fallback === undefined) return options;

  return options.map((option) => {
    if (option.id === fallback.id)
      return { ...option, attention: MODEL_RUNNING_WORD, searchOnly: false };

    return option.id === chosen ? { ...option, hint: fallback.why } : option;
  });
}

export function useAgentModelPick(
  agentId: string,
  agent: FollowedAgent | undefined,
): AgentModelPick {
  const acts = useHostActs();
  const send = useWrite();
  const held = useModelsRead();
  const read = heldValue(held);
  const reached = useServiceReached();
  const [note, setNote] = useState<string | undefined>(undefined);
  const writes = useRef(0);
  const keepChoice = useKeepAgentChoice(agentId);
  const paying = useAgentPaying(agentId, agent);
  const { own, recorded } = paying;
  const runtime = agent?.runtime;

  const heldTranscript = useHeldTranscript(agentId);
  const transcript = heldTranscript?.rows;
  const messages = transcript?.messages;
  const older = transcript?.before !== undefined;

  const transcriptRead = transcript !== undefined && transcript.pages > 0;

  const goalRunning = useMemo(
    () =>
      !transcriptRead || messages === undefined ? undefined : goalRuns(messages, older, runtime),
    [transcriptRead, messages, older, runtime],
  );

  const reach = transcript?.word?.switchReach;
  const permissionMode = agent?.permissionMode;
  const elsewhere = useCatalogElsewhere(agent?.workspaceId);

  const paidElsewhere =
    !own || elsewhere || (reach === undefined && agent?.machine === AGENT_MACHINE.DEVICE);

  const catalog = useMemo(() => {
    const paid = MODEL_PROVIDERS.filter(
      (provider) =>
        paidElsewhere ||
        reach?.paidProviders.includes(provider) === true ||
        reach?.macProviders?.includes(provider) === true,
    );

    return withRunnableWindows(modelsRunOn(read?.models, { providers: paid }) ?? NO_MODELS);
  }, [read?.models, reach, paidElsewhere]);

  const offered = useMemo(() => {
    if (goalRunning !== false || reach === undefined) {
      return runtimeModels(catalog, runtime, recorded);
    }

    const { macProviders, paidProviders } = reach;

    return switchModels(
      catalog,
      runtime,
      { permissionMode, macProviders, paidProviders },
      recorded,
    );
  }, [goalRunning, reach, catalog, runtime, permissionMode, recorded]);

  const model = agent === undefined ? undefined : readModelChoice(catalog, agent.model).base;

  const fell = agent?.modelFallback;

  const active = fell === undefined ? undefined : readModelChoice(catalog, fell.activeModel).base;

  const reason = fell?.reason;

  const fallback = useMemo((): RunningModel | undefined => {
    if (active === undefined || reason === undefined || model === undefined) return undefined;
    const label = modelLabel(active, catalog);

    return {
      id: active,
      label,
      why: modelFallbackWords(reason, { chosen: modelLabel(model, catalog), active: label }),
    };
  }, [active, reason, model, catalog]);

  const models = useMemo(() => {
    const chosen = withRunning(
      modelOptions(connectedModels(offered, model), model),
      runningOption(model, catalog),
    );

    return withFallback(withRunning(chosen, runningOption(active, catalog)), model, fallback);
  }, [offered, model, active, fallback, catalog]);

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
    agent === undefined || !runtimeModelRule(runtime, recorded).fast
      ? undefined
      : speedRead(offered, agent.model);

  const context = agent === undefined ? undefined : contextRead(offered, agent);

  const chooseAt = (id: string) => {
    if (agent === undefined || id === agent.model) return;
    const next = choiceAtModel(offered, id, agent);

    if (next !== undefined) choose(next);
  };

  return {
    loading: reached && !modelsSettled(held.standing, heldTranscript),
    models,
    efforts: withRunning(
      effortOptions(offered, model),
      agent?.effort === undefined
        ? undefined
        : {
            id: agent.effort,
            label: effortLabel(agent.effort),
            hint: effortDescription(agent.effort),
          },
    ),
    model,
    fallback,
    effort: agent?.effort,
    note,
    pickModel: (picked) => {
      if (agent === undefined || picked === model) return;
      chooseAt(pickedModelId(offered, picked, agent.model));
    },
    pickEffort: (effort) => {
      if (agent === undefined || effort === agent.effort) return;
      choose(choiceOn(offered, { model: agent.model, effort }, agent.contextWindow));
    },
    speed:
      speeds === undefined || "resting" in speeds
        ? speeds
        : {
            speeds: speeds.speeds,
            picked: speeds.speed,
            onPick: (speed) => chooseAt(speeds.idAt(speed)),
          },
    context:
      context === undefined
        ? undefined
        : {
            ...context,
            onPick: (window) => {
              if (window !== context.picked) choose(context.choiceAt(window));
            },
          },
    paying,
  };
}
