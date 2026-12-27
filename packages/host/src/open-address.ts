import { Context, Effect } from "effect";
import type { OpenExternal } from "./host-kernel.js";

export const ActPress = Context.Reference<string | undefined>("@repo/host/ActPress", {
  defaultValue: () => undefined,
});

export const openAddress = Effect.fnUntraced(function* (
  openExternal: OpenExternal,
  url: string,
  landing?: string,
) {
  const press = yield* ActPress;
  yield* Effect.tryPromise(() => openExternal(url, landing, press));
});
