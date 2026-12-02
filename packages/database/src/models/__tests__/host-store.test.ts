import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import {
  DEVICE_ARCH,
  DEVICE_PLATFORM,
  type DevicePlatform,
} from "@repo/features/device-agent-wire";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import { CONVERSATION_RUNTIME } from "../../storage-vocabulary.js";
import { DEVICE_LAYOUT, getTestDB, startTask } from "../../testing/index.js";
import {
  createAgent,
  readRunnerTokenConversation,
  recordAgentRunnerToken,
} from "../agent-store.js";
import { deviceLayout, registerDevice } from "../device-store.js";
import { enrollOwnDevice, hostBySecret, hostRemoved, hostsOf, removeHost } from "../host-store.js";

/**
 * An account's hosts, over a real dialect: a member's session creates a
 * machine its account never registered, and enrolls its own registered
 * desktop in place, which is then read, listed, and removed as a host is;
 * a removed host's secret and its runners' bearers resolve nothing, and no account enrolls, lists,
 * or removes another's. A Mac that joins again folds the account's other
 * Macs on its machine into it, never another account's, a Linux box's, or
 * itself, and a host's later register never folds.
 * Synthetic accounts, hashes, and machines throughout.
 */

const openAccounts = Effect.gen(function* () {
  const db = yield* Database;
  const [owner, other] = [`user-${randomUUID()}`, `user-${randomUUID()}`];

  for (const id of [owner, other]) {
    yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });
  }

  return { owner, other };
});

/** A host the account's session enrolled under a fresh id, named, on the machine given where its host said one, a Mac unless another platform is given; its id, its secret's hash, and the agents its enroll's fold moved. */
const enrolledHost = (
  userId: string,
  host: { readonly name: string; readonly machineId?: string; readonly platform?: DevicePlatform },
) =>
  Effect.gen(function* () {
    const id = randomUUID();
    const secretHash = `secret-${randomUUID()}`;
    const platform = host.platform ?? DEVICE_PLATFORM.DARWIN;

    const enrolled = yield* enrollOwnDevice(userId, {
      id,
      version: "0.5.0",
      secretHash,
      ...(host.machineId === undefined ? undefined : { machineId: host.machineId }),
      machine: { name: host.name, platform, arch: DEVICE_ARCH.ARM64 },
    });

    return { id, secretHash, folded: Option.getOrThrow(enrolled) };
  });

