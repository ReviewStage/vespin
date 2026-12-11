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
import { Deferred, Duration, Effect, Exit, Fiber, Layer, Scope, Stream } from "effect";
import * as FileSystem from "effect/FileSystem";
import { TestClock } from "effect/testing";
import { reporterLayer } from "../effect/seams.js";
import {
  smolvmHealth,
  smolvmMachineNames,
  smolvmPause,
  smolvmStart,
} from "../node/smolvm/smolvm-client.js";
import { type ScriptedSpawner, scriptedSpawner } from "../testing/scripted-spawner.js";
import {
  isSmolvmCreate,
  SMOLVM_BOOT_REFUSED,
  SMOLVM_DELETE_ANSWER,
  SMOLVM_INTERCEPTOR,
  SMOLVM_MACHINES,
  SMOLVM_REFUSES,
  type SmolvmAsked,
  smolvmAnswering,
} from "../testing/smolvm-answering.js";
import {
  type HostVmsServe,
  HostVmsStillListed,
  HostVmsUnlisted,
  hostVms,
  hostVmsDeleted,
  hostVmsListed,
  hostVmsStopped,
  hostVmsWorking,
  SMOLVM_SERVE_STATE,
} from "./host-vms.js";
import {
  SMOLVM_SERVE_ROUTE,
  SMOLVM_SERVE_SERVICE,
  type SmolvmServeRoute,
  smolvmPlaces,
  smolvmServeUnit,
} from "./smolvm-serve.js";

const UID = 501;

const TMUTIL = "/usr/bin/tmutil";

const macSpawner = (scriptFor: Parameters<typeof scriptedSpawner>[0]) =>
  scriptedSpawner((program, args) =>
    program === TMUTIL ? { exitCode: 0 } : scriptFor(program, args),
  );

const serveSpawns = (spawner: ScriptedSpawner) =>
  spawner.spawned.filter((child) => child.program !== TMUTIL);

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

const launchdServeKept = Effect.fnUntraced(function* (stateRoot: string) {
  const fileSystem = yield* FileSystem.FileSystem;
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

  return { options, places };
});

