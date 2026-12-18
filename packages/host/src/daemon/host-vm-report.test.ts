import { utimesSync } from "node:fs";
import { createServer, type Server } from "node:http";
import path from "node:path";
import { NodeFileSystem } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import {
  type HeldVm,
  SANDBOX_VM_STATE,
  SANDBOX_VM_WANTED,
  type WantedVm,
} from "@repo/features/sandbox-request-wire";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { jsonResponse, recordingHttpClient } from "@repo/wire/testing";
import { Duration, Effect, Layer, Schema } from "effect";
import * as FileSystem from "effect/FileSystem";
import { TestClock } from "effect/testing";
import { reporterLayer } from "../effect/seams.js";
import { SMOLVM_MACHINE_STATE } from "../node/smolvm/smolvm-client.js";
import { SMOLVM_MACHINES } from "../testing/smolvm-answering.js";
import { HOST_VM_REPORT, type HostVmGuard, hostVmsReported } from "./host-vm-report.js";

const DEVICE_ID = "8d0f6a52-58d8-4d6b-9d1f-0e8e1d3f6c11";

type MachineState = (typeof SMOLVM_MACHINE_STATE)[keyof typeof SMOLVM_MACHINE_STATE];

interface Asked {
  readonly method: string;
  readonly url: string;
}

const listedSmolvm = (socket: string, machines: Map<string, MachineState>) =>
  Effect.acquireRelease(
    Effect.callback<{ readonly asked: Asked[]; readonly server: Server }>((resume) => {
      const asked: Asked[] = [];

      const server = createServer((request, response) => {
        const url = new URL(request.url ?? "/", "http://smolvm");
        const method = request.method ?? "";
        asked.push({ method, url: `${url.pathname}${url.search}` });
        response.writeHead(200, { "content-type": "application/json" });

        if (url.pathname === SMOLVM_MACHINES && method === "GET") {
          return response.end(
            JSON.stringify({
              machines: [...machines].map(([name, state]) => ({ name, state })),
            }),
          );
        }

        const name = decodeURIComponent(url.pathname.slice(SMOLVM_MACHINES.length + 1));

        if (method === "DELETE") machines.delete(name);
        response.end(JSON.stringify({ deleted: name }));
      });

      server.listen(socket, () => {
        resume(Effect.succeed({ asked, server }));
      });
    }),
    ({ server }) =>
      Effect.callback<void>((resume) => {
        server.close(() => resume(Effect.void));
      }),
  );

const decodeUnknownKept = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Struct({
      deviceId: Schema.String,
      seen: Schema.Record(Schema.String, Schema.Number),
    }),
  ),
);

const guardOf = (untouched: (name: string) => boolean): HostVmGuard => ({
  mark: () => 0,
  untouchedSince: untouched,
  held: (name, _mark, work) => (untouched(name) ? work : Effect.succeed(false)),
  settled: () => undefined,
});

const EVERYTHING_UNTOUCHED = guardOf(() => true);

interface Reporting {
  readonly answer: (vms: readonly HeldVm[]) => readonly WantedVm[] | undefined;
  readonly guard?: HostVmGuard;
  readonly machines?: string;
}

const hostWith = (machines: Map<string, MachineState>) =>
  Effect.gen(function* () {
    const folder = yield* temporaryDirectoryScoped();
    const socket = path.join(folder, "s.sock");
    const unknownFile = path.join(folder, HOST_VM_REPORT.UNKNOWN_FILE);
    const smolvm = yield* listedSmolvm(socket, machines);
    const reported: (readonly HeldVm[])[] = [];
    const forgotten: string[] = [];

    const report = ({ answer, guard, machines: machinesDir }: Reporting) =>
      hostVmsReported({
        deviceId: DEVICE_ID,
        client: {
          reportSandboxes: (_deviceId, vms) =>
            Effect.sync(() => {
              reported.push(vms);

              return answer(vms);
            }),
        },
        socket,
        unknownFile,
        machines: machinesDir,
        guard: guard ?? EVERYTHING_UNTOUCHED,
        forget: (name) => Effect.sync(() => forgotten.push(name)),
      });

    const unknownKept = Effect.flatMap(FileSystem.FileSystem, (fileSystem) =>
      Effect.flatMap(fileSystem.readFileString(unknownFile), decodeUnknownKept).pipe(
        Effect.map((kept) => (kept.deviceId === DEVICE_ID ? kept.seen : { otherDevice: 0 })),
      ),
    );

    const keptFor = (deviceId: string, seen: Readonly<Record<string, number>>) =>
      Effect.flatMap(FileSystem.FileSystem, (fileSystem) =>
        fileSystem.writeFileString(unknownFile, JSON.stringify({ deviceId, seen })),
      );

    const changes = () => smolvm.asked.filter((ask) => ask.method !== "GET");

    return { report, reported, forgotten, unknownKept, keptFor, changes };
  });

