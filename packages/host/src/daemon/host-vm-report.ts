import type { HostedDeviceAgentClient } from "@repo/features";
import {
  type HeldVm,
  SANDBOX_REQUEST_BOUNDS,
  SANDBOX_VM_STATE,
  SANDBOX_VM_WANTED,
  type SandboxVmWanted,
} from "@repo/features/sandbox-request-wire";
import { Array as Arr, Clock, Duration, Effect, Schema } from "effect";
import * as FileSystem from "effect/FileSystem";
import type * as HttpClient from "effect/http/HttpClient";
import { Reporter } from "../effect/seams.js";
import {
  SMOLVM_MACHINE_STATE,
  type SmolvmFailure,
  type SmolvmListed,
  smolvmDelete,
  smolvmDeleteForcedOnConflict,
  smolvmMachinesListed,
} from "../node/smolvm/smolvm-client.js";
import { pruneSmolvmImageSeeds, sweepSmolvmScratch } from "./smolvm-disk.js";

export const HOST_VM_REPORT = {
  EVERY: Duration.minutes(5),
  UNKNOWN_GRACE: Duration.days(7),
  UNKNOWN_FILE: "unknown-vms.json",
} as const;

const UnknownVmsSchema = Schema.Struct({
  deviceId: Schema.String,
  seen: Schema.Record(Schema.String, Schema.Number),
});

type UnknownSeen = Readonly<Record<string, number>>;

const decodeUnknownVms = Schema.decodeUnknownEffect(Schema.fromJsonString(UnknownVmsSchema));

const encodeUnknownVms = Schema.encodeEffect(Schema.fromJsonString(UnknownVmsSchema));

const seenOf = (seen: UnknownSeen, name: string) =>
  Object.hasOwn(seen, name) ? seen[name] : undefined;

export interface HostVmGuard {
  readonly mark: () => number;
  readonly untouchedSince: (name: string, mark: number) => boolean;
  readonly held: <R>(
    name: string,
    mark: number,
    work: Effect.Effect<boolean, never, R>,
  ) => Effect.Effect<boolean, never, R | Reporter | HttpClient.HttpClient>;
  readonly settled: (mark: number) => void;
}

export interface HostVmReportDependencies {
  readonly deviceId: string;
  readonly client: Pick<HostedDeviceAgentClient, "reportSandboxes">;
  readonly socket: string;
  readonly unknownFile: string;
  readonly machines?: string | undefined;
  readonly guard: HostVmGuard;
  readonly forget: (name: string) => Effect.Effect<void>;
}

const heldStateOf = (machine: SmolvmListed): HeldVm["state"] => {
  if (machine.state === SMOLVM_MACHINE_STATE.RUNNING) return SANDBOX_VM_STATE.RUNNING;

  return machine.state === SMOLVM_MACHINE_STATE.PAUSED ||
    machine.state === SMOLVM_MACHINE_STATE.PAUSING
    ? SANDBOX_VM_STATE.PAUSED
    : SANDBOX_VM_STATE.STOPPED;
};

const NOTHING_SEEN: UnknownSeen = {};

const unknownSeenRead = (file: string, deviceId: string) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;

    if (!(yield* fileSystem.exists(file))) return NOTHING_SEEN;
    const kept = yield* decodeUnknownVms(yield* fileSystem.readFileString(file));

    return kept.deviceId === deviceId ? kept.seen : NOTHING_SEEN;
  }).pipe(
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(`the unknown VMs' first sightings were not read: ${String(failure)}`),
        NOTHING_SEEN,
      ),
    ),
  );

const unknownSeenWritten = (file: string, deviceId: string, seen: UnknownSeen) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const writing = `${file}.writing`;
    const encoded = yield* encodeUnknownVms({ deviceId, seen });
    yield* fileSystem.writeFileString(writing, `${encoded}\n`, {
      mode: 0o600,
    });
    yield* fileSystem.rename(writing, file);
  }).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(`the unknown VMs' first sightings were not kept: ${String(failure)}`),
    ),
  );

const reported = (message: string, failure: SmolvmFailure) =>
  Effect.flatMap(Reporter, ({ report }) =>
    Effect.sync(() => report(message, { reason: String(failure) })),
  );

export const hostVmsReported = (
  dependencies: HostVmReportDependencies,
): Effect.Effect<void, never, Reporter | HttpClient.HttpClient | FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const { deviceId, client, socket, unknownFile, machines, guard, forget } = dependencies;
    const mark = guard.mark();
    const listed = yield* smolvmMachinesListed(socket);

    if (machines !== undefined) {
      const pausingVms = new Set(
        listed
          .filter((machine) => machine.state === SMOLVM_MACHINE_STATE.PAUSING)
          .map((machine) => machine.name),
      );

      yield* Effect.ignore(sweepSmolvmScratch(machines, { pausingVms }));
      yield* Effect.ignore(pruneSmolvmImageSeeds(machines));
    }

    const kept = yield* unknownSeenRead(unknownFile, deviceId);
    const now = yield* Clock.currentTimeMillis;
    const grace = Duration.toMillis(HOST_VM_REPORT.UNKNOWN_GRACE);
    const unknown = new Map<string, number>();

    const keptAsSeen = (name: string) => {
      const seen = seenOf(kept, name);

      if (seen !== undefined) unknown.set(name, seen);
    };

    const deletedNow = (name: string, forced: boolean, failed: string) =>
      (forced ? smolvmDeleteForcedOnConflict(socket, name) : smolvmDelete(socket, name)).pipe(
        Effect.andThen(forget(name)),
        Effect.as(true),
        Effect.catch((failure) => Effect.as(reported(failed, failure), false)),
      );

    const eligible = listed
      .filter((machine) => guard.untouchedSince(machine.name, mark))
      .map((machine): HeldVm => ({ name: machine.name, state: heldStateOf(machine) }));

    const reportedNames = new Set(eligible.map((vm) => vm.name));

    for (const { name } of listed) {
      if (!reportedNames.has(name)) keptAsSeen(name);
    }

    const batches = Arr.chunksOf(eligible, SANDBOX_REQUEST_BOUNDS.MAX_LISTED);
    let answering = true;

    for (const batch of batches) {
      const answered = answering ? yield* client.reportSandboxes(deviceId, batch) : undefined;

      if (answered === undefined) {
        answering = false;

        for (const vm of batch) keptAsSeen(vm.name);
        continue;
      }

      const wanted = new Map<string, SandboxVmWanted>(answered.map((vm) => [vm.name, vm.state]));

      for (const vm of batch) {
        const state = wanted.get(vm.name);

        if (state === SANDBOX_VM_WANTED.DELETED) {
          yield* guard.held(
            vm.name,
            mark,
            deletedNow(vm.name, true, "a VM the service deleted was not deleted"),
          );
          continue;
        }

        if (state !== undefined) continue;
        const firstSeen = seenOf(kept, vm.name) ?? now;
        const due = now - firstSeen >= grace && vm.state === SANDBOX_VM_STATE.STOPPED;

        const gone =
          due &&
          (yield* guard.held(
            vm.name,
            mark,
            deletedNow(vm.name, false, "a VM the service does not know was not deleted"),
          ));

        if (!gone) unknown.set(vm.name, firstSeen);
      }
    }

    yield* unknownSeenWritten(unknownFile, deviceId, Object.fromEntries(unknown));
    guard.settled(mark);
  }).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(`this host's VMs were not reported: ${String(failure)}`),
    ),
    Effect.withSpan("hostVmsReported"),
  );
