import path from "node:path";
import { NodeFileSystem } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { SMOLVM_VERSION } from "@repo/agent-runner/pins";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { Effect } from "effect";
import * as FileSystem from "effect/FileSystem";
import { scriptedSpawner } from "../testing/scripted-spawner.js";
import { SMOLVM_DISK } from "./smolvm-disk.js";
import {
  SMOLVM_SERVE_ROUTE,
  SMOLVM_SERVE_SERVICE,
  type SmolvmServeUnitRoute,
  SmolvmVmFolderMissing,
  smolvmEngineServed,
  smolvmPlaces,
  smolvmServeInstalled,
  smolvmServeRestarted,
  smolvmServeUnit,
} from "./smolvm-serve.js";

const UID = 501;

const JOB = `gui/${UID}/${SMOLVM_SERVE_SERVICE.LAUNCH_AGENT}`;

const TEMPLATES = ["overlay-template.ext4.zst", "storage-template.ext4.zst"];

const ROUTES = [SMOLVM_SERVE_ROUTE.LAUNCHD, SMOLVM_SERVE_ROUTE.SYSTEMD] as const;

const installOf = (stateRoot: string, route: SmolvmServeUnitRoute) => ({
  route,
  smolvm: path.join(stateRoot, "install"),
  stateRoot,
  home: path.join(stateRoot, "home"),
  uid: UID,
  log: path.join(stateRoot, "home", "smolvm-serve.log"),
});

const engineShipped = Effect.fnUntraced(function* (stateRoot: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const install = path.join(stateRoot, "install");
  yield* fileSystem.makeDirectory(path.join(install, "lib"), { recursive: true });
  yield* fileSystem.writeFileString(path.join(install, "lib", "libkrun.dylib"), "lib");
  yield* fileSystem.writeFileString(path.join(install, "smolvm-bin"), "bin");
  yield* fileSystem.writeFileString(path.join(install, "agent-rootfs.tar"), "rootfs");

  for (const template of TEMPLATES)
    yield* fileSystem.writeFileString(path.join(install, template), "zst");
});

const installedWith = (stateRoot: string, route: SmolvmServeUnitRoute, registered: boolean) => {
  const spawner = scriptedSpawner((program, args) =>
    (program === "launchctl" && args[0] === "print") || args.includes("is-active")
      ? { exitCode: registered ? 0 : 3 }
      : { exitCode: 0, stdout: "" },
  );

  return Effect.map(
    smolvmServeInstalled(installOf(stateRoot, route)).pipe(Effect.provide(spawner.layer)),
    () => spawner.spawned.map((child) => [child.program, ...child.args]),
  );
};

describe("smolvmServeInstalled", () => {
  it.effect.each(ROUTES)("leaves an installed, unchanged %s unit alone", (route) =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped();
      yield* engineShipped(stateRoot);
      yield* installedWith(stateRoot, route, false);

      const asked = yield* installedWith(stateRoot, route, true);

      expect(asked).toEqual(
        route === SMOLVM_SERVE_ROUTE.LAUNCHD
          ? [["launchctl", "print", JOB]]
          : [["systemctl", "--user", "is-active", "--quiet", SMOLVM_SERVE_SERVICE.UNIT]],
      );
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );

  it.effect.each(ROUTES)("replaces a %s unit an older smolVM installed", (route) =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const stateRoot = yield* temporaryDirectoryScoped();
      yield* engineShipped(stateRoot);
      const install = installOf(stateRoot, route);
      const places = smolvmPlaces(stateRoot);

      const older = smolvmServeUnit({
        route,
        home: install.home,
        engine: path.join(places.engines, "1.40.4"),
        places,
        log: install.log,
      });

      yield* fileSystem.makeDirectory(path.dirname(older.path), { recursive: true });
      yield* fileSystem.writeFileString(older.path, older.contents);

      const asked = yield* installedWith(stateRoot, route, true);

      expect(asked).toEqual(
        route === SMOLVM_SERVE_ROUTE.LAUNCHD
          ? [
              ["launchctl", "print", JOB],
              ["launchctl", "bootout", JOB],
              ["launchctl", "bootstrap", `gui/${UID}`, older.path],
            ]
          : [
              ["systemctl", "--user", "daemon-reload"],
              ["systemctl", "--user", "enable", SMOLVM_SERVE_SERVICE.UNIT],
              ["systemctl", "--user", "restart", SMOLVM_SERVE_SERVICE.UNIT],
            ],
      );
      expect(yield* fileSystem.readFileString(older.path)).not.toBe(older.contents);
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );

  it.effect(
    "keeps VM files in the chosen folder, by its exact name, and refuses rather than making it when it is gone",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const stateRoot = yield* temporaryDirectoryScoped();
        const drive = path.join(stateRoot, "drive ");
        yield* engineShipped(stateRoot);
        yield* fileSystem.makeDirectory(path.join(stateRoot, "smolvm"), { recursive: true });
        yield* fileSystem.writeFileString(
          path.join(stateRoot, "smolvm", "vm-folder"),
          `${drive}\n`,
        );

        const refused = yield* Effect.flip(
          installedWith(stateRoot, SMOLVM_SERVE_ROUTE.LAUNCHD, false),
        );

        expect(refused).toBeInstanceOf(SmolvmVmFolderMissing);
        expect(yield* fileSystem.exists(drive)).toBe(false);

        yield* fileSystem.makeDirectory(drive);
        yield* installedWith(stateRoot, SMOLVM_SERVE_ROUTE.LAUNCHD, false);
        const vmFiles = path.join(drive, path.basename(stateRoot));

        const unit = yield* fileSystem.readFileString(
          path.join(
            installOf(stateRoot, SMOLVM_SERVE_ROUTE.LAUNCHD).home,
            "Library",
            "LaunchAgents",
            `${SMOLVM_SERVE_SERVICE.LAUNCH_AGENT}.plist`,
          ),
        );

        expect(unit).toContain(`<string>${path.join(vmFiles, "machines")}</string>`);
        expect(unit).toContain(`<string>${path.join(vmFiles, "cache-disks")}</string>`);
        expect(yield* fileSystem.exists(path.join(vmFiles, "cache-disks"))).toBe(true);
        expect(yield* fileSystem.exists(path.join(stateRoot, "smolvm", "cache-disks"))).toBe(false);
      }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );

  it.effect("runs serve from its own copy of smolVM, disk templates beside the binary", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const stateRoot = yield* temporaryDirectoryScoped();
      yield* engineShipped(stateRoot);
      yield* installedWith(stateRoot, SMOLVM_SERVE_ROUTE.SYSTEMD, false);
      const engine = path.join(smolvmPlaces(stateRoot).engines, SMOLVM_VERSION);

      const unit = yield* fileSystem.readFileString(
        path.join(stateRoot, "home", ".config", "systemd", "user", SMOLVM_SERVE_SERVICE.UNIT),
      );

      expect(unit).toContain(`ExecStart="${path.join(engine, "smolvm-bin")}"`);
      expect((yield* fileSystem.readDirectory(engine)).sort()).toEqual([
        "lib",
        "overlay-template.ext4.zst",
        "smolvm-bin",
        "storage-template.ext4.zst",
      ]);
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );

  it.effect("hands serve a DOCKER_CONFIG that is an empty folder only its owner opens", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const stateRoot = yield* temporaryDirectoryScoped();
      yield* engineShipped(stateRoot);
      yield* installedWith(stateRoot, SMOLVM_SERVE_ROUTE.SYSTEMD, false);
      const docker = smolvmPlaces(stateRoot).docker;

      const unit = yield* fileSystem.readFileString(
        path.join(stateRoot, "home", ".config", "systemd", "user", SMOLVM_SERVE_SERVICE.UNIT),
      );

      expect(unit).toContain(`Environment="DOCKER_CONFIG=${docker}"`);
      expect(unit).toContain(`Environment="SMOLVM_ALLOW_HOST_LOOPBACK=0"`);
      expect(unit).toContain(
        `Environment="SMOLVM_IMAGE_SEED_MAX_BYTES=${SMOLVM_DISK.IMAGE_SEED_MAX_BYTES}"`,
      );
      expect((yield* fileSystem.stat(docker)).mode & 0o777).toBe(0o700);
      expect(yield* fileSystem.readDirectory(docker)).toEqual([]);
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );
});

