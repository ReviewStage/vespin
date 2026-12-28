import { Effect, Option, type Redacted } from "effect";
import { HostedEnvironment } from "../environment.js";

export const vespinVoiceKey: Effect.Effect<
  Option.Option<Redacted.Redacted>,
  never,
  HostedEnvironment
> = Effect.gen(function* () {
  const { voiceOpenAiApiKey } = yield* HostedEnvironment;

  return Option.fromNullishOr(voiceOpenAiApiKey);
});

export const vespinDictationKey: Effect.Effect<
  Option.Option<Redacted.Redacted>,
  never,
  HostedEnvironment
> = Effect.gen(function* () {
  const { dictationOpenAiApiKey } = yield* HostedEnvironment;

  return Option.fromNullishOr(dictationOpenAiApiKey);
});
