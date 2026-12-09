import path from "node:path";
import { NodeFileSystem } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { SMOLVM_VERSION } from "@repo/agent-runner/pins";
import {
  DEVICE_ARCH,
  DEVICE_PLATFORM,
  DEVICE_VMS_UNAVAILABLE,
} from "@repo/features/device-agent-wire";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { Duration, Effect, Fiber, Layer } from "effect";
import * as FileSystem from "effect/FileSystem";
import { TestClock } from "effect/testing";
import { reporterLayer } from "../effect/seams.js";
import { scriptedSpawner } from "../testing/scripted-spawner.js";
import { hostVms } from "./host-vms.js";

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
          arch: DEVICE_ARCH.ARM64,
          smolvm: path.join(stateRoot, "install"),
          stateRoot,
        }),
      );

      while (spawner.spawned.length === 0) yield* Effect.yieldNow;
      yield* TestClock.adjust(Duration.minutes(2));

      expect(yield* Fiber.join(probe)).toBe(DEVICE_VMS_UNAVAILABLE.SMOLVM_FAILED);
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

      const unavailable = yield* hostVms({
        platform: DEVICE_PLATFORM.LINUX,
        arch: DEVICE_ARCH.X64,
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

      const unavailable = yield* hostVms({
        platform: DEVICE_PLATFORM.DARWIN,
        arch: DEVICE_ARCH.ARM64,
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
});
