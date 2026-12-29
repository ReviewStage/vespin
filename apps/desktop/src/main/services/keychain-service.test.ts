import { expect, it } from "vitest";
import { keychainOver } from "./keychain-service";

const PREFIX = "v10";

const unlocked = {
  encryptStringAsync: async (plainText: string) => Buffer.from(PREFIX + plainText),
  decryptStringAsync: async (sealed: Buffer) => ({
    shouldReEncrypt: true,
    result: sealed.toString().slice(PREFIX.length),
  }),
};

const refused = {
  encryptStringAsync: async () => {
    throw new Error("no key");
  },
  decryptStringAsync: async () => {
    throw new Error("temporarily unavailable");
  },
};

it("opens what it sealed, and what an earlier version sealed", async () => {
  const keychain = keychainOver(unlocked);
  const sealedBefore = Buffer.from(`${PREFIX}tokens`).toString("base64");

  expect(await keychain.sealAvailable()).toBe(true);
  expect(await keychain.seal("tokens")).toBe(sealedBefore);
  expect(await keychain.unseal(sealedBefore)).toBe("tokens");
});

it("has no storage where the Keychain gives no key, and fails the read", async () => {
  const keychain = keychainOver(refused);

  expect(await keychain.sealAvailable()).toBe(false);
  await expect(keychain.unseal("djEw")).rejects.toThrow("temporarily unavailable");
});
