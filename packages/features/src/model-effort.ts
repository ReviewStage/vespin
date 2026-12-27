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
import { formatCompact } from "./number-format.js";
import { andList } from "./words.js";

export function effortsOf(models: readonly CatalogModel[], modelId: string): readonly string[] {
  return models.find((model) => model.id === modelId)?.efforts ?? [];
}

function defaultEffortOf(models: readonly CatalogModel[], modelId: string): string | undefined {
  return models.find((model) => model.id === modelId)?.defaultEffort;
}

export function withoutPersistent<Model extends CatalogModel>(
  offered: readonly Model[],
): readonly Model[] {
  return offered.map((model) =>
    model.efforts.includes(PERSISTENT_EFFORT.EFFORT)
      ? { ...model, efforts: model.efforts.filter((effort) => effort !== PERSISTENT_EFFORT.EFFORT) }
      : model,
  );
}

const EFFORT_DESCRIPTION: ReadonlyMap<string, string> = new Map([
  [PERSISTENT_EFFORT.EFFORT, "Keep working on long-running tasks"],
]);

export function effortDescription(effort: string): string | undefined {
  return EFFORT_DESCRIPTION.get(effort);
}

const PERSISTENT_STATUS = {
  PERSISTENT: "∞ Persistent",
  SLEEPING: "∞ Sleeping",
} as const;

const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;

function twoDigits(value: number): string {
  return String(value).padStart(2, "0");
}

function persistentElapsed(elapsedSeconds: number): string {
  const seconds = Math.max(0, Math.floor(elapsedSeconds));

  if (seconds < SECONDS_PER_MINUTE) return `${seconds}s`;

  if (seconds < SECONDS_PER_HOUR) {
    return `${Math.floor(seconds / SECONDS_PER_MINUTE)}m ${twoDigits(seconds % SECONDS_PER_MINUTE)}s`;
  }

  const hours = Math.floor(seconds / SECONDS_PER_HOUR);
  const minutes = Math.floor((seconds % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE);

  return `${hours}h ${twoDigits(minutes)}m ${twoDigits(seconds % SECONDS_PER_MINUTE)}s`;
}

export function persistentStatusWords(sleeping: boolean, startedAt?: number, now?: number): string {
  if (sleeping) return PERSISTENT_STATUS.SLEEPING;

  return startedAt === undefined || now === undefined
    ? PERSISTENT_STATUS.PERSISTENT
    : `${PERSISTENT_STATUS.PERSISTENT} (${persistentElapsed((now - startedAt) / MS_PER_SECOND)})`;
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

export const CONTEXT_WORD = "Context";

const WINDOW_CUT = { THOUSAND: 1_000, TENTH_OF_A_MILLION: 100_000, MILLION: 1_000_000 } as const;

export function windowLabel(tokens: number): string {
  const step = tokens >= WINDOW_CUT.MILLION ? WINDOW_CUT.TENTH_OF_A_MILLION : WINDOW_CUT.THOUSAND;

  return formatCompact(Math.floor(tokens / step) * step);
}

function factorLabel(factor: number): string {
  return `${Number(factor.toFixed(2))}×`;
}

export function longWindowNote(windows: ContextWindows): string {
  const past = `On ${windowLabel(windows.longTokens)}, prompts over ${windowLabel(windows.standardTokens)} tokens cost`;
  const parts: string[] = [];

  if (windows.longInputPriceFactor !== undefined)
    parts.push(`${factorLabel(windows.longInputPriceFactor)} for input`);

  if (windows.longOutputPriceFactor !== undefined)
    parts.push(`${factorLabel(windows.longOutputPriceFactor)} for output`);

  return parts.length === 0 ? `${past} more.` : `${past} ${andList(parts)}.`;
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
