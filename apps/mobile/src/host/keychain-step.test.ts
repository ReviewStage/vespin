import { Effect } from "effect";
import { beforeEach, expect, it } from "vitest";
import { KEYCHAIN_OPERATION, keychainSteps } from "./keychain-step.js";

const TOKEN = "0a1B2c3D".repeat(8);

let reported: unknown[][] = [];

const keychain = keychainSteps((...report) => reported.push(report));

const thrown = (code: string) =>
  Object.assign(new Error(`Could not keep ${TOKEN}`, { cause: { token: TOKEN } }), { code });

beforeEach(() => {
  reported = [];
});

it("reports nothing for a token read, an empty Keychain, or a token kept", async () => {
  const { READ_SHARED, WRITE_SHARED } = KEYCHAIN_OPERATION;

  expect(await Effect.runPromise(keychain.read(READ_SHARED, async () => TOKEN))).toBe(TOKEN);
  expect(await Effect.runPromise(keychain.read(READ_SHARED, async () => null))).toBeNull();
  expect(await Effect.runPromise(keychain.write(WRITE_SHARED, async () => true))).toBe(true);
  expect(reported).toEqual([]);
});

it("reports a thrown read or write by its operation and code alone", async () => {
  const { READ_APP_ONLY, WRITE_SHARED } = KEYCHAIN_OPERATION;

  const read = keychain.read(READ_APP_ONLY, () => Promise.reject(thrown("ERR_KEY_CHAIN")));
  const write = keychain.write(WRITE_SHARED, () => Promise.reject(thrown(TOKEN)));

  expect(await Effect.runPromise(read)).toBeNull();
  expect(await Effect.runPromise(write)).toBe(false);
  expect(reported).toEqual([
    [READ_APP_ONLY, "ERR_KEY_CHAIN"],
    [WRITE_SHARED, "thrown"],
  ]);
});

it("reports a write the Keychain refused", async () => {
  const { WRITE_SHARED } = KEYCHAIN_OPERATION;

  expect(await Effect.runPromise(keychain.write(WRITE_SHARED, async () => false))).toBe(false);
  expect(reported).toEqual([[WRITE_SHARED, "refused"]]);
});
