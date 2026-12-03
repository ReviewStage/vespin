/**
 * gemini-models.ts -- Gemini's models, and who is offered them and a Gemini API key, while Gemini is built behind `EXPERIMENT.GEMINI`.
 *
 * Gemini's models are a pinned list rather than AI Gateway's catalog
 * (`model-catalog.ts`'s `GATEWAY_PROVIDERS` leaves Google out): the catalog
 * lists Neon, Hydrogen, and Carbon, but not with the efforts Gemini's
 * harness takes of each (it lists Carbon's without `xhigh`), and a list of
 * our own keeps Google out of the one catalog every caller reads, so no
 * Google model reaches anyone the gate below does not admit. No price is
 * pinned, since Gemini's agents run on the member's own key and no model
 * call of ours is priced at them.
 *
 * A Gemini API key is the member's own, not a workspace's, so the member is
 * offered Gemini's models and its key where any workspace they are in has
 * Gemini on (`experimentOnInAnyWorkspaceOf`); where a Start may run one is
 * still each workspace's to say. And only to a client built to read Google
 * as a provider (`HOSTED_API_VERSION` 12, `GEMINI_CLIENT_API_VERSION`), as
 * Cursor once was to 4.
 */

import { experimentOnInAnyWorkspaceOf } from "@repo/database/models/workspace-experiment-store";
import { presentedClient } from "@repo/features/client-identity";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { EXPERIMENT } from "@repo/settings";
import { Effect } from "effect";
import { hostedStoreOrUnavailable } from "../http/http-effect.js";
import type { OfferedModel } from "./model-catalog.js";

/** The first hosted API version whose clients read `google` as a provider (`client-identity.ts`). */
const GEMINI_CLIENT_API_VERSION = 12;

/** The efforts Gemini's harness takes, the least first; Neon and Hydrogen take all four, Carbon the first three. */
const GEMINI_EFFORTS = ["low", "medium", "high", "xhigh"] as const;
const GEMINI_THREE_EFFORTS = GEMINI_EFFORTS.slice(0, 3);

/**
 * Each Gemini model's efforts, the effort a launch falls back to where an
 * agent's is none the model takes, and its window as `agy` runs it, since
 * `agy` manages the window. Neon's 512K is `agy`'s models page
 * (antigravity.google/docs/models.md); that page gives none for Hydrogen or
 * Carbon, so those keep the 1,048,576 the API's model pages give, which bounds
 * them. Efforts are `thinking.md`'s and the models' pages.
 */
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

/** Gemini's models, Neon first, as Google's default (`AGENT_FALLBACK_CHOICE`). */
const GEMINI_MODELS: readonly OfferedModel[] = GEMINI_MODEL_SPECS.map(
  ({ fallbackEffort: _fallback, ...model }) => ({ ...model, provider: MODEL_PROVIDER.GOOGLE }),
);

/**
 * The effort a launch of a Gemini model runs at: the agent's where the model
 * takes it, else the nearest level below it that it does (Carbon at `xhigh`
 * runs at `high`), else the model's fallback.
 */
export function geminiLaunchEffort(modelId: string, effort: string): string | undefined {
  const spec = GEMINI_MODEL_SPECS.find((candidate) => candidate.id === `google/${modelId}`);

  if (spec === undefined) return undefined;

  const taken: readonly string[] = spec.efforts;

  if (taken.includes(effort)) return effort;

  const wanted = GEMINI_EFFORTS.findIndex((level) => level === effort);

  return wanted < 0 ? spec.fallbackEffort : (taken.at(-1) ?? spec.fallbackEffort);
}

/**
 * A saved choice of one of Gemini's models at an effort it no longer takes
 * (Carbon at `xhigh`), lowered to the level a launch would run it at, so
 * start validation does not refuse what an automation or default saved
 * before the picker dropped it. Any other choice is as it was.
 */
export function geminiChoiceTaken<
  Choice extends { readonly model: string; readonly effort: string },
>(choice: Choice): Choice {
  const spec = GEMINI_MODEL_SPECS.find((candidate) => candidate.id === choice.model);
  const taken: readonly string[] | undefined = spec?.efforts;

  // Note that only the retired `xhigh` is lowered; any other effort the model does not take stays for the catalog to refuse.
  if (choice.effort !== "xhigh" || taken === undefined || taken.includes(choice.effort)) {
    return choice;
  }

  return { ...choice, effort: taken.at(-1) ?? choice.effort };
}

/** Whether the client asking reads Google as a provider: one that names a hosted API version from Gemini's on. */
export function readsGemini(request: Request): boolean {
  const client = presentedClient(request.headers);

  return client !== undefined && client.apiVersion >= GEMINI_CLIENT_API_VERSION;
}

/**
 * Whether the member may start an agent on, or keep a default of, one of
 * Gemini's models: where any workspace they are in has Gemini on. A Start
 * is still refused where its own workspace has it off (`start.ts`), and a
 * launch wherever its agent's does (`gemini-sessions.ts`). Note that no
 * client version is asked here, since a Start and a default name only a
 * model a client was offered, which one below Gemini's version never is
 * (`geminiOfferedTo`); and what it is handed back of one, a model's id and
 * an agent's runtime, it reads tolerantly.
 */
export const geminiInAnyWorkspace = (userId: string) =>
  hostedStoreOrUnavailable(experimentOnInAnyWorkspaceOf(userId, EXPERIMENT.GEMINI));

/**
 * Whether the member asking is offered Gemini's models and a Gemini API
 * key: on a client that reads Google, where any workspace they are in has
 * Gemini on. The store is asked only for a client that reads it.
 */
export const geminiOfferedTo = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  request: Request,
) {
  if (!readsGemini(request)) return false;

  return yield* geminiInAnyWorkspace(userId);
});

/** The models given with Gemini's after them where Gemini is offered, the models as they are where it is not. */
export function withGeminiModels(
  models: readonly OfferedModel[],
  geminiOffered: boolean,
): readonly OfferedModel[] {
  return geminiOffered ? [...models, ...GEMINI_MODELS] : models;
}
