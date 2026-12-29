import { type SafeStorage, safeStorage } from "electron";
import type { MainAnswers } from "../../host/host-contract";

const PROBE = "probe";

export function keychainOver(
  storage: Pick<SafeStorage, "encryptStringAsync" | "decryptStringAsync">,
): Pick<MainAnswers, "sealAvailable" | "seal" | "unseal"> {
  return {
    sealAvailable: () =>
      storage.encryptStringAsync(PROBE).then(
        () => true,
        () => false,
      ),
    seal: async (plainText) => (await storage.encryptStringAsync(plainText)).toString("base64"),
    unseal: async (sealed) =>
      (await storage.decryptStringAsync(Buffer.from(sealed, "base64"))).result,
  };
}

export const keychain = keychainOver(safeStorage);