it.layer(getTestDB())("the host store", (it) => {
  it.effect(
    "a member's session creates a machine its account never registered, under that account alone, and never takes another account's id",
    () =>
      Effect.gen(function* () {
        const { owner, other } = yield* openAccounts;
        const id = randomUUID();
        const ownerHash = `secret-${randomUUID()}`;
        const machine = { name: "Mini", platform: DEVICE_PLATFORM.DARWIN, arch: DEVICE_ARCH.ARM64 };

        const unnamed = yield* enrollOwnDevice(owner, {
          id: randomUUID(),
          version: "0.1.0",
          secretHash: `secret-${randomUUID()}`,
        });

        const created = yield* enrollOwnDevice(owner, {
          id,
          version: "0.1.0",
          secretHash: ownerHash,
          machine,
        });

        const byOther = yield* enrollOwnDevice(other, {
          id,
          version: "0.1.0",
          secretHash: `secret-${randomUUID()}`,
          machine,
        });

        assert.ok(Option.isNone(unnamed), "an enroll naming no machine creates none");
        assert.deepEqual(created, Option.some([]));
        assert.ok(Option.isNone(byOther), "another account's id is never taken");
        assert.deepEqual(
          (yield* hostsOf(owner)).map((host) => [host.id, host.name, host.platform]),
          [[id, "Mini", DEVICE_PLATFORM.DARWIN]],
        );
        assert.deepEqual(yield* hostsOf(other), []);
        assert.deepEqual(
          Option.map(yield* hostBySecret(ownerHash), (host) => host.userId),
          Option.some(owner),
          "the owner's secret still stands",
        );
      }),
  );

  it.effect(
    "a member enrolls its own desktop in place, which is then listed and removed as any machine, and no other account enrolls it",
    () =>
      Effect.gen(function* () {
        const { owner, other } = yield* openAccounts;
        const id = randomUUID();
        yield* registerDevice(owner, { id, name: "Studio", ...DEVICE_LAYOUT });
        const otherHash = `secret-${randomUUID()}`;
        const firstHash = `secret-${randomUUID()}`;
        const rotatedHash = `secret-${randomUUID()}`;

        const byOther = yield* enrollOwnDevice(other, {
          id,
          version: "0.1.0",
          secretHash: otherHash,
        });

        const first = yield* enrollOwnDevice(owner, {
          id,
          version: "0.1.0",
          secretHash: firstHash,
        });

        const listed = yield* hostsOf(owner);
        // Start offers and launches only on what this read answers the starter.
        const layoutForOther = yield* deviceLayout(other, id);

        const rotated = yield* enrollOwnDevice(owner, {
          id,
          version: "0.1.0",
          secretHash: rotatedHash,
        });

        const firstAfterRotate = yield* hostBySecret(firstHash);
        const removedByOther = yield* removeHost(other, id);
        const removed = yield* removeHost(owner, id);

        assert.ok(Option.isNone(byOther), "another account's session enrolls nothing");
        assert.equal(removedByOther, undefined, "another account removes nothing");
        assert.ok(Option.isNone(layoutForOther), "another account starts nothing on it");
        assert.ok(Option.isNone(yield* hostBySecret(otherHash)));
        assert.deepEqual(yield* hostsOf(other), []);
        assert.deepEqual([first, rotated], [Option.some([]), Option.some([])]);
        assert.deepEqual(
          listed.map((host) => [host.id, host.name, host.platform]),
          [[id, "Studio", DEVICE_PLATFORM.DARWIN]],
          "the desktop is listed under its own id and name",
        );
        assert.ok(Option.isNone(firstAfterRotate), "enrolling again refuses the old secret");
        assert.notEqual(removed, undefined, "the remove answers its transaction");
        assert.ok(
          Option.isNone(yield* hostBySecret(rotatedHash)),
          "a removed Mac's secret is refused",
        );
        assert.deepEqual(yield* hostsOf(owner), []);
        assert.equal(yield* hostRemoved(owner, id), true);
      }),
  );

  it.effect("a removed host's agents' runner bearers reach none of their tools", () =>
    Effect.gen(function* () {
      const { owner } = yield* openAccounts;
      const host = yield* enrolledHost(owner, { name: "Box", platform: DEVICE_PLATFORM.LINUX });
      const started = yield* startTask(owner, { name: "Invitations" });

      const { agent } = Option.getOrThrow(
        yield* createAgent(owner, {
          taskId: started.id,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          descriptionSnapshot: "# Invitations\n",
          prompt: null,
          repository: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          machine: AGENT_MACHINE.DEVICE,
          deviceId: host.id,
        }),
      );

      const bearerDigest = "e".repeat(64);
      yield* recordAgentRunnerToken(owner, agent.id, bearerDigest);
      yield* removeHost(owner, host.id);

      assert.ok(Option.isNone(yield* readRunnerTokenConversation(bearerDigest)));
    }),
  );

  it.effect("a fold never reaches another account's Mac on the same machine", () =>
    Effect.gen(function* () {
      const { owner, other } = yield* openAccounts;
      const machineId = "b".repeat(64);
      const others = yield* enrolledHost(other, { name: "Air", machineId });
      const own = yield* enrolledHost(owner, { name: "Air", machineId });

      assert.deepEqual(own.folded, []);
      assert.deepEqual(
        (yield* hostsOf(other)).map((host) => host.id),
        [others.id],
      );
      assert.ok(Option.isSome(yield* hostBySecret(others.secretHash)));
    }),
  );
});
