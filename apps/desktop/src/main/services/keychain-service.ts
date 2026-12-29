import { safeStorage } from "electron";
import type { MainAnswers } from "../../host/host-contract";

export const keychain: Pick<MainAnswers, "sealAvailable" | "seal" | "unseal"> = {
  sealAvailable: () => safeStorage.isEncryptionAvailable(),
  seal: (plainText) => safeStorage.encryptString(plainText).toString("base64"),
  unseal: (sealed) => safeStorage.decryptString(Buffer.from(sealed, "base64")),
};
