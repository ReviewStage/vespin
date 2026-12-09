import { createServer } from "node:http";
import path from "node:path";
import { NodeFileSystem } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { SMOLVM_VERSION } from "@repo/agent-runner/pins";
import {
  DEVICE_PLATFORM,
  DEVICE_VMS_UNAVAILABLE,
  type DevicePlatform,
} from "@repo/features/device-agent-wire";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { Deferred, Duration, Effect, Fiber, Layer } from "effect";
import * as FileSystem from "effect/FileSystem";
import { TestClock } from "effect/testing";
import { reporterLayer } from "../effect/seams.js";
import { smolvmHealth } from "../node/smolvm-client.js";
import { scriptedSpawner } from "../testing/scripted-spawner.js";
import { hostVms, hostVmsDeleted, hostVmsStopped } from "./host-vms.js";
import {
  SMOLVM_SERVE_ROUTE,
  SMOLVM_SERVE_SERVICE,
  type SmolvmServeRoute,
  smolvmPlaces,
  smolvmServeUnit,
} from "./smolvm-serve.js";

const UID = 501;

const SMOLVM_API = "/api";

const MACHINES = `${SMOLVM_API}/v1/machines`;

interface Asked {
  readonly method: string;
  readonly url: string;
}

const smolvmAnswering = (socket: string, asked: Asked[] = []) =>
  Effect.acquireRelease(
    Effect.callback<ReturnType<typeof createServer>>((resume) => {
      const server = createServer((request, response) => {
        asked.push({ method: request.method ?? "", url: request.url ?? "" });
        response.writeHead(200, { "content-type": "application/json" });
        response.end(
          JSON.stringify(
            request.url === MACHINES && request.method === "GET"
              ? { machines: [{ name: "agent-a" }, { name: "agent-b" }] }
              : { status: "ok", version: SMOLVM_VERSION },
          ),
        );
      });

      server.listen(socket, () => resume(Effect.succeed(server)));
    }),
    (server) =>
      Effect.callback<void>((resume) => {
        server.close(() => resume(Effect.void));
      }),
  );

const healthAnswered = (socket: string) => smolvmAnswering(socket);

const optionsOf = (
  stateRoot: string,
  route: SmolvmServeRoute = SMOLVM_SERVE_ROUTE.CHILD,
  platform: DevicePlatform = DEVICE_PLATFORM.DARWIN,
) => ({
  platform,
  route,
  smolvm: path.join(stateRoot, "install"),
  stateRoot,
  home: path.join(stateRoot, "home"),
  uid: UID,
  log: path.join(stateRoot, "home", "smolvm-serve.log"),
});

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

      const probe = yield* Effect.forkChild(hostVms(optionsOf(stateRoot)));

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

      const { unavailable } = yield* hostVms(
        optionsOf(stateRoot, SMOLVM_SERVE_ROUTE.CHILD, DEVICE_PLATFORM.LINUX),
      ).pipe(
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

      const { unavailable } = yield* hostVms(optionsOf(stateRoot));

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

      const probe = yield* Effect.forkChild(hostVms(optionsOf(stateRoot)));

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

  it.effect("connects to the serve launchd brings back, starting none of its own", () => {
    const spawner = scriptedSpawner((program) => (program === "launchctl" ? { exitCode: 0 } : {}));

    return Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const stateRoot = yield* temporaryDirectoryScoped();
      yield* readyState(stateRoot);
      const options = optionsOf(stateRoot, SMOLVM_SERVE_ROUTE.LAUNCHD);
      const places = smolvmPlaces(stateRoot);
      const engine = path.join(places.engines, SMOLVM_VERSION);
      yield* fileSystem.makeDirectory(engine, { recursive: true });

      const unit = smolvmServeUnit({
        route: SMOLVM_SERVE_ROUTE.LAUNCHD,
        home: options.home,
        engine,
        places,
        log: options.log,
      });

      yield* fileSystem.makeDirectory(path.dirname(unit.path), { recursive: true });
      yield* fileSystem.writeFileString(unit.path, unit.contents);
      const probe = yield* Effect.forkChild(hostVms(options));

      while (spawner.spawned.length === 0) yield* Effect.yieldNow;
      yield* TestClock.adjust(Duration.seconds(5));
      yield* healthAnswered(places.socket);

      while (probe.pollUnsafe() === undefined) {
        yield* TestClock.adjust(Duration.millis(250));
        yield* Effect.ignore(smolvmHealth(places.socket));
      }

      expect((yield* Fiber.join(probe)).unavailable).toBeUndefined();
      expect(spawner.spawned.map((child) => [child.program, ...child.args])).toEqual([
        ["launchctl", "print", `gui/${UID}/${SMOLVM_SERVE_SERVICE.LAUNCH_AGENT}`],
      ]);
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

  it.effect(
    "stops every VM through smolvm's drain, deleting none, when the host is turned off",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const stateRoot = yield* temporaryDirectoryScoped();
        const places = smolvmPlaces(stateRoot);
        yield* fileSystem.makeDirectory(places.socketFolder, { recursive: true });
        yield* fileSystem.writeFileString(places.serveSeen, "1000");
        const asked: Asked[] = [];
        yield* smolvmAnswering(places.socket, asked);

        yield* hostVmsStopped(stateRoot);

        expect(asked).toEqual([{ method: "POST", url: "/drain" }]);
        expect(yield* fileSystem.exists(places.serveSeen)).toBe(false);
      }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );

  it.effect("deletes each of its VMs with a plain delete when the host is uninstalled", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const stateRoot = yield* temporaryDirectoryScoped();
      const places = smolvmPlaces(stateRoot);
      yield* fileSystem.makeDirectory(places.socketFolder, { recursive: true });
      const asked: Asked[] = [];
      yield* smolvmAnswering(places.socket, asked);

      yield* hostVmsDeleted(stateRoot);

      expect(asked).toEqual([
        { method: "GET", url: MACHINES },
        { method: "DELETE", url: `${MACHINES}/agent-a` },
        { method: "DELETE", url: `${MACHINES}/agent-b` },
      ]);
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );
});
