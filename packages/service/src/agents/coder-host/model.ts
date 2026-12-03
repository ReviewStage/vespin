import { createAnthropic } from "@ai-sdk/anthropic";
import type { ModelApiProvider } from "@repo/features/provider-key-wire";
import type { LanguageModel } from "ai";
import { Effect, Redacted } from "effect";
import { HostedEnvironment } from "../../environment.js";

const TITLE_MODEL_ID = "claude-haiku-5-5";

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
    const { titleAnthropicApiKey } = yield* HostedEnvironment;

    if (titleAnthropicApiKey === undefined) return undefined;

    return createAnthropic({ apiKey: Redacted.value(titleAnthropicApiKey) })(TITLE_MODEL_ID);
  });
}
