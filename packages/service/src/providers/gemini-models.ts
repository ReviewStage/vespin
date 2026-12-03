import { experimentOnInAnyWorkspaceOf } from "@repo/database/models/workspace-experiment-store";
import { presentedClient } from "@repo/features/client-identity";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { EXPERIMENT } from "@repo/settings";
import { Effect } from "effect";
import { hostedStoreOrUnavailable } from "../http/http-effect.js";
import type { OfferedModel } from "./model-catalog.js";

const GEMINI_CLIENT_API_VERSION = 12;

const GEMINI_EFFORTS = ["low", "medium", "high", "xhigh"] as const;
const GEMINI_THREE_EFFORTS = GEMINI_EFFORTS.slice(0, 3);

const GEMINI_MODEL_SPECS = [
  {
    id: "google/gemini-4-neon",
    name: "Gemini 4 Neon",
    efforts: GEMINI_EFFORTS,
    fallbackEffort: "high",
    contextWindow: 512_000,
  },
  {
    id: "google/gemini-4-hydrogen",
    name: "Gemini 4 Hydrogen",
    efforts: GEMINI_EFFORTS,
    fallbackEffort: "high",
    contextWindow: 1_048_576,
  },
  {
    id: "google/gemini-4-carbon",
    name: "Gemini 4 Carbon",
    efforts: GEMINI_THREE_EFFORTS,
    fallbackEffort: "medium",
    contextWindow: 1_048_576,
  },
] as const;

const GEMINI_MODELS: readonly OfferedModel[] = GEMINI_MODEL_SPECS.map(
  ({ fallbackEffort: _fallback, ...model }) => ({ ...model, provider: MODEL_PROVIDER.GOOGLE }),
);

export function geminiLaunchEffort(modelId: string, effort: string): string | undefined {
  const spec = GEMINI_MODEL_SPECS.find((candidate) => candidate.id === `google/${modelId}`);

  if (spec === undefined) return undefined;

  const taken: readonly string[] = spec.efforts;

  if (taken.includes(effort)) return effort;

  const wanted = GEMINI_EFFORTS.findIndex((level) => level === effort);

  return wanted < 0 ? spec.fallbackEffort : (taken.at(-1) ?? spec.fallbackEffort);
}

export function geminiChoiceTaken<
  Choice extends { readonly model: string; readonly effort: string },
>(choice: Choice): Choice {
  const spec = GEMINI_MODEL_SPECS.find((candidate) => candidate.id === choice.model);
  const taken: readonly string[] | undefined = spec?.efforts;

  if (choice.effort !== "xhigh" || taken === undefined || taken.includes(choice.effort)) {
    return choice;
  }

  return { ...choice, effort: taken.at(-1) ?? choice.effort };
}

export function readsGemini(request: Request): boolean {
  const client = presentedClient(request.headers);

  return client !== undefined && client.apiVersion >= GEMINI_CLIENT_API_VERSION;
}

export const geminiInAnyWorkspace = (userId: string) =>
  hostedStoreOrUnavailable(experimentOnInAnyWorkspaceOf(userId, EXPERIMENT.GEMINI));

export const geminiOfferedTo = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  request: Request,
) {
  if (!readsGemini(request)) return false;

  return yield* geminiInAnyWorkspace(userId);
});

export function withGeminiModels(
  models: readonly OfferedModel[],
  geminiOffered: boolean,
): readonly OfferedModel[] {
  return geminiOffered ? [...models, ...GEMINI_MODELS] : models;
}
