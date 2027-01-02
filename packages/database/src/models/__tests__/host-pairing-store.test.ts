import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { DEVICE_ARCH, DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import { HOST_PAIRING_POLL_STATUS } from "@repo/features/host-wire";
import { eq } from "drizzle-orm";
import { Clock, Duration, Effect, Option } from "effect";
import { TestClock } from "effect/testing";
import { vi } from "vitest";
import { Database } from "../../core/query.js";
import { Redis } from "../../core/redis.js";
import { memberDb } from "../../core/scoped-db.js";
import { device } from "../../schemas/device.js";
import { getTestDB, openAccount, openAccounts } from "../../testing/index.js";
import {
  approveHostPairing,
  denyHostPairing,
  HOST_PAIRING,
  HOST_PAIRING_GUESS,
  openHostPairing,
  pollHostPairing,
  readHostPairing,
} from "../host-pairing-store.js";
import { hostBySecret, hostsOf, removeHost } from "../host-store.js";

const LIFETIME_MS = Duration.toMillis(HOST_PAIRING.LIFETIME);

const GRACE_MS = Duration.toMillis(HOST_PAIRING.COLLECT_GRACE);

const MISSED = { guess: HOST_PAIRING_GUESS.MISSED };

const openingOf = (userCode: string = randomUUID()) => ({
  pollSecretHash: `poll-${randomUUID()}`,
  userCode,
  name: "42",
  platform: DEVICE_PLATFORM.LINUX,
  arch: DEVICE_ARCH.X64,
  version: "0.11.0",
  ip: "203.0.113.7",
});

const opened = Effect.gen(function* () {
  const opening = openingOf();
  assert.ok(Option.isSome(yield* openHostPairing(opening)));

  return opening;
});

const approvedBy = (userId: string, userCode: string) =>
  Effect.gen(function* () {
    const deviceId = randomUUID();
    const approved = yield* approveHostPairing(yield* memberDb(userId), userCode, deviceId);
    assert.deepEqual(approved, { guess: HOST_PAIRING_GUESS.FOUND, found: deviceId });

    return deviceId;
  });

const polledOnce = (pollSecretHash: string, secretHash = `secret-${randomUUID()}`) =>
  Effect.andThen(
    TestClock.adjust(HOST_PAIRING.POLL_INTERVAL),
    pollHostPairing(pollSecretHash, secretHash),
  );

const deviceRow = (id: string) =>
  Effect.map(
    Database.use((db) => db.select().from(device).where(eq(device.id, id))),
    (rows) => rows[0],
  );

const listedOf = (userId: string) =>
  Effect.gen(function* () {
    return (yield* hostsOf(yield* memberDb(userId))).map((host) => host.id);
  });

const timeLeft = (key: string) =>
  Effect.flatMap(Redis, ({ use }) => use((client) => client.pttl(key)));

it.layer(getTestDB())("a box's pairing", (it) => {
  it.effect("waits for its approval, then hands its host one secret, once", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const { pollSecretHash, userCode, version: _, ...box } = yield* opened;
      const expiresAt = new Date((yield* Clock.currentTimeMillis) + LIFETIME_MS);
      const secretHash = `secret-${randomUUID()}`;

      const waiting = [
        yield* pollHostPairing(pollSecretHash, secretHash),
        yield* pollHostPairing(pollSecretHash, secretHash),
        yield* polledOnce(pollSecretHash, secretHash),
      ];

      assert.deepEqual(
        waiting.map(({ status }) => status),
        [
          HOST_PAIRING_POLL_STATUS.PENDING,
          HOST_PAIRING_POLL_STATUS.SLOW_DOWN,
          HOST_PAIRING_POLL_STATUS.PENDING,
        ],
      );
      assert.deepEqual(yield* readHostPairing(yield* memberDb(owner), userCode), {
        guess: HOST_PAIRING_GUESS.FOUND,
        found: {
          name: box.name,
          platform: box.platform,
          arch: box.arch,
          ip: box.ip,
          expiresAt,
        },
      });

      const deviceId = yield* approvedBy(owner, userCode);
      const joining = yield* deviceRow(deviceId);
      assert.deepEqual([joining?.pairingExpiresAt, joining?.secretHash], [expiresAt, null]);
      assert.deepEqual(yield* listedOf(owner), [deviceId]);
      yield* TestClock.adjust(HOST_PAIRING.POLL_INTERVAL);

      const handed = yield* Effect.all(
        [
          pollHostPairing(pollSecretHash, secretHash),
          pollHostPairing(pollSecretHash, "another secret"),
        ],
        { concurrency: "unbounded" },
      );

      assert.deepEqual(
        handed.filter(({ status }) => status === HOST_PAIRING_POLL_STATUS.APPROVED),
        [{ status: HOST_PAIRING_POLL_STATUS.APPROVED, deviceId, userId: owner }],
      );
      const collected = yield* deviceRow(deviceId);
      assert.equal(collected?.pairingExpiresAt, null);
      assert.ok(collected.secretHash !== null);
      const caller = yield* hostBySecret(collected.secretHash);
      assert.equal(Option.getOrThrow(caller).deviceId, deviceId);

      assert.deepEqual(yield* polledOnce(pollSecretHash, "a third secret"), {
        status: HOST_PAIRING_POLL_STATUS.EXPIRED,
      });
      assert.equal((yield* deviceRow(deviceId))?.secretHash, collected.secretHash);
      yield* TestClock.adjust(HOST_PAIRING.LIFETIME);
      yield* opened;
      assert.deepEqual(yield* listedOf(owner), [deviceId]);
    }),
  );

  it.effect("is kept as long as it lasts, a late approval's grace included", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const { pollSecretHash, userCode } = yield* opened;
      const keys = [`host-pairing:session:${pollSecretHash}`, `host-pairing:code:${userCode}`];

      for (const key of keys) {
        const left = yield* timeLeft(key);
        assert.ok(left > LIFETIME_MS - 30_000 && left <= LIFETIME_MS, `${left} ms left`);
      }

      yield* TestClock.adjust(LIFETIME_MS - 10_000);
      const deviceId = yield* approvedBy(owner, userCode);
      const collectBy = (yield* Clock.currentTimeMillis) + GRACE_MS;
      const left = yield* timeLeft(`host-pairing:session:${pollSecretHash}`);

      assert.ok(left > GRACE_MS - 30_000 && left <= GRACE_MS, `${left} ms left`);
      assert.equal((yield* deviceRow(deviceId))?.pairingExpiresAt?.getTime(), collectBy);
      yield* TestClock.adjust(20_000);
      assert.equal(
        (yield* polledOnce(pollSecretHash)).status,
        HOST_PAIRING_POLL_STATUS.APPROVED,
        "collected past the pairing's own end, within the grace",
      );
    }),
  );

  it.effect("ends unapproved or uncollected, and the next pairing clears the box it left", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const unapproved = yield* opened;
      const uncollected = yield* opened;
      const deviceId = yield* approvedBy(owner, uncollected.userCode);
      yield* TestClock.adjust(HOST_PAIRING.LIFETIME);

      assert.deepEqual(yield* readHostPairing(yield* memberDb(owner), unapproved.userCode), MISSED);

      for (const { pollSecretHash } of [unapproved, uncollected]) {
        assert.deepEqual(yield* pollHostPairing(pollSecretHash, "a late secret"), {
          status: HOST_PAIRING_POLL_STATUS.EXPIRED,
        });
      }

      assert.deepEqual(yield* listedOf(owner), []);
      assert.equal((yield* deviceRow(deviceId))?.secretHash, null);
      yield* opened;
      assert.equal(yield* deviceRow(deviceId), undefined);
    }),
  );

  it.effect(
    "tells its host when it was denied, or its owner removed its box before it collected",
    () =>
      Effect.gen(function* () {
        const { owner, other } = yield* openAccounts;
        const denied = yield* opened;
        const removed = yield* opened;
        yield* denyHostPairing(yield* memberDb(owner), denied.userCode);
        const deviceId = yield* approvedBy(owner, removed.userCode);
        const joining = yield* deviceRow(deviceId);
        assert.equal(yield* removeHost(yield* memberDb(other), deviceId), undefined);
        assert.deepEqual(yield* deviceRow(deviceId), joining, "no other account removes it");
        yield* removeHost(yield* memberDb(owner), deviceId);

        for (const { pollSecretHash } of [denied, removed]) {
          assert.deepEqual(yield* pollHostPairing(pollSecretHash, `secret-${randomUUID()}`), {
            status: HOST_PAIRING_POLL_STATUS.DENIED,
          });
        }
      }),
  );

  it.effect("goes to one of two members who approve it at once, and leaves the other no box", () =>
    Effect.gen(function* () {
      const { owner, other } = yield* openAccounts;
      const { pollSecretHash, userCode } = yield* opened;
      const members = [owner, other];

      const answers = yield* Effect.forEach(
        members,
        (userId) =>
          Effect.flatMap(memberDb(userId), (db) => approveHostPairing(db, userCode, randomUUID())),
        { concurrency: "unbounded" },
      );

      const winner = answers.findIndex(({ guess }) => guess === HOST_PAIRING_GUESS.FOUND);
      const won = answers[winner];
      const lost = answers[1 - winner];
      assert.ok(won?.guess === HOST_PAIRING_GUESS.FOUND);
      assert.deepEqual(lost, MISSED);
      assert.deepEqual(yield* listedOf(members[winner] ?? ""), [won.found]);
      assert.deepEqual(yield* listedOf(members[1 - winner] ?? ""), []);
      assert.deepEqual(yield* polledOnce(pollSecretHash), {
        status: HOST_PAIRING_POLL_STATUS.APPROVED,
        deviceId: won.found,
        userId: members[winner],
      });
    }),
  );

  it.effect("keeps a code another box already shows to that box", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const first = yield* opened;
      const second = openingOf(first.userCode);

      assert.deepEqual(yield* openHostPairing(second), Option.none());
      yield* approvedBy(owner, first.userCode);
      assert.equal(
        (yield* polledOnce(first.pollSecretHash)).status,
        HOST_PAIRING_POLL_STATUS.APPROVED,
      );
    }),
  );

  it.effect("lets a member miss ten codes in a window, guessed at once or not", () =>
    Effect.gen(function* () {
      const windowMs = Duration.toMillis(HOST_PAIRING.MISS_WINDOW);
      const windowStart = Math.floor(Date.now() / windowMs) * windowMs;
      vi.useFakeTimers({ toFake: ["Date"], now: windowStart });
      const owner = yield* memberDb(yield* openAccount);
      const { userCode } = yield* opened;

      for (let read = 0; read <= HOST_PAIRING.MISS_LIMIT; read++) {
        assert.equal(
          (yield* readHostPairing(owner, userCode)).guess,
          HOST_PAIRING_GUESS.FOUND,
          "a code found costs no guess",
        );
      }

      const guesses = yield* Effect.forEach(
        Array.from({ length: 2 * HOST_PAIRING.MISS_LIMIT }, () => randomUUID()),
        (code) => readHostPairing(owner, code),
        { concurrency: "unbounded" },
      );

      const held = { guess: HOST_PAIRING_GUESS.HELD, heldUntil: new Date(windowStart + windowMs) };
      assert.equal(guesses.filter(({ guess }) => guess === MISSED.guess).length, 10);
      assert.deepEqual(
        guesses.filter(({ guess }) => guess !== MISSED.guess),
        Array.from({ length: 10 }, () => held),
      );
      assert.deepEqual(yield* approveHostPairing(owner, userCode, randomUUID()), held);
    }).pipe(Effect.ensuring(Effect.sync(() => vi.useRealTimers()))),
  );
});
