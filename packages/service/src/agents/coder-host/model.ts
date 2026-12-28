import { createOpenAI } from "@ai-sdk/openai";
import type { ModelApiProvider } from "@repo/features/provider-key-wire";
import type { LanguageModel } from "ai";
import { Effect, Redacted } from "effect";
import { HostedEnvironment } from "../../environment.js";

const TITLE_MODEL_ID = "gpt-6-luna";

export interface OwnKey {
  readonly provider: ModelApiProvider;
  readonly key: Redacted.Redacted;
}

export function deploymentTitleModel(): Effect.Effect<
  LanguageModel | undefined,
  never,
  HostedEnvironment
> {
  return Effect.gen(function* () {
    const { titleOpenAiApiKey } = yield* HostedEnvironment;

    if (titleOpenAiApiKey === undefined) return undefined;

    return createOpenAI({ apiKey: Redacted.value(titleOpenAiApiKey) }).responses(TITLE_MODEL_ID);
  });
}
