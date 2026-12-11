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
import { Deferred, Duration, Effect, Exit, Fiber, Layer, Scope, Stream } from "effect";
import * as FileSystem from "effect/FileSystem";
import { TestClock } from "effect/testing";
import { reporterLayer } from "../effect/seams.js";
import { smolvmHealth, smolvmMachineNames } from "../node/smolvm-client.js";
import { scriptedSpawner } from "../testing/scripted-spawner.js";
import {
  HOST_VM_EGRESS_RULES,
  type HostVmsServe,
  hostVms,
  hostVmsDeleted,
  hostVmsStopped,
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

const SMOLVM_API = "/api";

const MACHINES = `${SMOLVM_API}/v1/machines`;

interface Asked {
  readonly method: string;
  readonly url: string;
}

const BOOT_REFUSED = "agent did not become ready within 30 seconds";

const DELETE_REFUSED = "machine is busy";

const SMOLVM_REFUSES = {
  START: "start",
  LEFTOVER_DELETE: "leftover-delete",
  FIRST_CLEANUP_DELETE: "first-cleanup-delete",
  EGRESS_RULES: "egress-rules",
} as const;

type SmolvmRefuses = (typeof SMOLVM_REFUSES)[keyof typeof SMOLVM_REFUSES];

const isCreate = (ask: Asked) => ask.method === "POST" && ask.url === MACHINES;

const deleteRefused = (asked: readonly Asked[], refuses: SmolvmRefuses | undefined) => {
  const firstCreate = asked.findIndex(isCreate);

  if (refuses === SMOLVM_REFUSES.LEFTOVER_DELETE) return firstCreate === -1;

  if (refuses !== SMOLVM_REFUSES.FIRST_CLEANUP_DELETE || firstCreate === -1) return false;

  return asked.slice(firstCreate).filter((ask) => ask.method === "DELETE").length === 1;
};

const answerTo = (
  method: string,
  url: string,
  bootId: string,
  refuses: SmolvmRefuses | undefined,
  asked: readonly Asked[],
) => {
  if (url === MACHINES && method === "GET") {
    return { status: 200, body: { machines: [{ name: "agent-a" }, { name: "agent-b" }] } };
  }

  if (url === MACHINES && method === "POST") return { status: 200, body: {} };

  if (method === "DELETE") {
    return deleteRefused(asked, refuses)
      ? { status: 500, body: { error: DELETE_REFUSED } }
      : { status: 200, body: {} };
  }

  if (url.startsWith(`${MACHINES}/`) && method === "GET") {
    const egressRules = refuses === SMOLVM_REFUSES.EGRESS_RULES ? [] : HOST_VM_EGRESS_RULES;

    return { status: 200, body: { name: url.split("/").at(-1), state: "created", egressRules } };
  }

  if (url.endsWith("/start")) {
    return refuses === SMOLVM_REFUSES.START
      ? { status: 500, body: { error: BOOT_REFUSED } }
      : { status: 200, body: { name: url.split("/").at(-2), state: "running" } };
  }

  if (url.endsWith("/exec")) return { status: 200, body: { exitCode: 0, stdout: "", stderr: "" } };

  if (url === "/capacity") return { status: 200, body: { boot_id: bootId } };

  return { status: 200, body: { status: "ok", version: SMOLVM_VERSION, uptime_seconds: 60 } };
};

const smolvmAnswering = (
  socket: string,
  asked: Asked[] = [],
  bootId = "boot-1",
  refuses?: SmolvmRefuses,
) =>
  Effect.acquireRelease(
    Effect.callback<ReturnType<typeof createServer>>((resume) => {
      const server = createServer((request, response) => {
        const method = request.method ?? "";
        const url = request.url ?? "";
        asked.push({ method, url });
        const answer = answerTo(method, url, bootId, refuses, asked);
        response.writeHead(answer.status, { "content-type": "application/json" });

        response.end(JSON.stringify(answer.body));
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

      expect(yield* Fiber.join(probe)).toMatchObject({
        unavailable: DEVICE_VMS_UNAVAILABLE.SMOLVM_FAILED,
      });
      expect(spawner.spawned.map((child) => child.ended === "running")).toEqual([false]);
      expect(spawner.spawned[0]?.env).toMatchObject({ SMOLVM_ALLOW_HOST_LOOPBACK: "0" });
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

  it.effect("reports why the agent rootfs did not unpack", () => {
    const reasons: string[] = [];

    const spawner = scriptedSpawner((program) =>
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
      const spawner = scriptedSpawner(() => ({}));

      return Effect.gen(function* () {
        const stateRoot = yield* temporaryDirectoryScoped();
        yield* readyState(stateRoot);
        const socket = path.join(stateRoot, "smolvm", "run", "serve.sock");
        const asked: Asked[] = [];

        const probe = yield* Effect.forkChild(hostVms(optionsOf(stateRoot)));

        while (spawner.spawned.length === 0) yield* Effect.yieldNow;
        yield* smolvmAnswering(socket, asked, "boot-1", SMOLVM_REFUSES.START);

        while (probe.pollUnsafe() === undefined) {
          yield* TestClock.adjust(Duration.millis(250));
          yield* Effect.ignore(smolvmHealth(socket));
        }

        expect(yield* Fiber.join(probe)).toMatchObject({
          unavailable: DEVICE_VMS_UNAVAILABLE.BOOT_FAILED,
        });
        expect(asked.some(isCreate)).toBe(true);
        const last = asked.filter((ask) => ask.url.startsWith(`${MACHINES}/`)).at(-1);
        expect(last?.method).toBe("DELETE");
        expect(reasons.join("\n")).toContain(BOOT_REFUSED);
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
      const spawner = scriptedSpawner(() => ({}));

      return Effect.gen(function* () {
        const stateRoot = yield* temporaryDirectoryScoped();
        yield* readyState(stateRoot);
        const socket = path.join(stateRoot, "smolvm", "run", "serve.sock");
        const asked: Asked[] = [];

        yield* (yield* FileSystem.FileSystem).writeFileString(
          path.join(stateRoot, "smolvm", "boot-proven.json"),
          JSON.stringify({ smolvm: SMOLVM_VERSION, rootfs: SMOLVM_VERSION }),
        );

        const probe = yield* Effect.forkChild(hostVms(optionsOf(stateRoot)));

        while (spawner.spawned.length === 0) yield* Effect.yieldNow;
        yield* smolvmAnswering(socket, asked, "boot-1", SMOLVM_REFUSES.EGRESS_RULES);

        while (probe.pollUnsafe() === undefined) {
          yield* TestClock.adjust(Duration.millis(250));
          yield* Effect.ignore(smolvmHealth(socket));
        }

        expect(yield* Fiber.join(probe)).toMatchObject({
          unavailable: DEVICE_VMS_UNAVAILABLE.BOOT_FAILED,
        });
        expect(asked.some((ask) => ask.url.endsWith("/start"))).toBe(false);
        const last = asked.filter((ask) => ask.url.startsWith(`${MACHINES}/`)).at(-1);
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
      const spawner = scriptedSpawner(() => ({}));

      return Effect.gen(function* () {
        const stateRoot = yield* temporaryDirectoryScoped();
        yield* readyState(stateRoot);
        const socket = path.join(stateRoot, "smolvm", "run", "serve.sock");
        const asked: Asked[] = [];

        const probe = yield* Effect.forkChild(hostVms(optionsOf(stateRoot)));

        while (spawner.spawned.length === 0) yield* Effect.yieldNow;
        yield* smolvmAnswering(socket, asked, "boot-1", SMOLVM_REFUSES.LEFTOVER_DELETE);

        while (probe.pollUnsafe() === undefined) {
          yield* TestClock.adjust(Duration.millis(250));
          yield* Effect.ignore(smolvmHealth(socket));
        }

        expect(yield* Fiber.join(probe)).toMatchObject({
          unavailable: DEVICE_VMS_UNAVAILABLE.SMOLVM_FAILED,
        });
        expect(asked.some(isCreate)).toBe(false);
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
    const spawner = scriptedSpawner(() => ({}));

    return Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped();
      yield* readyState(stateRoot);
      const socket = path.join(stateRoot, "smolvm", "run", "serve.sock");
      const asked: Asked[] = [];

      const started = Effect.fnUntraced(function* () {
        const probe = yield* Effect.forkChild(hostVms(optionsOf(stateRoot)));

        while (probe.pollUnsafe() === undefined) {
          yield* TestClock.adjust(Duration.millis(250));
          yield* Effect.ignore(smolvmHealth(socket));
        }

        return yield* Fiber.join(probe);
      });

      const first = yield* Effect.forkChild(started());

      while (spawner.spawned.length === 0) yield* Effect.yieldNow;
      yield* smolvmAnswering(socket, asked, "boot-1", SMOLVM_REFUSES.FIRST_CLEANUP_DELETE);

      expect(yield* Fiber.join(first)).toMatchObject({ socket });
      expect(yield* started()).toMatchObject({ socket });
      expect(asked.filter(isCreate)).toHaveLength(2);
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

    const spawner = scriptedSpawner(() => {
      started += 1;

      return started === 1 ? { exitCode: 1, until: Deferred.await(dies) } : {};
    });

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
      expect(spawner.spawned.map((child) => child.ended === "running")).toEqual([false, true]);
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

      expect(yield* Fiber.join(probe)).toMatchObject({ socket: places.socket });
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
    "keeps its VMs unanswered while the serve launchd runs stops answering, then counts it restarted once it answers again",
    () => {
      const reasons: string[] = [];

      const spawner = scriptedSpawner((program) =>
        program === "launchctl" ? { exitCode: 0 } : {},
      );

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

        while (spawner.spawned.length === 0) yield* Effect.yieldNow;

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
      const asked: Asked[] = [];
      const probe = yield* Effect.forkChild(hostVms(options));

      while (spawner.spawned.length === 0) yield* Effect.yieldNow;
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