const hostLayer = Layer.mergeAll(
  NodeFileSystem.layer,
  reporterLayer(() => undefined),
  recordingHttpClient(() => jsonResponse({}, 500)).layer,
);

const allWanted =
  (wanted: Readonly<Record<string, WantedVm["state"]>>) =>
  (vms: readonly HeldVm[]): readonly WantedVm[] =>
    vms.flatMap((vm) => {
      const state = Object.hasOwn(wanted, vm.name) ? wanted[vm.name] : undefined;

      return state === undefined ? [] : [{ name: vm.name, state }];
    });

describe("hostVmsReported", () => {
  it.effect(
    "deletes a VM the service has deleted and leaves every VM it still knows as it stands",
    () =>
      Effect.gen(function* () {
        const machines = new Map<string, MachineState>([
          ["agent-deleted", SMOLVM_MACHINE_STATE.RUNNING],
          ["agent-running", SMOLVM_MACHINE_STATE.RUNNING],
          ["agent-paused", SMOLVM_MACHINE_STATE.PAUSED],
          ["agent-stopped", SMOLVM_MACHINE_STATE.STOPPED],
          ["agent-creating", SMOLVM_MACHINE_STATE.CREATED],
          ["agent-later", SMOLVM_MACHINE_STATE.RUNNING],
        ]);

        const host = yield* hostWith(machines);

        yield* host.report({
          answer: allWanted({
            "agent-deleted": SANDBOX_VM_WANTED.DELETED,
            "agent-running": SANDBOX_VM_WANTED.STOPPED,
            "agent-paused": SANDBOX_VM_WANTED.STOPPED,
            "agent-stopped": SANDBOX_VM_WANTED.RUNNING,
            "agent-creating": SANDBOX_VM_WANTED.RUNNING,
            "agent-later": "unknown",
          }),
        });

        expect(host.reported).toEqual([
          [
            { name: "agent-deleted", state: SANDBOX_VM_STATE.RUNNING },
            { name: "agent-running", state: SANDBOX_VM_STATE.RUNNING },
            { name: "agent-paused", state: SANDBOX_VM_STATE.PAUSED },
            { name: "agent-stopped", state: SANDBOX_VM_STATE.STOPPED },
            { name: "agent-creating", state: SANDBOX_VM_STATE.STOPPED },
            { name: "agent-later", state: SANDBOX_VM_STATE.RUNNING },
          ],
        ]);
        expect(host.changes()).toEqual([
          { method: "DELETE", url: `${SMOLVM_MACHINES}/agent-deleted` },
        ]);
        expect(host.forgotten).toEqual(["agent-deleted"]);
        expect([...machines.keys()]).toEqual([
          "agent-running",
          "agent-paused",
          "agent-stopped",
          "agent-creating",
          "agent-later",
        ]);
        expect(yield* host.unknownKept).toEqual({});
      }).pipe(Effect.scoped, Effect.provide(hostLayer)),
  );

  it.effect(
    "keeps a VM the service does not know for seven days, never stopping it, then deletes it",
    () =>
      Effect.gen(function* () {
        const machines = new Map<string, MachineState>([
          ["agent-orphan", SMOLVM_MACHINE_STATE.STOPPED],
        ]);

        const host = yield* hostWith(machines);
        const unknown = { answer: allWanted({}) };
        yield* TestClock.adjust(Duration.hours(1));
        const firstSeen = Duration.toMillis(Duration.hours(1));

        yield* host.report(unknown);

        expect(yield* host.unknownKept).toEqual({ "agent-orphan": firstSeen });

        yield* TestClock.adjust(
          Duration.subtract(HOST_VM_REPORT.UNKNOWN_GRACE, Duration.millis(1)),
        );
        yield* host.report(unknown);

        expect(host.changes()).toEqual([]);
        expect(yield* host.unknownKept).toEqual({ "agent-orphan": firstSeen });

        yield* TestClock.adjust(Duration.millis(1));
        yield* host.report(unknown);

        expect(host.changes()).toEqual([
          { method: "DELETE", url: `${SMOLVM_MACHINES}/agent-orphan` },
        ]);
        expect(machines.size).toBe(0);
        expect(yield* host.unknownKept).toEqual({});
      }).pipe(Effect.scoped, Effect.provide(hostLayer)),
  );

  it.effect("forgets an unknown VM once the service knows it or it is gone", () =>
    Effect.gen(function* () {
      const machines = new Map<string, MachineState>([
        ["agent-known-later", SMOLVM_MACHINE_STATE.STOPPED],
        ["agent-gone", SMOLVM_MACHINE_STATE.STOPPED],
      ]);

      const host = yield* hostWith(machines);
      yield* host.report({ answer: allWanted({}) });

      expect(Object.keys(yield* host.unknownKept)).toEqual(["agent-known-later", "agent-gone"]);

      machines.delete("agent-gone");
      yield* host.report({ answer: allWanted({ "agent-known-later": SANDBOX_VM_WANTED.STOPPED }) });

      expect(yield* host.unknownKept).toEqual({});

      yield* TestClock.adjust(HOST_VM_REPORT.UNKNOWN_GRACE);
      yield* host.report({ answer: allWanted({}) });

      expect(host.changes()).toEqual([]);
      expect(machines.has("agent-known-later")).toBe(true);
    }).pipe(Effect.scoped, Effect.provide(hostLayer)),
  );

  it.effect("leaves a VM a request has touched since the listing, whatever the answer says", () =>
    Effect.gen(function* () {
      const machines = new Map<string, MachineState>([
        ["agent-creating", SMOLVM_MACHINE_STATE.CREATED],
        ["agent-busy", SMOLVM_MACHINE_STATE.RUNNING],
        ["agent-deleted", SMOLVM_MACHINE_STATE.STOPPED],
      ]);

      const host = yield* hostWith(machines);
      let creating = false;

      const guard = guardOf(
        (name) => name !== "agent-busy" && !(name === "agent-creating" && creating),
      );

      yield* host.report({
        guard,
        answer: (vms) => {
          creating = true;

          return vms.map((vm) => ({ name: vm.name, state: SANDBOX_VM_WANTED.DELETED }));
        },
      });

      expect(host.reported.flat().map((vm) => vm.name)).toEqual([
        "agent-creating",
        "agent-deleted",
      ]);
      expect(host.changes()).toEqual([
        { method: "DELETE", url: `${SMOLVM_MACHINES}/agent-deleted` },
      ]);
    }).pipe(Effect.scoped, Effect.provide(hostLayer)),
  );

  it.effect("does nothing when the service cannot answer a report", () =>
    Effect.gen(function* () {
      const machines = new Map<string, MachineState>([
        ["agent-orphan", SMOLVM_MACHINE_STATE.STOPPED],
      ]);

      const host = yield* hostWith(machines);
      yield* host.report({ answer: allWanted({}) });
      yield* TestClock.adjust(HOST_VM_REPORT.UNKNOWN_GRACE);
      yield* host.report({ answer: () => undefined });

      expect(host.changes()).toEqual([]);
      expect(yield* host.unknownKept).toEqual({ "agent-orphan": 0 });
    }).pipe(Effect.scoped, Effect.provide(hostLayer)),
  );
  it.effect("never deletes an unknown VM while it runs, however long it has been seen", () =>
    Effect.gen(function* () {
      const machines = new Map<string, MachineState>([
        ["agent-running", SMOLVM_MACHINE_STATE.RUNNING],
        ["agent-paused", SMOLVM_MACHINE_STATE.PAUSED],
      ]);

      const host = yield* hostWith(machines);
      yield* host.report({ answer: allWanted({}) });
      yield* TestClock.adjust(Duration.sum(HOST_VM_REPORT.UNKNOWN_GRACE, Duration.days(1)));
      yield* host.report({ answer: allWanted({}) });

      expect(host.changes()).toEqual([]);
      expect(yield* host.unknownKept).toEqual({ "agent-running": 0, "agent-paused": 0 });
    }).pipe(Effect.scoped, Effect.provide(hostLayer)),
  );

  it.effect("keeps the first sighting of an unknown VM a request is busy with", () =>
    Effect.gen(function* () {
      const machines = new Map<string, MachineState>([
        ["agent-orphan", SMOLVM_MACHINE_STATE.STOPPED],
      ]);

      const host = yield* hostWith(machines);
      yield* host.report({ answer: allWanted({}) });
      yield* TestClock.adjust(HOST_VM_REPORT.UNKNOWN_GRACE);
      yield* host.report({ answer: allWanted({}), guard: guardOf(() => false) });

      expect(yield* host.unknownKept).toEqual({ "agent-orphan": 0 });

      yield* host.report({ answer: allWanted({}) });

      expect(host.changes()).toEqual([
        { method: "DELETE", url: `${SMOLVM_MACHINES}/agent-orphan` },
      ]);
    }).pipe(Effect.scoped, Effect.provide(hostLayer)),
  );

  it.effect("starts an unknown VM's wait afresh for a host enrolled again", () =>
    Effect.gen(function* () {
      const machines = new Map<string, MachineState>([
        ["agent-orphan", SMOLVM_MACHINE_STATE.STOPPED],
      ]);

      const host = yield* hostWith(machines);
      yield* host.keptFor("1f0e9d8c-7b6a-4c5d-9e4f-3a2b1c0d9e8f", { "agent-orphan": 0 });
      yield* TestClock.adjust(HOST_VM_REPORT.UNKNOWN_GRACE);
      yield* host.report({ answer: allWanted({}) });

      expect(host.changes()).toEqual([]);
      expect(yield* host.unknownKept).toEqual({
        "agent-orphan": Duration.toMillis(HOST_VM_REPORT.UNKNOWN_GRACE),
      });
    }).pipe(Effect.scoped, Effect.provide(hostLayer)),
  );

  it.effect("reports a host's VMs past the wire's limit in further batches", () =>
    Effect.gen(function* () {
      const machines = new Map<string, MachineState>(
        Array.from({ length: 1_001 }, (_, index) => [
          `agent-${String(index).padStart(4, "0")}`,
          SMOLVM_MACHINE_STATE.STOPPED,
        ]),
      );

      const host = yield* hostWith(machines);
      yield* host.report({ answer: allWanted({ "agent-1000": SANDBOX_VM_WANTED.DELETED }) });

      expect(host.reported.map((batch) => batch.length)).toEqual([1_000, 1]);
      expect(host.changes()).toEqual([{ method: "DELETE", url: `${SMOLVM_MACHINES}/agent-1000` }]);
    }).pipe(Effect.scoped, Effect.provide(hostLayer)),
  );

  it.effect("keeps a VM named like an object's own property among the unknown", () =>
    Effect.gen(function* () {
      const machines = new Map<string, MachineState>([
        ["constructor", SMOLVM_MACHINE_STATE.STOPPED],
        ["agent-orphan", SMOLVM_MACHINE_STATE.STOPPED],
      ]);

      const host = yield* hostWith(machines);
      yield* TestClock.adjust(Duration.hours(1));
      yield* host.report({ answer: allWanted({}) });
      yield* host.report({ answer: allWanted({}) });

      expect(yield* host.unknownKept).toEqual({
        constructor: Duration.toMillis(Duration.hours(1)),
        "agent-orphan": Duration.toMillis(Duration.hours(1)),
      });
    }).pipe(Effect.scoped, Effect.provide(hostLayer)),
  );

  it.effect("prunes unreferenced older image seeds during periodic reporting", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const machinesDir = yield* temporaryDirectoryScoped();
      const now = 1_800_000_000_000;
      const oldest = now - Duration.toMillis(Duration.hours(3));
      const newer = now - Duration.toMillis(Duration.hours(2));
      yield* TestClock.setTime(now);

      const cache = path.join(machinesDir, "Library", "Caches", "smolvm");
      const oldSeed = path.join(cache, "image-seeds", "seed-old");
      const newSeed = path.join(cache, "image-seeds", "seed-new");
      yield* fileSystem.makeDirectory(oldSeed, { recursive: true });
      yield* fileSystem.makeDirectory(newSeed, { recursive: true });
      const oldDisk = path.join(oldSeed, "storage.qcow2");
      const newDisk = path.join(newSeed, "storage.qcow2");
      yield* fileSystem.writeFileString(oldDisk, "old");
      yield* fileSystem.writeFileString(newDisk, "new");
      utimesSync(oldDisk, oldest / 1000, oldest / 1000);
      utimesSync(oldSeed, oldest / 1000, oldest / 1000);
      utimesSync(newDisk, newer / 1000, newer / 1000);
      utimesSync(newSeed, newer / 1000, newer / 1000);

      const machines = new Map<string, MachineState>([
        ["agent-idle", SMOLVM_MACHINE_STATE.STOPPED],
      ]);

      const host = yield* hostWith(machines);
      yield* host.report({
        machines: machinesDir,
        answer: allWanted({ "agent-idle": SANDBOX_VM_WANTED.STOPPED }),
      });

      expect(yield* fileSystem.exists(oldSeed)).toBe(false);
      expect(yield* fileSystem.exists(newSeed)).toBe(true);
    }).pipe(Effect.scoped, Effect.provide(hostLayer)),
  );
});
