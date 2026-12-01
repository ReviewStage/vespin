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

/** The efforts Gemini's harness takes of each of its models, the least first. */
const GEMINI_EFFORTS = ["low", "medium", "high", "xhigh"] as const;

/** Each Gemini model's whole window, which its harness manages itself. */
const GEMINI_CONTEXT_WINDOW = 1_000_000;

/** Gemini's models, Neon first, as Google's default (`AGENT_FALLBACK_CHOICE`). */
const GEMINI_MODELS: readonly OfferedModel[] = [
  { id: "google/gemini-4-neon", name: "Gemini 4 Neon" },
  { id: "google/gemini-4-hydrogen", name: "Gemini 4 Hydrogen" },
  { id: "google/gemini-4-carbon", name: "Gemini 4 Carbon" },
].map((model) => ({
  ...model,
  provider: MODEL_PROVIDER.GOOGLE,
  efforts: GEMINI_EFFORTS,
  contextWindow: GEMINI_CONTEXT_WINDOW,
}));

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
