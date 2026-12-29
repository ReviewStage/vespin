import { Effect } from "effect";
import { EncryptedStorageUnavailable, type SecretCipher } from "../settings-store.js";

const TEST_CIPHER_PREFIX = "sealed:";

export function testCipher(available = true): SecretCipher {
  return {
    isAvailable: Effect.succeed(available),
    encrypt: (plainText) =>
      Effect.succeed(new TextEncoder().encode(`${TEST_CIPHER_PREFIX}${plainText}`)),
    decrypt: (cipherText) => {
      const value = new TextDecoder().decode(cipherText);

      return value.startsWith(TEST_CIPHER_PREFIX)
        ? Effect.succeed(value.slice(TEST_CIPHER_PREFIX.length))
        : Effect.fail(new EncryptedStorageUnavailable());
    },
  };
}
