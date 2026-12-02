/**
 * use-agent-model.ts -- an agent's model and effort as its page's picker changes them: the choice it runs on, the models and efforts it may move to, and why the last change did not take.
 *
 * The panel's chip (`@repo/panel`'s `use-agent-model.ts`) on the phone: a
 * pick is sent as the chip sends it (`AGENTS_CHOOSE`), and the host draws
 * the choice on the agent's row the moment it is asked, so the picker reads
 * it off the agent and a refusal the host takes back reads back too, its
 * words said under the picker until the next change. The models are the
 * ones New agent offers (`useModelCatalog`, `modelOptions`), narrowed to
 * what the agent's harness runs, as the chip narrows them
 * (`runtimeModels`); a pick of a model keeps the agent's effort where the
 * model lists it, else the nearest it lists, and its context window where
 * the model still offers a choice of one (`choiceAtModel`), and its speed
 * where the model has a version at it (`pickedModelId`). Fast, the menu's
 * switch, or Speed in its place for a model with an Ultrafast version,
 * moves the agent among its model's versions, offered only where the
 * harness runs fast versions, and grayed out with why where the catalog
 * lists none beside the model (`speedRead`). Where the agent's workspace
 * has the harness switch on and the reader started the agent, it offers
 * every other harness's models the account pays for too (`switchModels`),
 * which the sheet heads by harness, a pick of one sent as any other is;
 * none while the agent's goal runs, as its held transcript reads it.
 */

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

/** No models read yet. */
const NO_MODELS: readonly CatalogModel[] = [];

/** The agent's model and effort, and the pickers that change them. */
export interface AgentModelPick {
  readonly models: readonly ModelOption[];
  readonly efforts: readonly PickOption[];
  /** The model the agent runs, by its base model's id (`readModelChoice`), as the picker lists it; none before the agent is read. */
  readonly model: string | undefined;
  readonly effort: string | undefined;
  /** Why the last change did not take; none while none failed. */
  readonly note: string | undefined;
  readonly pickModel: (model: string) => void;
  readonly pickEffort: (effort: string) => void;
  /** The speeds the agent's model runs at, the one it runs at, and the pick, or Fast resting where the model runs at one speed alone; none where its harness runs no fast version. */
  readonly speed: SpeedRowChoice | undefined;
}

/**
 * The options with the one the agent runs on among them, last where the
 * list lacks it. Note that a menu picker whose value matches no option draws
 * it empty, as the agent's model did before the catalog was read, or where
 * the catalog no longer offers it for the agent's harness.
 */
function withRunning<Option extends PickOption>(
  options: readonly Option[],
  running: Option | undefined,
): readonly Option[] {
  if (running === undefined || options.some(({ id }) => id === running.id)) return options;

  return [...options, running];
}

/** The model the agent runs as the sheet lists it where the catalog no longer offers it for the agent's harness, under the harness its id names and found as the others are, by its catalog name where the catalog still names it and its provider; none before the agent is read, or for an id that names no harness. */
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

/** The agent's model and effort, `agent` as the page reads it, and the picks that change them from its next step. */
export function useAgentModelPick(
  agentId: string,
  agent: FollowedAgent | undefined,
): AgentModelPick {
  const acts = useHostActs();
  const send = useWrite();
  const read = useModelCatalog();
  const [note, setNote] = useState<string | undefined>(undefined);
  /** How many changes have been sent, so an answer to an earlier one is told apart from the latest. */
  const writes = useRef(0);
  const keepChoice = useKeepAgentChoice(agentId);
  const geminiOn = useGeminiOn(agent?.workspaceId);
  const listed = read?.models ?? NO_MODELS;
  // Note that Gemini's models, its own harness's included, are offered only in a workspace with Gemini on.
  const catalog = useMemo(() => modelsInWorkspace(listed, geminiOn), [listed, geminiOn]);
  const runtime = agent?.runtime;
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });

  const experimentSelect = useMemo(
    () => selectWorkspaceExperiment(agent?.workspaceId, EXPERIMENT.HARNESS_SWITCH),
    [agent?.workspaceId],
  );

  const { data: switchOn = false } = useQuery({ ...appStateQuery, select: experimentSelect });
  // Note that the goal is read off the transcript the host already holds, never followed for it, which the agent's page and a Manager's Settings follow; until a page of it lands, the goal is not known, and the picker offers no other harness's models, as while one runs.
  const transcript = useHeldTranscript(agentId)?.rows;
  const messages = transcript?.messages;
  const older = transcript?.before !== undefined;

  const transcriptRead = transcript !== undefined && transcript.pages > 0;

  const goalRunning = useMemo(
    () =>
      !transcriptRead || messages === undefined ? undefined : goalRuns(messages, older, runtime),
    [transcriptRead, messages, older, runtime],
  );

  // Note that only the agent's starter, known as the reader, may move it to another harness, and never while its goal runs, so any other picker offers its own harness's models alone, as the panel's chip does.
  const switches =
    switchOn &&
    readerId !== undefined &&
    agent?.startedBy?.userId === readerId &&
    goalRunning === false;

  const permissionMode = agent?.permissionMode;
  const onMac = agent?.mac !== undefined;
  const deviceId = agent?.mac?.deviceId;
  const macs = read?.macs;

  // Note that an agent on a Mac the catalog no longer lists, or names by no id, may move to no other harness, since none is known to run there.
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
    // Note that a change refused says why in the sheet, under the picks, and only the latest change's answer is said.
    send(() => acts[ACT_KIND.AGENTS_CHOOSE]({ agentId, ...choice }), {
      refused: (answer) => ("failure" in answer ? chooseFailureNote(answer.failure) : undefined),
      unanswered: chooseFailureNote(AGENT_CALL_FAILURE.UNANSWERED),
      inPlace: (words) => {
        if (write === writes.current) setNote(words);
      },
    }).then((went) => {
      // Note that the agent's own read is read again once the latest change is taken, so an agent the list doesn't hold picks on from it rather than from its first read.
      if (went && write === writes.current) keepChoice();
    });
  };

  // Note that a harness that runs no fast version offers no Fast row at all, as the panel's chip pins none for it.
  const speeds =
    agent === undefined || !runtimeModelRule(runtime).fast
      ? undefined
      : speedRead(offered, agent.model);

  // Note that a move between models or speeds keeps the effort and window where the new one lists them, as the panel's menu does.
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
