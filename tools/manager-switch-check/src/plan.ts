/**
 * plan.ts -- what the Manager switch check asks, and how its outcome reads.
 *
 * The models come from the service's own catalog: for each provider, the
 * model the app falls back to where the catalog lists it with a credential
 * behind it, else the first such model of that provider. A step changes the
 * Manager to its model, sends a chat message, and waits for the reply that
 * names the step's nonce; the overlapped step sends while its change is
 * still under way.
 */

import {
  AGENT_FALLBACK_CHOICE,
  type CatalogModel,
  MODEL_PROVIDER,
  MODEL_SPEED,
  type ModelChoice,
  type ModelProvider,
  modelSpeedOf,
} from "@repo/features/models-wire";

export const STEP_MODE = {
  AWAITED: "awaited",
  OVERLAPPED: "overlapped",
} as const;

type StepMode = (typeof STEP_MODE)[keyof typeof STEP_MODE];

export interface PlannedStep {
  readonly name: string;
  readonly provider: ModelProvider;
  readonly mode: StepMode;
}

export interface StepOutcome {
  readonly step: string;
  readonly model: string;
  readonly runtime: string | undefined;
  readonly changeMs: number | undefined;
  readonly change: string;
  readonly send: string;
  readonly replyMs: number | undefined;
  readonly failure: string | undefined;
}

export type ModelPicks = Readonly<Record<ModelProvider, ModelChoice | undefined>>;

/** Claude, GPT, Gemini, and Claude again, each change awaited before the send; then a send while a cross-harness change is still under way. */
export const STEPS: readonly PlannedStep[] = [
  { name: "start on Claude", provider: MODEL_PROVIDER.ANTHROPIC, mode: STEP_MODE.AWAITED },
  { name: "switch to GPT", provider: MODEL_PROVIDER.OPENAI, mode: STEP_MODE.AWAITED },
  { name: "switch to Gemini", provider: MODEL_PROVIDER.GOOGLE, mode: STEP_MODE.AWAITED },
  { name: "switch to Claude", provider: MODEL_PROVIDER.ANTHROPIC, mode: STEP_MODE.AWAITED },
  {
    name: "send during switch to GPT",
    provider: MODEL_PROVIDER.OPENAI,
    mode: STEP_MODE.OVERLAPPED,
  },
];

const PROVIDER_WORDS = {
  [MODEL_PROVIDER.ANTHROPIC]: "Claude",
  [MODEL_PROVIDER.OPENAI]: "GPT",
  [MODEL_PROVIDER.GOOGLE]: "Gemini",
  [MODEL_PROVIDER.CURSOR]: "Cursor",
} as const satisfies Record<ModelProvider, string>;

const COLUMNS = [
  "step",
  "model",
  "runtime",
  "change ms",
  "change",
  "send",
  "reply ms",
  "result",
] as const;

export const OK = "ok";

const NONE = "-";

function choiceOf(model: CatalogModel, provider: ModelProvider): ModelChoice {
  const preferred = AGENT_FALLBACK_CHOICE[provider].effort;
  const effort = model.efforts.includes(preferred) ? preferred : (model.efforts[0] ?? preferred);

  return { model: model.id, effort };
}

function pickFor(
  models: readonly CatalogModel[],
  provider: ModelProvider,
): ModelChoice | undefined {
  const usable = models.filter(
    (model) =>
      model.provider === provider &&
      model.credentialMissing !== true &&
      modelSpeedOf(model.id) === MODEL_SPEED.STANDARD,
  );

  const fallback = AGENT_FALLBACK_CHOICE[provider].model;
  const picked = usable.find((model) => model.id === fallback) ?? usable[0];

  return picked === undefined ? undefined : choiceOf(picked, provider);
}

function cell(value: number | string | undefined): string {
  return value === undefined ? NONE : String(value);
}

function rowOf(outcome: StepOutcome): readonly string[] {
  return [
    outcome.step,
    outcome.model,
    cell(outcome.runtime),
    cell(outcome.changeMs),
    outcome.change,
    outcome.send,
    cell(outcome.replyMs),
    outcome.failure === undefined ? OK : `FAILED: ${outcome.failure}`,
  ];
}

/** The model each provider the steps name runs on, from the catalog. */
export function modelPicks(models: readonly CatalogModel[]): ModelPicks {
  return {
    [MODEL_PROVIDER.ANTHROPIC]: pickFor(models, MODEL_PROVIDER.ANTHROPIC),
    [MODEL_PROVIDER.OPENAI]: pickFor(models, MODEL_PROVIDER.OPENAI),
    [MODEL_PROVIDER.GOOGLE]: pickFor(models, MODEL_PROVIDER.GOOGLE),
    [MODEL_PROVIDER.CURSOR]: pickFor(models, MODEL_PROVIDER.CURSOR),
  };
}

/** The providers the steps need that the catalog offers no usable model of. */
export function missingProviders(picks: ModelPicks): readonly ModelProvider[] {
  const needed = new Set(STEPS.map((step) => step.provider));

  return [...needed].filter((provider) => picks[provider] === undefined);
}

/** A provider as the check's words name it. */
export function providerWords(provider: ModelProvider): string {
  return PROVIDER_WORDS[provider];
}

/** The outcomes as a table of fixed-width columns. */
export function outcomeTable(outcomes: readonly StepOutcome[]): string {
  const rows = [COLUMNS, ...outcomes.map(rowOf)];

  const widths = COLUMNS.map((_, column) =>
    Math.max(...rows.map((row) => (row[column] ?? "").length)),
  );

  return rows
    .map((row) => row.map((value, column) => value.padEnd(widths[column] ?? 0)).join("  "))
    .join("\n");
}
