import { middlewareGen } from "@orpc/experimental-effect";
import { PROVIDER_KEY_UNREADABLE } from "@repo/database/models/provider-key-seal";
import { PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
import { Effect, type Redacted } from "effect";
import { HostedEnvironment } from "../environment.js";
import { HOSTED_REFUSAL } from "../http/http-effect.js";
import { logStoreFailure } from "../http/store-failure.js";
import type { HostedCaller, HostedContext } from "../orpc/base.js";
import { ownApiKeyOf } from "./own-api-key.js";

export const openAiKeyMiddleware = middlewareGen<
  HostedContext & HostedCaller,
  { readonly openAiKey: Redacted.Redacted<string> }
>(function* ({ context, next }) {
  const environment = yield* HostedEnvironment;

  const key = yield* ownApiKeyOf(context.userId, PROVIDER_KEY_PROVIDER.OPENAI, environment).pipe(
    Effect.tapError(logStoreFailure),
    Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE),
  );

  if (key === undefined) return yield* Effect.fail(HOSTED_REFUSAL.OPENAI_KEY_MISSING);

  if (key === PROVIDER_KEY_UNREADABLE) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);

  return yield* next({ context: { openAiKey: key } });
});
