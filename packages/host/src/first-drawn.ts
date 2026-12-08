import { Context, Effect } from "effect";

export const FirstDrawn = Context.Reference<Effect.Effect<void>>("@repo/host/FirstDrawn", {
  defaultValue: () => Effect.never,
});