describe("smolvmEngineServed", () => {
  it.effect(
    "points the app's serve at this version's copy and removes an older copy nothing runs from",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const stateRoot = yield* temporaryDirectoryScoped();
        yield* engineShipped(stateRoot);
        const places = smolvmPlaces(stateRoot);
        const idle = path.join(places.engines, "1.40.3");
        const running = path.join(places.engines, "1.40.4");

        for (const engine of [idle, running])
          yield* fileSystem.makeDirectory(engine, { recursive: true });

        const spawner = scriptedSpawner((program) =>
          program === "ps"
            ? {
                exitCode: 0,
                stdout: `/sbin/launchd\n${path.join(running, "smolvm-bin")} _boot-vm agent-1\n`,
              }
            : undefined,
        );

        yield* smolvmEngineServed({
          smolvm: path.join(stateRoot, "install"),
          stateRoot,
        }).pipe(Effect.provide(spawner.layer));

        expect((yield* fileSystem.readDirectory(places.engines)).sort()).toEqual(
          ["1.40.4", SMOLVM_VERSION].sort(),
        );
        expect(yield* fileSystem.readFileString(places.serveEngine)).toBe(SMOLVM_VERSION);
      }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );

  it.effect("adds smolVM's disk templates to a copy made before they were copied", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const stateRoot = yield* temporaryDirectoryScoped();
      yield* engineShipped(stateRoot);
      const engine = path.join(smolvmPlaces(stateRoot).engines, SMOLVM_VERSION);
      yield* fileSystem.makeDirectory(path.join(engine, "lib"), { recursive: true });
      yield* fileSystem.writeFileString(path.join(engine, "smolvm-bin"), "bin");
      const spawner = scriptedSpawner(() => ({ exitCode: 0, stdout: "" }));

      yield* smolvmEngineServed({ smolvm: path.join(stateRoot, "install"), stateRoot }).pipe(
        Effect.provide(spawner.layer),
      );

      expect((yield* fileSystem.readDirectory(engine)).sort()).toEqual([
        "lib",
        "overlay-template.ext4.zst",
        "smolvm-bin",
        "storage-template.ext4.zst",
      ]);
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );
});

describe("smolvmServeRestarted", () => {
  const seenThen = Effect.fnUntraced(function* (seen: string | undefined, bootId: string) {
    const fileSystem = yield* FileSystem.FileSystem;
    const places = smolvmPlaces(yield* temporaryDirectoryScoped());
    yield* fileSystem.makeDirectory(places.state, { recursive: true });

    if (seen !== undefined) yield* fileSystem.writeFileString(places.serveSeen, seen);

    return yield* smolvmServeRestarted(places, bootId);
  });

  it.effect.each([
    ["the same boot id", "4242-1765252800000000000", false],
    ["another boot id", "4243-1765256400000000000", true],
    ["a start time an older host saved", "1765252800000", true],
    ["nothing", undefined, true],
  ] as const)("after %s was seen, holds serve restarted: %s", ([, seen, restarted]) =>
    Effect.gen(function* () {
      expect(yield* seenThen(seen, "4242-1765252800000000000")).toBe(restarted);
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );
});
