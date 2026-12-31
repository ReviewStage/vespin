import { EncryptedStorageUnavailable, returnWatch, type TokenVault } from "@repo/host";
import { Effect } from "effect";
import * as SecureStore from "expo-secure-store";
import { LAUNCH_PHASE, noteLaunchPhase } from "../launch-phases.js";
import { onAppActiveChanged } from "./app-active.js";
import { shareTokenModule } from "./share-token-module.js";

const TOKENS_ITEM = "account-tokens";

const RETIRED_ITEMS = ["host-secret-key", "seal-check-key"] as const;

const KEYCHAIN_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

let retiredForgotten = false;

function forgetRetiredItems(): void {
  if (retiredForgotten) return;
  retiredForgotten = true;

  for (const item of RETIRED_ITEMS) {
    SecureStore.deleteItemAsync(item, KEYCHAIN_OPTIONS).catch(() => undefined);
  }
}

const forgetAppOnlyItem = Effect.ignore(
  Effect.tryPromise(() => SecureStore.deleteItemAsync(TOKENS_ITEM, KEYCHAIN_OPTIONS)),
);

const sharedRead = Effect.orElseSucceed(
  Effect.tryPromise(() => shareTokenModule.readTokens()),
  () => null,
);

const keptShared = (tokens: string) =>
  Effect.orElseSucceed(
    Effect.tryPromise(() => shareTokenModule.keepTokens(tokens)),
    () => false,
  );

const movedFromAppOnly = Effect.gen(function* () {
  const held = yield* Effect.orElseSucceed(
    Effect.tryPromise(() => SecureStore.getItemAsync(TOKENS_ITEM, KEYCHAIN_OPTIONS)),
    () => null,
  );

  if (held === null) return undefined;

  if (yield* keptShared(held)) yield* forgetAppOnlyItem;

  return held;
});

function changedElsewhere(heard: () => void): () => void {
  const rotated = shareTokenModule.addListener("onTokensChanged", heard);

  const returned = returnWatch(false, Date.now);

  const stopHearing = onAppActiveChanged((active) => {
    if (returned(!active)) heard();
  });

  return () => {
    rotated.remove();
    stopHearing();
  };
}

export const keychainTokens: TokenVault = {
  read: Effect.gen(function* () {
    const shared = yield* sharedRead;

    return shared ?? (yield* movedFromAppOnly);
  }).pipe(
    Effect.tap(() =>
      Effect.sync(() => {
        noteLaunchPhase(LAUNCH_PHASE.ACCOUNT);
        forgetRetiredItems();
      }),
    ),
  ),
  write: (tokens) =>
    Effect.flatMap(keptShared(tokens), (kept) =>
      kept ? forgetAppOnlyItem : Effect.fail(new EncryptedStorageUnavailable()),
    ),
  clear: Effect.andThen(
    Effect.ignore(Effect.tryPromise(() => shareTokenModule.clearTokens())),
    forgetAppOnlyItem,
  ),
  changedElsewhere,
};
