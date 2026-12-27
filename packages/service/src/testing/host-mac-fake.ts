import { Database, type DatabaseServices } from "@repo/database/core/query";
import type { KeyRing } from "@repo/database/models/provider-key-seal";
import {
  answerSandboxRequest,
  claimSandboxRequest,
  sandboxRequestsWaiting,
} from "@repo/database/models/sandbox-request-store";
import { device } from "@repo/database/schemas/device";
import { sandboxRequest } from "@repo/database/schemas/device-agent";
import { deviceDb } from "@repo/database/testing";
import { DEVICE_ARCH, type DeviceAgentObject } from "@repo/features/device-agent-wire";
import {
  SANDBOX_FAILURE_CODE,
  SANDBOX_OUTCOME,
  SANDBOX_REQUEST_KIND,
  SANDBOX_VM_STATE,
  type SandboxOutcome,
  sandboxRequestSchema,
} from "@repo/features/sandbox-request-wire";
import { eq } from "drizzle-orm";
import { Clock, Duration, Effect, Fiber, Option, Schema } from "effect";
import { TestClock } from "effect/testing";
import { clockWatch, Sync } from "../sync/watch.js";

export const DEVICE_POLL = Duration.millis(250);

export interface MacSeen {
  readonly sandboxName: string;
  readonly kind: string;
  readonly args: DeviceAgentObject;
  readonly sealed: string;
}

type FakeVmState =
  | typeof SANDBOX_VM_STATE.RUNNING
  | typeof SANDBOX_VM_STATE.STOPPED
  | typeof SANDBOX_VM_STATE.PAUSED;

export interface FakeMac {
  readonly vms: Map<string, FakeVmState>;
  readonly seen: MacSeen[];
  readonly refuses: Set<string>;
  readonly nextOutcomes: Map<string, SandboxOutcome[]>;
  refusesUncoded: boolean;
  readonly silentOn: Set<string>;
  knowsPause: boolean;
  createsSessionless: boolean;
  boots: number;
  beforeGet: Effect.Effect<void, unknown, DatabaseServices>;
}

function booted(mac: FakeMac, name: string) {
  mac.vms.set(name, SANDBOX_VM_STATE.RUNNING);
  mac.boots += 1;

  return { session: `vmm-${mac.boots}` };
}

function answerOf(mac: FakeMac, name: string, kind: string): SandboxOutcome {
  const DONE = SANDBOX_OUTCOME.DONE;
  const KIND = SANDBOX_REQUEST_KIND;
  const queued = mac.nextOutcomes.get(kind)?.shift();

  if (queued !== undefined) return queued;

  if (mac.refuses.has(kind)) {
    return mac.refusesUncoded
      ? { outcome: SANDBOX_OUTCOME.FAILED, reason: "busy" }
      : {
          outcome: SANDBOX_OUTCOME.FAILED,
          code: SANDBOX_FAILURE_CODE.SMOLVM_REFUSED,
          reason: "busy",
        };
  }

  if (kind === KIND.CREATE) {
    const made = booted(mac, name);
    const answer = { kind: KIND.CREATE, arch: DEVICE_ARCH.ARM64 };

    return { outcome: DONE, answer: mac.createsSessionless ? answer : { ...answer, ...made } };
  }

  if (kind === KIND.GET) {
    const state = mac.vms.get(name) ?? SANDBOX_VM_STATE.MISSING;
    const session = state === SANDBOX_VM_STATE.RUNNING ? { session: `vmm-${mac.boots}` } : {};

    return { outcome: DONE, answer: { kind: KIND.GET, state, ...session } };
  }

  if (!mac.knowsPause && (kind === KIND.PAUSE || kind === KIND.RESUME)) {
    return { outcome: SANDBOX_OUTCOME.UNSUPPORTED };
  }

  const wakesOrPutsAway = [KIND.START, KIND.RESUME, KIND.PAUSE, KIND.STOP] as const;

  if (!mac.vms.has(name) && wakesOrPutsAway.some((each) => each === kind)) {
    return { outcome: SANDBOX_OUTCOME.MISSING };
  }

  if (!mac.vms.has(name)) return { outcome: SANDBOX_OUTCOME.FAILED, reason: "no such VM" };

  if (kind === KIND.DELETE) {
    mac.vms.delete(name);

    return { outcome: DONE, answer: { kind: KIND.DELETE } };
  }

  if (kind === KIND.STOP) {
    mac.vms.set(name, SANDBOX_VM_STATE.STOPPED);

    return { outcome: DONE, answer: { kind: KIND.STOP } };
  }

  if (kind === KIND.START) {
    return { outcome: DONE, answer: { kind: KIND.START, ...booted(mac, name) } };
  }

  if (kind === KIND.PAUSE) {
    mac.vms.set(name, SANDBOX_VM_STATE.PAUSED);

    return { outcome: DONE, answer: { kind: KIND.PAUSE } };
  }

  if (kind === KIND.RESUME) {
    return { outcome: DONE, answer: { kind: KIND.RESUME, ...booted(mac, name) } };
  }

  if (kind === KIND.START_COMMAND) return { outcome: DONE, answer: { kind: KIND.START_COMMAND } };

  if (kind === KIND.WRITE_STDIN) return { outcome: DONE, answer: { kind: KIND.WRITE_STDIN } };

  if (kind === KIND.WRITE_FILES) return { outcome: DONE, answer: { kind: KIND.WRITE_FILES } };

  if (kind === KIND.RUN) {
    return { outcome: DONE, answer: { kind: KIND.RUN, exitCode: 0, stdout: "", stderr: "" } };
  }

  return { outcome: SANDBOX_OUTCOME.UNSUPPORTED };
}

