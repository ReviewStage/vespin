import { presentedClient } from "@repo/features/client-identity";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { SUPPORTED_MODELS } from "./supported-models.js";

const GEMINI_CLIENT_API_VERSION = 12;

const GEMINI_EFFORTS = ["low", "medium", "high", "xhigh"] as const;

const GEMINI_FALLBACK_EFFORT: ReadonlyMap<string, string> = new Map([
  ["google/gemini-4-neon", "high"],
  ["google/gemini-4-hydrogen", "high"],
  ["google/gemini-4-carbon", "medium"],
]);

interface GeminiSpec {
  readonly efforts: readonly string[];
  readonly fallbackEffort: string;
}

function geminiSpecOf(id: string): GeminiSpec | undefined {
  const model = SUPPORTED_MODELS.find(
    (candidate) => candidate.provider === MODEL_PROVIDER.GOOGLE && candidate.id === id,
  );

  if (model === undefined) return undefined;

  return { efforts: model.efforts, fallbackEffort: GEMINI_FALLBACK_EFFORT.get(id) ?? "high" };
}

export function geminiLaunchEffort(modelId: string, effort: string): string | undefined {
  const spec = geminiSpecOf(`google/${modelId}`);

  if (spec === undefined) return undefined;

  const taken = spec.efforts;

  if (taken.includes(effort)) return effort;

  const wanted = GEMINI_EFFORTS.findIndex((level) => level === effort);

  return wanted < 0 ? spec.fallbackEffort : (taken.at(-1) ?? spec.fallbackEffort);
}

export function geminiChoiceTaken<
  Choice extends { readonly model: string; readonly effort: string },
>(choice: Choice): Choice {
  const taken = geminiSpecOf(choice.model)?.efforts;

  if (choice.effort !== "xhigh" || taken === undefined || taken.includes(choice.effort)) {
    return choice;
  }

  return { ...choice, effort: taken.at(-1) ?? choice.effort };
}

export function readsGemini(request: Request): boolean {
  const client = presentedClient(request.headers);

  return client !== undefined && client.apiVersion >= GEMINI_CLIENT_API_VERSION;
}
