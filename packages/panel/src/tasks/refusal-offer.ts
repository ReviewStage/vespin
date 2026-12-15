import { choiceOn, effortFor } from "@repo/features/model-effort";
import { offeredModels, readModelChoice, unsearchedModels } from "@repo/features/model-search";
import {
  AGENT_FALLBACK_CHOICE,
  type CatalogModel,
  type ModelChoice,
  type ModelProvider,
} from "@repo/features/models-wire";
import { providerOf } from "./agent-model.js";

export interface RefusalOffer {
  readonly choice: ModelChoice | undefined;
  readonly connect: ModelProvider | undefined;
}

function leadOf(
  pool: readonly CatalogModel[],
  newest: ReadonlySet<string>,
): CatalogModel | undefined {
  const fallbacks = new Set<string>(Object.values(AGENT_FALLBACK_CHOICE).map((each) => each.model));

  return (
    pool.find((model) => fallbacks.has(model.id)) ??
    pool.find((model) => newest.has(model.id)) ??
    pool[0]
  );
}

export function refusalOffer(
  models: readonly CatalogModel[],
  source: Pick<ModelChoice, "model" | "effort">,
): RefusalOffer {
  const provider = providerOf(source.model);
  const { base } = readModelChoice(models, source.model);
  const newest = unsearchedModels(models, undefined);

  const others = offeredModels(models)
    .map((each) => each.model)
    .filter((model) => model.id !== base);

  const otherHarness = others.filter((model) => model.provider !== provider);
  const runs = otherHarness.filter((model) => model.credentialMissing !== true);

  const sameHarness = others.filter(
    (model) => model.provider === provider && model.credentialMissing !== true,
  );

  const lead = leadOf(runs, newest) ?? leadOf(sameHarness, newest);

  const effort =
    lead === undefined ? undefined : effortFor(lead.efforts, source.effort, lead.defaultEffort);

  return {
    choice:
      lead === undefined || effort === undefined
        ? undefined
        : choiceOn(models, { model: lead.id, effort }, undefined),
    connect: runs.length > 0 ? undefined : otherHarness[0]?.provider,
  };
}
