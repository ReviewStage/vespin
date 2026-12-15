import type { HostedDeviceAgentClient } from "@repo/features";
import {
  type HeldVm,
  SANDBOX_REQUEST_BOUNDS,
  SANDBOX_VM_STATE,
  SANDBOX_VM_WANTED,
  type SandboxVmWanted,
} from "@repo/features/sandbox-request-wire";
import { Clock, Duration, Effect, Schema } from "effect";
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

export const HOST_VM_REPORT = {
  EVERY: Duration.minutes(5),
  UNKNOWN_GRACE: Duration.days(7),
  UNKNOWN_FILE: "unknown-vms.json",
} as const;

const UnknownVmsSchema = Schema.Record(Schema.String, Schema.Number);

type UnknownVms = typeof UnknownVmsSchema.Type;

const decodeUnknownVms = Schema.decodeUnknownEffect(Schema.fromJsonString(UnknownVmsSchema));

export interface HostVmGuard {
  readonly mark: () => number;
  readonly untouchedSince: (name: string, mark: number) => boolean;
}

export interface HostVmReportDependencies {
  readonly deviceId: string;
  readonly client: Pick<HostedDeviceAgentClient, "reportSandboxes">;
  readonly socket: string;
  readonly unknownFile: string;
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

const unknownVmsRead = (file: string) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const text = yield* fileSystem.readFileString(file);

    return yield* decodeUnknownVms(text);
  }).pipe(Effect.orElseSucceed((): UnknownVms => ({})));

const unknownVmsWritten = (file: string, unknown: UnknownVms) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const writing = `${file}.writing`;
    yield* fileSystem.writeFileString(writing, `${JSON.stringify(unknown)}\n`, { mode: 0o600 });
    yield* fileSystem.rename(writing, file);
  });

const reported = (message: string, failure: SmolvmFailure) =>
  Effect.flatMap(Reporter, ({ report }) =>
    Effect.sync(() => report(message, { reason: String(failure) })),
  );

export const hostVmsReported = (
  dependencies: HostVmReportDependencies,
): Effect.Effect<void, never, Reporter | HttpClient.HttpClient | FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const { deviceId, client, socket, unknownFile, guard, forget } = dependencies;
    const mark = guard.mark();
    const listed = yield* smolvmMachinesListed(socket);

    const held = listed
      .filter((machine) => guard.untouchedSince(machine.name, mark))
      .slice(0, SANDBOX_REQUEST_BOUNDS.MAX_LISTED)
      .map((machine): HeldVm => ({ name: machine.name, state: heldStateOf(machine) }));

    const answered = yield* client.reportSandboxes(deviceId, held);

    if (answered === undefined) return;
    const wanted = new Map<string, SandboxVmWanted>(answered.map((vm) => [vm.name, vm.state]));
    const seen = yield* unknownVmsRead(unknownFile);
    const now = yield* Clock.currentTimeMillis;
    const grace = Duration.toMillis(HOST_VM_REPORT.UNKNOWN_GRACE);
    const unknown: Record<string, number> = {};

    const deletedNow = (name: string, forced: boolean, failed: string) =>
      (forced ? smolvmDeleteForcedOnConflict(socket, name) : smolvmDelete(socket, name)).pipe(
        Effect.andThen(forget(name)),
        Effect.as(true),
        Effect.catch((failure) => Effect.as(reported(failed, failure), false)),
      );

    for (const { name } of held) {
      const state = wanted.get(name);

      if (!guard.untouchedSince(name, mark)) continue;

      if (state === SANDBOX_VM_WANTED.DELETED) {
        yield* deletedNow(name, true, "a VM the service deleted was not deleted");
        continue;
      }

      if (state !== undefined) continue;
      const firstSeen = seen[name] ?? now;

      const gone =
        now - firstSeen >= grace &&
        (yield* deletedNow(name, false, "a VM the service does not know was not deleted"));

      if (!gone) unknown[name] = firstSeen;
    }

    yield* unknownVmsWritten(unknownFile, unknown);
  }).pipe(
    Effect.catch(() => Effect.void),
    Effect.withSpan("hostVmsReported"),
  );
