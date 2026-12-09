import { createServer } from "node:http";
import path from "node:path";
import { NodeFileSystem } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { SMOLVM_VERSION } from "@repo/agent-runner/pins";
import { DEVICE_PLATFORM, DEVICE_VMS_UNAVAILABLE } from "@repo/features/device-agent-wire";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { Deferred, Duration, Effect, Fiber, Layer } from "effect";
import * as FileSystem from "effect/FileSystem";
import { TestClock } from "effect/testing";
import { reporterLayer } from "../effect/seams.js";
import { smolvmHealth } from "../node/smolvm-client.js";
import { scriptedSpawner } from "../testing/scripted-spawner.js";
import { hostVms } from "./host-vms.js";

const healthAnswered = (socket: string) =>
  Effect.acquireRelease(
    Effect.callback<ReturnType<typeof createServer>>((resume) => {
      const server = createServer((_request, response) => {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ status: "ok", version: SMOLVM_VERSION }));
      });

      server.listen(socket, () => resume(Effect.succeed(server)));
    }),
    (server) =>
      Effect.callback<void>((resume) => {
        server.close(() => resume(Effect.void));
      }),
  );

const readyState = Effect.fnUntraced(function* (stateRoot: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const state = path.join(stateRoot, "smolvm");
  yield* fileSystem.makeDirectory(path.join(state, "agent-rootfs"), { recursive: true });
  yield* fileSystem.writeFileString(path.join(state, "agent-rootfs.version"), SMOLVM_VERSION);
});

describe("hostVms", () => {
  it.effect("stops a smolvm serve that never answers once it gives up on it", () => {
    const spawner = scriptedSpawner(() => ({}));

    return Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const stateRoot = yield* temporaryDirectoryScoped();
      const state = path.join(stateRoot, "smolvm");
      yield* fileSystem.makeDirectory(path.join(state, "agent-rootfs"), { recursive: true });
      yield* fileSystem.writeFileString(path.join(state, "agent-rootfs.version"), SMOLVM_VERSION);

      const probe = yield* Effect.forkChild(
        hostVms({
          platform: DEVICE_PLATFORM.DARWIN,
          smolvm: path.join(stateRoot, "install"),
          stateRoot,
        }),
      );

      while (spawner.spawned.length === 0) yield* Effect.yieldNow;
      yield* TestClock.adjust(Duration.minutes(2));

      expect((yield* Fiber.join(probe)).unavailable).toBe(DEVICE_VMS_UNAVAILABLE.SMOLVM_FAILED);
      expect(spawner.spawned.map((child) => child.ended === "running")).toEqual([false]);
    }).pipe(
      Effect.scoped,
      Effect.provide(
        Layer.mergeAll(
          NodeFileSystem.layer,
          spawner.layer,
          reporterLayer(() => undefined),
        ),
      ),
    );
  });

  it.effect("reports a /dev/kvm that is there but refuses to open as not openable", () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped();

      const { unavailable } = yield* hostVms({
        platform: DEVICE_PLATFORM.LINUX,
        smolvm: path.join(stateRoot, "install"),
        stateRoot,
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            FileSystem.layerNoop({ exists: () => Effect.succeed(true), access: () => Effect.void }),
            scriptedSpawner(() => ({})).layer,
            reporterLayer(() => undefined),
          ),
        ),
      );

      expect(unavailable).toBe(DEVICE_VMS_UNAVAILABLE.KVM_NOT_OPENABLE);
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );

  it.effect("reports why the agent rootfs did not unpack", () => {
    const reasons: string[] = [];

    const spawner = scriptedSpawner((program) =>
      program === "tar" ? { exitCode: 2, stderr: "tar: agent-rootfs.tar: Cannot open\n" } : {},
    );

    return Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped();

      const { unavailable } = yield* hostVms({
        platform: DEVICE_PLATFORM.DARWIN,
        smolvm: path.join(stateRoot, "install"),
        stateRoot,
      });

      expect(unavailable).toBe(DEVICE_VMS_UNAVAILABLE.SMOLVM_FAILED);
      expect(reasons.join("\n")).toContain("tar: agent-rootfs.tar: Cannot open");
    }).pipe(
      Effect.scoped,
      Effect.provide(
        Layer.mergeAll(
          NodeFileSystem.layer,
          spawner.layer,
          reporterLayer((_line, detail) => reasons.push(String(detail?.reason))),
        ),
      ),
    );
  });

  it.effect("reports smolvm lost when its serve exits after answering", () => {
    const reasons: string[] = [];
    const dies = Deferred.makeUnsafe<void>();
    const spawner = scriptedSpawner(() => ({ exitCode: 1, until: Deferred.await(dies) }));

    return Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped();
      yield* readyState(stateRoot);
      const socket = path.join(stateRoot, "smolvm", "run", "serve.sock");

      const probe = yield* Effect.forkChild(
        hostVms({
          platform: DEVICE_PLATFORM.DARWIN,
          smolvm: path.join(stateRoot, "install"),
          stateRoot,
        }),
      );

      while (spawner.spawned.length === 0) yield* Effect.yieldNow;
      yield* healthAnswered(socket);

      while (probe.pollUnsafe() === undefined) {
        yield* TestClock.adjust(Duration.millis(250));
        yield* Effect.ignore(smolvmHealth(socket));
      }

      const vms = yield* Fiber.join(probe);
      expect(vms.unavailable).toBeUndefined();
      yield* Deferred.succeed(dies, undefined);
      yield* vms.lost;

      expect(reasons).toEqual(["smolvm serve exited 1"]);
    }).pipe(
      Effect.scoped,
      Effect.provide(
        Layer.mergeAll(
          NodeFileSystem.layer,
          spawner.layer,
          reporterLayer((_line, detail) => reasons.push(String(detail?.reason))),
        ),
      ),
    );
  });
});