const sealedOf = (id: string) =>
  Effect.map(
    Database.use((db) =>
      db
        .select({ sealed: sandboxRequest.sealedArgs })
        .from(sandboxRequest)
        .where(eq(sandboxRequest.id, id)),
    ),
    (rows) => rows[0]?.sealed ?? "",
  );

export const fakeMac = (): FakeMac => ({
  vms: new Map(),
  seen: [],
  refuses: new Set(),
  nextOutcomes: new Map(),
  silentOn: new Set(),
  refusesUncoded: false,
  knowsPause: true,
  createsSessionless: false,
  boots: 0,
  beforeGet: Effect.void,
});

export const requestOf = (seen: MacSeen) =>
  Schema.decodeUnknownSync(sandboxRequestSchema)({ kind: seen.kind, args: seen.args });

export const macSeenNow = (deviceId: string) =>
  Effect.flatMap(Clock.currentTimeMillis, (now) =>
    Database.use((db) =>
      db
        .update(device)
        .set({ lastSeenAt: new Date(now) })
        .where(eq(device.id, deviceId)),
    ),
  );

export const macAnswered = (ring: KeyRing, userId: string, deviceId: string, mac: FakeMac) =>
  Effect.gen(function* () {
    for (const waiting of yield* sandboxRequestsWaiting(yield* deviceDb(userId, deviceId))) {
      if (mac.silentOn.has(waiting.kind)) continue;
      const sealed = yield* sealedOf(waiting.id);

      const claimed = yield* claimSandboxRequest(
        ring,
        yield* deviceDb(userId, deviceId),
        waiting.id,
      );

      if (Option.isNone(claimed)) continue;

      if (waiting.kind === SANDBOX_REQUEST_KIND.GET) yield* mac.beforeGet;
      mac.seen.push({
        sandboxName: waiting.sandboxName,
        kind: waiting.kind,
        args: claimed.value.args,
        sealed,
      });

      yield* answerSandboxRequest(
        ring,
        yield* deviceDb(userId, deviceId),
        waiting.id,
        answerOf(mac, waiting.sandboxName, waiting.kind),
      );
    }
  });

export const answeredUntilDone = <A, E, R>(
  asked: Effect.Effect<A, E, R>,
  answering: Effect.Effect<void, unknown, DatabaseServices>,
  step: Duration.Duration = DEVICE_POLL,
) =>
  Effect.gen(function* () {
    const sync = { watch: () => Effect.succeed(clockWatch(step)) };
    const fiber = yield* Effect.forkChild(Effect.provideService(asked, Sync, sync));

    while (fiber.pollUnsafe() === undefined) {
      yield* Effect.orDie(answering);
      yield* TestClock.adjust(step);
    }

    return yield* Fiber.join(fiber);
  });
