import { FAILURE_REASON, remedyLabel } from "./failure-remedy.js";
import { modelLabel } from "./model-label.js";
import { readModelChoice } from "./model-search.js";
import {
  type CatalogModel,
  type MacOffer,
  MODEL_PROVIDER,
  type ModelChoice,
  type ModelProvider,
} from "./models-wire.js";

export interface ConnectFailure {
  readonly reason: typeof FAILURE_REASON.CONNECT_AGENTS;
  readonly text: string;
  readonly provider: ModelProvider;
}

const CONNECT_CREDENTIALS = {
  [MODEL_PROVIDER.ANTHROPIC]: "a Claude plan or an Anthropic API key",
  [MODEL_PROVIDER.OPENAI]: "a Codex plan or an OpenAI API key",
  [MODEL_PROVIDER.CURSOR]: "a Grok Build API key",
  [MODEL_PROVIDER.GOOGLE]: "a Gemini API key",
} as const satisfies Record<ModelProvider, string>;

export function modelConnectFailure(model: CatalogModel): ConnectFailure | undefined {
  if (model.credentialMissing !== true) return undefined;

  return {
    reason: FAILURE_REASON.CONNECT_AGENTS,
    text: `${modelLabel(model.id, [model])} cannot run until you connect ${CONNECT_CREDENTIALS[model.provider]}.`,
    provider: model.provider,
  };
}

export function modelConnectWords(model: CatalogModel): string | undefined {
  const connect = modelConnectFailure(model);

  return connect === undefined ? undefined : remedyLabel(connect);
}

export function modelsRunOn(
  models: readonly CatalogModel[] | undefined,
  device: Pick<MacOffer, "providers"> | undefined,
): readonly CatalogModel[] | undefined {
  if (models === undefined || device === undefined) return models;

  const runsThere = (model: CatalogModel) =>
    model.credentialMissing === true && device.providers.includes(model.provider);

  if (!models.some(runsThere)) return models;

  return models.map((model) => (runsThere(model) ? { ...model, credentialMissing: false } : model));
}

export function connectedModels(
  models: readonly CatalogModel[],
  chosen: string | undefined,
): readonly CatalogModel[] {
  return models.filter((model) => model.credentialMissing !== true || model.id === chosen);
}

export function unrunnableChoice(
  models: readonly CatalogModel[],
  choice: ModelChoice,
): ConnectFailure | undefined {
  return unrunnableModel(models, choice.model);
}

export function unrunnableModel(
  models: readonly CatalogModel[],
  modelId: string,
): ConnectFailure | undefined {
  const { base } = readModelChoice(models, modelId);
  const model = models.find((each) => each.id === base);

  return model === undefined ? undefined : modelConnectFailure(model);
}