describe("hostVms", () => {
  it.effect("stops a smolvm serve that never answers once it gives up on it", () => {
    const spawner = macSpawner(() => ({}));

    return Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const stateRoot = yield* temporaryDirectoryScoped();
      const state = path.join(stateRoot, "smolvm");
      yield* fileSystem.makeDirectory(path.join(state, "agent-rootfs"), { recursive: true });
      yield* fileSystem.writeFileString(path.join(state, "agent-rootfs.version"), SMOLVM_VERSION);

      const probe = yield* Effect.forkChild(hostVms(optionsOf(stateRoot)));

      while (serveSpawns(spawner).length === 0) yield* Effect.yieldNow;
      yield* TestClock.adjust(Duration.minutes(2));

      expect(yield* Fiber.join(probe)).toMatchObject({
        unavailable: DEVICE_VMS_UNAVAILABLE.SMOLVM_FAILED,
      });
      expect(serveSpawns(spawner).map((child) => child.ended === "running")).toEqual([false]);
      expect(serveSpawns(spawner)[0]?.env).toMatchObject({ SMOLVM_ALLOW_HOST_LOOPBACK: "0" });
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

      const vms = yield* hostVms(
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

      expect(vms).toMatchObject({ unavailable: DEVICE_VMS_UNAVAILABLE.KVM_NOT_OPENABLE });
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );

  it.effect.each([
    {
      machine: "a Linux host running as root",
      uid: 0,
      procVersion: "Linux version 6.8.0-49-generic (buildd@lcy02-amd64-103)",
      unavailable: DEVICE_VMS_UNAVAILABLE.ROOT_LINUX,
    },
    {
      machine: "a host under WSL2",
      uid: UID,
      procVersion: "Linux version 5.15.167.4-microsoft-standard-WSL2 (root@f9c826d3017f)",
      unavailable: DEVICE_VMS_UNAVAILABLE.UNSUPPORTED_PLATFORM,
    },
  ])("reports $machine as a machine smolvm runs no VMs on", ({ uid, procVersion, unavailable }) =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped();

      const vms = yield* hostVms({
        ...optionsOf(stateRoot, SMOLVM_SERVE_ROUTE.CHILD, DEVICE_PLATFORM.LINUX),
        uid,
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            FileSystem.layerNoop({
              exists: () => Effect.succeed(true),
              readFileString: () => Effect.succeed(procVersion),
            }),
            scriptedSpawner(() => ({})).layer,
            reporterLayer(() => undefined),
          ),
        ),
      );

      expect(vms).toMatchObject({ unavailable });
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );

  it.effect("reports why the agent rootfs did not unpack", () => {
    const reasons: string[] = [];

    const spawner = macSpawner((program) =>
      program === "tar" ? { exitCode: 2, stderr: "tar: agent-rootfs.tar: Cannot open\n" } : {},
    );

    return Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped();

      const vms = yield* hostVms(optionsOf(stateRoot));

      expect(vms).toMatchObject({ unavailable: DEVICE_VMS_UNAVAILABLE.SMOLVM_FAILED });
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

  it.effect(
    "runs no VMs on a host whose serve answers but whose test VM does not boot, leaving no test VM",
    () => {
      const reasons: string[] = [];
      const spawner = macSpawner(() => ({}));

      return Effect.gen(function* () {
        const stateRoot = yield* temporaryDirectoryScoped();
        yield* readyState(stateRoot);
        const socket = path.join(stateRoot, "smolvm", "run", "serve.sock");
        const asked: SmolvmAsked[] = [];

        const probe = yield* Effect.forkChild(hostVms(optionsOf(stateRoot)));

        while (serveSpawns(spawner).length === 0) yield* Effect.yieldNow;
        yield* smolvmAnswering(socket, asked, "boot-1", SMOLVM_REFUSES.START);

        while (probe.pollUnsafe() === undefined) {
          yield* TestClock.adjust(Duration.millis(250));
          yield* Effect.ignore(smolvmHealth(socket));
        }

        expect(yield* Fiber.join(probe)).toMatchObject({
          unavailable: DEVICE_VMS_UNAVAILABLE.BOOT_FAILED,
        });
        expect(asked.some(isSmolvmCreate)).toBe(true);
        const last = asked.filter((ask) => ask.url.startsWith(`${SMOLVM_MACHINES}/`)).at(-1);
        expect(last?.method).toBe("DELETE");
        expect(reasons.join("\n")).toContain(SMOLVM_BOOT_REFUSED);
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
    },
  );

  it.effect(
    "runs no VMs on a host whose smolvm does not keep the test VM's egress rules, even with a boot proven before the rules were checked",
    () => {
      const reasons: string[] = [];
      const spawner = macSpawner(() => ({}));

      return Effect.gen(function* () {
        const stateRoot = yield* temporaryDirectoryScoped();
        yield* readyState(stateRoot);
        const socket = path.join(stateRoot, "smolvm", "run", "serve.sock");
        const asked: SmolvmAsked[] = [];

        yield* (yield* FileSystem.FileSystem).writeFileString(
          path.join(stateRoot, "smolvm", "boot-proven.json"),
          JSON.stringify({ smolvm: SMOLVM_VERSION, rootfs: SMOLVM_VERSION }),
        );

        const probe = yield* Effect.forkChild(hostVms(optionsOf(stateRoot)));

        while (serveSpawns(spawner).length === 0) yield* Effect.yieldNow;
        yield* smolvmAnswering(socket, asked, "boot-1", SMOLVM_REFUSES.EGRESS_RULES);

        while (probe.pollUnsafe() === undefined) {
          yield* TestClock.adjust(Duration.millis(250));
          yield* Effect.ignore(smolvmHealth(socket));
        }

        expect(yield* Fiber.join(probe)).toMatchObject({
          unavailable: DEVICE_VMS_UNAVAILABLE.BOOT_FAILED,
        });
        expect(asked.some((ask) => ask.url.endsWith("/start"))).toBe(false);
        const last = asked.filter((ask) => ask.url.startsWith(`${SMOLVM_MACHINES}/`)).at(-1);
        expect(last?.method).toBe("DELETE");
        expect(reasons.join("\n")).toContain("egress rules");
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
    },
  );

  it.effect(
    "reports smolvm failing, not the boot, when it refuses to delete a leftover test VM",
    () => {
      const spawner = macSpawner(() => ({}));

      return Effect.gen(function* () {
        const stateRoot = yield* temporaryDirectoryScoped();
        yield* readyState(stateRoot);
        const socket = path.join(stateRoot, "smolvm", "run", "serve.sock");
        const asked: SmolvmAsked[] = [];

        const probe = yield* Effect.forkChild(hostVms(optionsOf(stateRoot)));

        while (serveSpawns(spawner).length === 0) yield* Effect.yieldNow;
        yield* smolvmAnswering(socket, asked, "boot-1", SMOLVM_REFUSES.LEFTOVER_DELETE);

        while (probe.pollUnsafe() === undefined) {
          yield* TestClock.adjust(Duration.millis(250));
          yield* Effect.ignore(smolvmHealth(socket));
        }

        expect(yield* Fiber.join(probe)).toMatchObject({
          unavailable: DEVICE_VMS_UNAVAILABLE.SMOLVM_FAILED,
        });
        expect(asked.some(isSmolvmCreate)).toBe(false);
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
    },
  );

  it.effect("proves the boot again on the next start when its test VM was not deleted", () => {
    const spawner = macSpawner(() => ({}));

    return Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped();
      yield* readyState(stateRoot);
      const socket = path.join(stateRoot, "smolvm", "run", "serve.sock");
      const asked: SmolvmAsked[] = [];

      const started = Effect.fnUntraced(function* () {
        const probe = yield* Effect.forkChild(hostVms(optionsOf(stateRoot)));

        while (probe.pollUnsafe() === undefined) {
          yield* TestClock.adjust(Duration.millis(250));
          yield* Effect.ignore(smolvmHealth(socket));
        }

        return yield* Fiber.join(probe);
      });

      const first = yield* Effect.forkChild(started());

      while (serveSpawns(spawner).length === 0) yield* Effect.yieldNow;
      yield* smolvmAnswering(socket, asked, "boot-1", SMOLVM_REFUSES.FIRST_CLEANUP_DELETE);

      expect(yield* Fiber.join(first)).toMatchObject({ socket });
      expect(yield* started()).toMatchObject({ socket });
      expect(asked.filter(isSmolvmCreate)).toHaveLength(2);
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

  it.effect("starts its own serve again once it exits, keeping the host up", () => {
    const reasons: string[] = [];
    const dies = Deferred.makeUnsafe<void>();
    let started = 0;

    const spawner = macSpawner(() => {
      started += 1;

      return started === 1 ? { exitCode: 1, until: Deferred.await(dies) } : {};
    });

    return Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped();
      yield* readyState(stateRoot);
      const socket = path.join(stateRoot, "smolvm", "run", "serve.sock");

      const probe = yield* Effect.forkChild(hostVms(optionsOf(stateRoot)));

      while (serveSpawns(spawner).length === 0) yield* Effect.yieldNow;
      yield* healthAnswered(socket);

      while (probe.pollUnsafe() === undefined) {
        yield* TestClock.adjust(Duration.millis(250));
        yield* Effect.ignore(smolvmHealth(socket));
      }

      const vms = yield* Fiber.join(probe);
      expect(vms).toMatchObject({ socket });
      const seen: HostVmsServe[] = [];

      yield* Effect.forkChild(
        Stream.runForEach(vms.serve, (state) => Effect.sync(() => seen.push(state))),
      );

      yield* Effect.yieldNow;
      yield* Deferred.succeed(dies, undefined);

      while (seen.length < 3) {
        yield* TestClock.adjust(Duration.millis(250));
        yield* Effect.ignore(smolvmHealth(socket));
      }

      expect(seen.map((state) => state.state)).toEqual([
        SMOLVM_SERVE_STATE.ANSWERING,
        SMOLVM_SERVE_STATE.UNANSWERED,
        SMOLVM_SERVE_STATE.ANSWERING,
      ]);
      expect(serveSpawns(spawner).map((child) => child.ended === "running")).toEqual([false, true]);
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
    const spawner = macSpawner((program) => (program === "launchctl" ? { exitCode: 0 } : {}));

    return Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped();
      const { options, places } = yield* launchdServeKept(stateRoot);
      const probe = yield* Effect.forkChild(hostVms(options));

      while (serveSpawns(spawner).length === 0) yield* Effect.yieldNow;
      yield* TestClock.adjust(Duration.seconds(5));
      yield* healthAnswered(places.socket);

      while (probe.pollUnsafe() === undefined) {
        yield* TestClock.adjust(Duration.millis(250));
        yield* Effect.ignore(smolvmHealth(places.socket));
      }

      expect(yield* Fiber.join(probe)).toMatchObject({ socket: places.socket });
      expect(spawner.spawned.map((child) => [child.program, ...child.args])).toEqual([
        [TMUTIL, "addexclusion", places.state],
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

  it.effect.each([
    {
      case: "fails",
      tmutil: { exitCode: 1, stderr: "tmutil: denied\n" },
      reason: "tmutil exited 1",
      waited: Duration.zero,
    },
    {
      case: "never finishes",
      tmutil: {},
      reason: "tmutil did not finish in time",
      waited: Duration.seconds(11),
    },
  ])(
    "keeps its VMs when Time Machine's exclusion $case, reporting it in its own words",
    ({ tmutil, reason, waited }) => {
      const reasons: string[] = [];

      const spawner = scriptedSpawner((program) =>
        program === TMUTIL ? tmutil : program === "launchctl" ? { exitCode: 0 } : {},
      );

      return Effect.gen(function* () {
        const stateRoot = yield* temporaryDirectoryScoped();
        const { options, places } = yield* launchdServeKept(stateRoot);
        const probe = yield* Effect.forkChild(hostVms(options));

        while (spawner.spawned.length === 0) yield* Effect.yieldNow;
        yield* TestClock.adjust(waited);

        while (serveSpawns(spawner).length === 0) yield* Effect.yieldNow;
        yield* healthAnswered(places.socket);

        while (probe.pollUnsafe() === undefined) {
          yield* TestClock.adjust(Duration.millis(250));
          yield* Effect.ignore(smolvmHealth(places.socket));
        }

        expect(yield* Fiber.join(probe)).toMatchObject({ socket: places.socket });
        expect(reasons).toEqual([reason]);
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
    },
  );

  it.effect(
    "keeps its VMs unanswered while the serve launchd runs stops answering, then counts it restarted once it answers again",
    () => {
      const reasons: string[] = [];

      const spawner = macSpawner((program) => (program === "launchctl" ? { exitCode: 0 } : {}));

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
        yield* fileSystem.writeFileString(places.serveSeen, "boot-1");
        const first = yield* Scope.make();
        const probe = yield* Effect.forkChild(hostVms(options));

        while (serveSpawns(spawner).length === 0) yield* Effect.yieldNow;

        yield* smolvmAnswering(places.socket, [], "boot-1").pipe(Scope.provide(first));

        while (probe.pollUnsafe() === undefined) {
          yield* TestClock.adjust(Duration.millis(250));
          yield* Effect.ignore(smolvmHealth(places.socket));
        }

        const vms = yield* Fiber.join(probe);
        const seen: HostVmsServe[] = [];

        yield* Effect.forkChild(
          Stream.runForEach(vms.serve, (state) => Effect.sync(() => seen.push(state))),
        );

        yield* Effect.yieldNow;
        yield* Scope.close(first, Exit.void);

        while (!seen.some((state) => state.state === SMOLVM_SERVE_STATE.UNANSWERED)) {
          yield* TestClock.adjust(Duration.seconds(1));
          yield* Effect.ignore(smolvmHealth(places.socket));
        }

        yield* smolvmAnswering(places.socket, [], "boot-2");

        while (seen.length < 3) {
          yield* TestClock.adjust(Duration.millis(250));
          yield* Effect.ignore(smolvmHealth(places.socket));
        }

        expect(vms.restarted).toBe(false);
        expect(seen).toEqual([
          { state: SMOLVM_SERVE_STATE.ANSWERING, restarted: false },
          { state: SMOLVM_SERVE_STATE.UNANSWERED },
          { state: SMOLVM_SERVE_STATE.ANSWERING, restarted: true },
        ]);
        expect(reasons).toHaveLength(1);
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
    },
  );

  it.effect("holds serve as the same one across a sleep its uptime does not count", () => {
    const spawner = macSpawner((program) => (program === "launchctl" ? { exitCode: 0 } : {}));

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
      const asked: SmolvmAsked[] = [];
      const probe = yield* Effect.forkChild(hostVms(options));

      while (serveSpawns(spawner).length === 0) yield* Effect.yieldNow;
      yield* smolvmAnswering(places.socket, asked, "boot-1");

      while (probe.pollUnsafe() === undefined) {
        yield* TestClock.adjust(Duration.millis(250));
        yield* Effect.ignore(smolvmMachineNames(places.socket));
      }

      const vms = yield* Fiber.join(probe);
      const seen: HostVmsServe[] = [];

      yield* Effect.forkChild(
        Stream.runForEach(vms.serve, (state) => Effect.sync(() => seen.push(state))),
      );

      yield* Effect.yieldNow;
      const slept = asked.length;
      const healthAsked = () => asked.slice(slept).filter((ask) => ask.url === "/health").length;

      while (healthAsked() < 3) {
        yield* TestClock.adjust(Duration.seconds(1));
        yield* Effect.ignore(smolvmMachineNames(places.socket));
      }

      expect(seen).toEqual([{ state: SMOLVM_SERVE_STATE.ANSWERING, restarted: true }]);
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
        const asked: SmolvmAsked[] = [];
        yield* smolvmAnswering(places.socket, asked);

        yield* hostVmsStopped(stateRoot);

        expect(asked).toEqual([{ method: "POST", url: "/drain" }]);
        expect(yield* fileSystem.exists(places.serveSeen)).toBe(false);
      }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );

  it.effect(
    "drains, then deletes each VM plainly, forcing only one that answers 409, when the host is uninstalled",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const stateRoot = yield* temporaryDirectoryScoped();
        const places = smolvmPlaces(stateRoot);
        yield* fileSystem.makeDirectory(places.socketFolder, { recursive: true });
        const asked: SmolvmAsked[] = [];

        yield* smolvmAnswering(
          places.socket,
          asked,
          "boot-1",
          undefined,
          undefined,
          new Map([
            ["agent-a", SMOLVM_DELETE_ANSWER.DELETED],
            ["agent-b", SMOLVM_DELETE_ANSWER.CONFLICT_UNFORCED],
          ]),
        );

        yield* hostVmsDeleted(stateRoot);

        expect(asked).toEqual([
          { method: "POST", url: "/drain" },
          { method: "GET", url: SMOLVM_MACHINES },
          { method: "DELETE", url: `${SMOLVM_MACHINES}/agent-a` },
          { method: "DELETE", url: `${SMOLVM_MACHINES}/agent-b` },
          { method: "DELETE", url: `${SMOLVM_MACHINES}/agent-b?force=true` },
          { method: "GET", url: SMOLVM_MACHINES },
        ]);
      }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );

  it.effect("refuses to call its VMs gone while smolVM keeps their state but does not serve", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const stateRoot = yield* temporaryDirectoryScoped();
      const places = smolvmPlaces(stateRoot);
      yield* fileSystem.makeDirectory(path.join(places.machines, "agent-a"), {
        recursive: true,
      });

      const unlisted = Exit.fail(new HostVmsUnlisted({ machines: places.machines }));

      expect(yield* Effect.exit(hostVmsListed(stateRoot))).toEqual(unlisted);
      expect(yield* Effect.exit(hostVmsDeleted(stateRoot))).toEqual(unlisted);
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );

  it.effect("fails naming each VM smolVM still lists after the deletes", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const stateRoot = yield* temporaryDirectoryScoped();
      const places = smolvmPlaces(stateRoot);
      yield* fileSystem.makeDirectory(places.socketFolder, { recursive: true });

      yield* smolvmAnswering(
        places.socket,
        [],
        "boot-1",
        undefined,
        undefined,
        new Map([
          ["agent-a", SMOLVM_DELETE_ANSWER.DELETED],
          ["agent-b", SMOLVM_DELETE_ANSWER.ALWAYS_CONFLICT],
        ]),
      );

      const exit = yield* Effect.exit(hostVmsDeleted(stateRoot));

      expect(exit).toEqual(Exit.fail(new HostVmsStillListed({ names: ["agent-b"] })));
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );

  it.effect("asks every VM to go though the first one's delete fails, then fails", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const stateRoot = yield* temporaryDirectoryScoped();
      const places = smolvmPlaces(stateRoot);
      yield* fileSystem.makeDirectory(places.socketFolder, { recursive: true });
      const asked: SmolvmAsked[] = [];

      yield* smolvmAnswering(places.socket, asked, undefined, undefined, ({ method, url }) =>
        method === "DELETE" && url === `${SMOLVM_MACHINES}/agent-a` ? 500 : 200,
      );

      const deleted = yield* Effect.exit(hostVmsDeleted(stateRoot));

      expect(Exit.isFailure(deleted)).toBe(true);
      expect(asked.filter((each) => each.method === "DELETE")).toEqual([
        { method: "DELETE", url: `${SMOLVM_MACHINES}/agent-a` },
        { method: "DELETE", url: `${SMOLVM_MACHINES}/agent-b` },
      ]);
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );

  it.effect("reads its VMs as working while one runs, and idle once none does", () =>
    Effect.gen(function* () {
      const socket = path.join(yield* temporaryDirectoryScoped(), "s.sock");
      const asked: SmolvmAsked[] = [];

      yield* smolvmAnswering(socket, asked);
      yield* smolvmStart(socket, "agent-b", SMOLVM_INTERCEPTOR);

      const read = yield* Effect.forkChild(
        hostVmsWorking(socket).pipe(Stream.take(3), Stream.runCollect),
      );

      yield* Effect.promise(() => new Promise<void>((resolve) => setImmediate(resolve))).pipe(
        Effect.repeat({ until: () => asked.some((ask) => ask.url === SMOLVM_MACHINES) }),
      );

      yield* smolvmPause(socket, "agent-b");

      const seen = yield* Effect.raceFirst(
        Fiber.join(read),
        Effect.forever(
          TestClock.adjust(Duration.seconds(5)).pipe(
            Effect.andThen(
              Effect.promise(() => new Promise<void>((resolve) => setImmediate(resolve))),
            ),
          ),
        ),
      );

      expect(seen).toEqual([false, true, false]);
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );
});
