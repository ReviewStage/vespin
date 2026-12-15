import { CONTEXT_WINDOW, type ContextWindow } from "./agent-wire.js";
import {
  type CatalogModel,
  type ContextWindows,
  MODEL_SPEED,
  MODEL_SPEED_SUFFIX,
  type ModelChoice,
  type ModelSpeed,
  PERSISTENT_EFFORT,
} from "./models-wire.js";

export function effortsOf(models: readonly CatalogModel[], modelId: string): readonly string[] {
  return models.find((model) => model.id === modelId)?.efforts ?? [];
}

function defaultEffortOf(models: readonly CatalogModel[], modelId: string): string | undefined {
  return models.find((model) => model.id === modelId)?.defaultEffort;
}

const EFFORT_SCALE: readonly string[] = [
  "none",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
];

function effortRank(effort: string): number | undefined {
  const rank = EFFORT_SCALE.indexOf(effort);

  return rank === -1 ? undefined : rank;
}

export function effortFor(
  efforts: readonly string[],
  chosen: string | undefined,
  defaultEffort?: string,
): string | undefined {
  if (chosen !== undefined && efforts.includes(chosen)) return chosen;

  if (
    chosen === PERSISTENT_EFFORT.EFFORT &&
    defaultEffort !== undefined &&
    efforts.includes(defaultEffort)
  ) {
    return defaultEffort;
  }

  const wanted = chosen === undefined ? undefined : effortRank(chosen);

  if (wanted === undefined) return efforts[0];

  const ranked = efforts
    .flatMap((effort) => {
      const rank = effortRank(effort);

      return rank === undefined ? [] : [{ effort, rank }];
    })
    .sort((a, b) => a.rank - b.rank);

  const below = ranked.filter((each) => each.rank < wanted).at(-1);

  return below?.effort ?? ranked[0]?.effort ?? efforts[0];
}

const EFFORT_LABEL: ReadonlyMap<string, string> = new Map([["xhigh", "Extra high"]]);

export function effortLabel(effort: string): string {
  return EFFORT_LABEL.get(effort) ?? `${effort.charAt(0).toUpperCase()}${effort.slice(1)}`;
}

export const SPEED_WORD = {
  [MODEL_SPEED.STANDARD]: "Standard",
  [MODEL_SPEED.FAST]: "Fast",
  [MODEL_SPEED.ULTRAFAST]: "Ultrafast",
} as const satisfies Record<ModelSpeed, string>;

export const FAST_WORD = SPEED_WORD[MODEL_SPEED.FAST];

export const SPEED_LABEL = "Speed";

export function modelIdAtSpeed(standardId: string, speed: ModelSpeed): string {
  return speed === MODEL_SPEED.STANDARD ? standardId : `${standardId}${MODEL_SPEED_SUFFIX[speed]}`;
}

export function contextWindowsOf(
  models: readonly CatalogModel[],
  modelId: string,
): ContextWindows | undefined {
  return models.find((model) => model.id === modelId)?.contextWindows;
}

export function windowOf(models: readonly CatalogModel[], choice: ModelChoice): ContextWindow {
  return choice.contextWindow === CONTEXT_WINDOW.STANDARD &&
    contextWindowsOf(models, choice.model) !== undefined
    ? CONTEXT_WINDOW.STANDARD
    : CONTEXT_WINDOW.LONG;
}

export function choiceOn(
  models: readonly CatalogModel[],
  pair: { readonly model: string; readonly effort: string },
  window: ContextWindow | undefined,
): ModelChoice {
  const choice = { model: pair.model, effort: pair.effort };

  return windowOf(models, { ...choice, contextWindow: window ?? CONTEXT_WINDOW.LONG }) ===
    CONTEXT_WINDOW.STANDARD
    ? { ...choice, contextWindow: CONTEXT_WINDOW.STANDARD }
    : choice;
}

export function choiceAtModel(
  models: readonly CatalogModel[],
  modelId: string,
  current: {
    readonly effort?: string | undefined;
    readonly contextWindow?: ContextWindow | undefined;
  },
): ModelChoice | undefined {
  const effort = effortFor(
    effortsOf(models, modelId),
    current.effort,
    defaultEffortOf(models, modelId),
  );

  return effort === undefined
    ? undefined
    : choiceOn(models, { model: modelId, effort }, current.contextWindow);
}

export function choiceRequest(choice: ModelChoice): ModelChoice {
  return choice.contextWindow === CONTEXT_WINDOW.STANDARD
    ? { model: choice.model, effort: choice.effort, contextWindow: CONTEXT_WINDOW.STANDARD }
    : { model: choice.model, effort: choice.effort };
}
