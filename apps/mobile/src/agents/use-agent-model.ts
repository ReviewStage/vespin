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
 * model lists it, else the nearest it lists (`effortFor`), its fast version
 * where the agent runs fast and the model has one, and its context window
 * where the model still offers a choice of one. Fast, the menu's switch, moves
 * the agent onto its model's fast version or back, offered only where the
 * harness runs one and the catalog lists one beside the model.
 */

import { chooseFailureNote } from "@repo/features/agent-refusal-words";
import { runtimeModels } from "@repo/features/agent-runtime-models";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { effortFor, effortLabel, effortsOf } from "@repo/features/model-effort";
import { modelLabel, providerOf } from "@repo/features/model-label";
import {
  type CatalogModel,
  MODEL_SPEED,
  MODEL_SPEED_SUFFIX,
  type ModelChoice,
  standardModelIdOf,
} from "@repo/features/models-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { ModelOption, PickOption } from "@repo/ui-native";
import { useMemo, useRef, useState } from "react";
import { useHostActs } from "../host/host-provider.js";
import { atSpeed, effortOptions, modelOptions, useModelCatalog } from "../tasks/use-start.js";
import { useWrite } from "../use-write.js";
import { useFollowedAgent } from "./use-agent.js";

/** No models read yet. */
const NO_MODELS: readonly CatalogModel[] = [];

/** The agent's model and effort, and the pickers that change them. */
export interface AgentModelPick {
  readonly models: readonly ModelOption[];
  readonly efforts: readonly PickOption[];
  /** The model the agent runs, by its standard version's id, as the picker lists it; none before the agent is read. */
  readonly model: string | undefined;
  readonly effort: string | undefined;
  /** Why the last change did not take; none while none failed. */
  readonly note: string | undefined;
  readonly pickModel: (model: string) => void;
  readonly pickEffort: (effort: string) => void;
  /** Fast: whether the agent runs its model's fast version, and the switch; none where the model has none it may run. */
  readonly fast: { readonly on: boolean; readonly toggle: () => void } | undefined;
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

/** The agent's model and effort, and the picks that change them from its next step. */
export function useAgentModelPick(agentId: string): AgentModelPick {
  const acts = useHostActs();
  const send = useWrite();
  const agent = useFollowedAgent(agentId);
  const read = useModelCatalog();
  const [note, setNote] = useState<string | undefined>(undefined);
  /** How many changes have been sent, so an answer to an earlier one is told apart from the latest. */
  const writes = useRef(0);
  const catalog = read?.models ?? NO_MODELS;
  const runtime = agent?.runtime;
  const offered = useMemo(() => runtimeModels(catalog, runtime), [catalog, runtime]);
  const model = agent === undefined ? undefined : standardModelIdOf(agent.model);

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
    });
  };

  // Note that the fast version is the catalog's, listed beside the model, so a model with none offers no switch.
  const fastId =
    model === undefined ? undefined : `${model}${MODEL_SPEED_SUFFIX[MODEL_SPEED.FAST]}`;

  const fastOffered = fastId !== undefined && offered.some(({ id }) => id === fastId);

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
      const id = atSpeed(offered, picked, agent.model);
      const effort = effortFor(effortsOf(offered, id), agent.effort);

      if (effort === undefined) return;
      const windows = offered.find((each) => each.id === id)?.contextWindows;
      choose({
        model: id,
        effort,
        ...(windows === undefined || agent.contextWindow === undefined
          ? undefined
          : { contextWindow: agent.contextWindow }),
      });
    },
    pickEffort: (effort) => {
      if (agent === undefined || effort === agent.effort) return;
      choose({
        model: agent.model,
        effort,
        ...(agent.contextWindow === undefined ? undefined : { contextWindow: agent.contextWindow }),
      });
    },
    fast:
      agent === undefined || model === undefined || fastId === undefined || !fastOffered
        ? undefined
        : {
            on: agent.model === fastId,
            toggle: () => {
              const id = agent.model === fastId ? model : fastId;
              const effort = effortFor(effortsOf(offered, id), agent.effort);

              if (effort === undefined) return;
              const windows = offered.find((each) => each.id === id)?.contextWindows;
              choose({
                model: id,
                effort,
                ...(windows === undefined || agent.contextWindow === undefined
                  ? undefined
                  : { contextWindow: agent.contextWindow }),
              });
            },
          },
  };
}
