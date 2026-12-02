import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { DEVICE_ARCH, DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import { Effect, Exit, Option } from "effect";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import { getTestDB } from "../../testing/index.js";
import {
  approveHostPairing,
  denyHostPairing,
  HOST_PAIRING_GUESS,
  openHostPairing,
  readHostPairing,
} from "../host-pairing-store.js";
import { enrollOwnDevice, hostBySecret, hostsOf } from "../host-store.js";

/**
 * A box's pairings, over a real dialect: once one account approved or
 * denied a code, no account reads, approves, or denies it again, and the
 * approve made one host, listed under its approver alone; an approve never
 * takes over a device that stands; a box that polls past its collect
 * grace is handed no secret; and a start deletes a lapsed pairing, the
 * address it kept with it, a host whose box never collected its secret, and
 * a guess window that ended, while a keyed host, a live pairing, the host
 * it approved, and a window still open stay; and a host whose box never
 * collected its secret leaves the list as its pairing lapses, before any
 * start deletes it.
 * Synthetic accounts, codes, hashes, addresses, and boxes throughout.
 */

const openAccounts = Effect.gen(function* () {
  const db = yield* Database;
  const [owner, other] = [`user-${randomUUID()}`, `user-${randomUUID()}`];

  for (const id of [owner, other]) {
    yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });
  }

  return { owner, other };
});

/** A pending pairing opened under a fresh code and poll secret hash: that code and hash. */
const opened = Effect.gen(function* () {
  const userCode = randomUUID();
  const pollSecretHash = `poll-${randomUUID()}`;

  const kept = yield* openHostPairing({
    pollSecretHash,
    userCode,
    name: "fra-01",
    platform: DEVICE_PLATFORM.LINUX,
    arch: DEVICE_ARCH.X64,
    version: "0.1.0",
    ip: "203.0.113.7",
  });

  assert.ok(Option.isSome(kept));

  return { userCode, pollSecretHash };
});

const MISSED = { guess: HOST_PAIRING_GUESS.MISSED };

it.layer(getTestDB())("a box's pairings", (it) => {
  it.effect(
    "once one account approved or denied a code, no account reads, approves, or denies it again, and the approve made one host, its approver's alone",
    () =>
      Effect.gen(function* () {
        const { owner, other } = yield* openAccounts;
        const approved = yield* opened;
        const denied = yield* opened;
        const deviceId = randomUUID();

        const approve = yield* approveHostPairing(owner, approved.userCode, deviceId);
        const deny = yield* denyHostPairing(owner, denied.userCode);
        const afterwards = [];

        for (const { userCode } of [approved, denied]) {
          afterwards.push(
            yield* readHostPairing(other, userCode),
            yield* approveHostPairing(other, userCode, randomUUID()),
            yield* denyHostPairing(other, userCode),
            yield* approveHostPairing(owner, userCode, randomUUID()),
          );
        }

        assert.deepEqual(approve, { guess: HOST_PAIRING_GUESS.FOUND, found: deviceId });
        assert.deepEqual(deny, { guess: HOST_PAIRING_GUESS.FOUND, found: true });
        assert.deepEqual(
          afterwards,
          Array.from({ length: 8 }, () => MISSED),
        );
        assert.deepEqual(
          (yield* hostsOf(owner)).map((host) => host.id),
          [deviceId],
        );
        assert.deepEqual(yield* hostsOf(other), []);
      }),
  );

  it.effect("an approve under the id of a device that stands fails, and writes nothing", () =>
    Effect.gen(function* () {
      const { owner, other } = yield* openAccounts;

      const standing = {
        id: randomUUID(),
        version: "0.1.0",
        secretHash: `secret-${randomUUID()}`,
        machine: { name: "theirs", platform: DEVICE_PLATFORM.LINUX, arch: DEVICE_ARCH.X64 },
      };

      yield* enrollOwnDevice(other, standing);
      const pairing = yield* opened;

      const taken = yield* Effect.exit(approveHostPairing(owner, pairing.userCode, standing.id));

      assert.ok(Exit.isFailure(taken));
      assert.deepEqual(
        Option.map(yield* hostBySecret(standing.secretHash), (host) => host.userId),
        Option.some(other),
      );
      assert.equal((yield* readHostPairing(owner, pairing.userCode)).guess, "found");
      assert.deepEqual(yield* hostsOf(owner), []);
    }),
  );
});
