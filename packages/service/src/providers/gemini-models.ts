import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { GEMINI_EFFORTS, SUPPORTED_MODELS } from "./supported-models.js";

function geminiEffortsOf(id: string): readonly string[] | undefined {
  return SUPPORTED_MODELS.find(
    (candidate) => candidate.provider === MODEL_PROVIDER.GOOGLE && candidate.id === id,
  )?.efforts;
}

export function geminiLaunchEffort(modelId: string, effort: string): string | undefined {
  const taken = geminiEffortsOf(`google/${modelId}`);

  if (taken === undefined) return undefined;

  if (taken.includes(effort)) return effort;
  const fallback = modelId === "gemini-4-carbon" ? "medium" : "high";

  return GEMINI_EFFORTS.includes(effort) ? (taken.at(-1) ?? fallback) : fallback;
}

export function geminiChoiceTaken<
  Choice extends { readonly model: string; readonly effort: string },
>(choice: Choice): Choice {
  const taken = geminiEffortsOf(choice.model);

  if (choice.effort !== "xhigh" || taken === undefined || taken.includes(choice.effort)) {
    return choice;
  }

  return { ...choice, effort: taken.at(-1) ?? choice.effort };
}
