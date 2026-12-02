import { EncryptedStorageUnavailable, type TokenVault } from "@repo/host";
import { Effect } from "effect";
import * as SecureStore from "expo-secure-store";
import { LAUNCH_PHASE, noteLaunchPhase } from "../launch-phases.js";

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

export const keychainTokens: TokenVault = {
  read: Effect.orElseSucceed(
    Effect.tryPromise(() => SecureStore.getItemAsync(TOKENS_ITEM, KEYCHAIN_OPTIONS)),
    () => null,
  ).pipe(
    Effect.map((held) => held ?? undefined),
    Effect.tap(() =>
      Effect.sync(() => {
        noteLaunchPhase(LAUNCH_PHASE.ACCOUNT);
        forgetRetiredItems();
      }),
    ),
  ),
  write: (tokens) =>
    Effect.tryPromise({
      try: () => SecureStore.setItemAsync(TOKENS_ITEM, tokens, KEYCHAIN_OPTIONS),
      catch: () => new EncryptedStorageUnavailable(),
    }),
  clear: Effect.ignore(
    Effect.tryPromise(() => SecureStore.deleteItemAsync(TOKENS_ITEM, KEYCHAIN_OPTIONS)),
  ),
};
