import path from "node:path";
import { NodeFileSystem } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { Duration, Effect } from "effect";
import * as FileSystem from "effect/FileSystem";
import { TestClock } from "effect/testing";
import { scriptedSpawner } from "../testing/scripted-spawner.js";
import {
  SMOLVM_SERVE_ROUTE,
  SMOLVM_SERVE_SERVICE,
  type SmolvmServeUnitRoute,
  smolvmPlaces,
  smolvmServeInstalled,
  smolvmServeRestarted,
  smolvmServeUnit,
} from "./smolvm-serve.js";

const UID = 501;

const JOB = `gui/${UID}/${SMOLVM_SERVE_SERVICE.LAUNCH_AGENT}`;

const NOW = Date.UTC(2026, 11, 9, 4, 0, 0);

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
});

const installedWith = (stateRoot: string, route: SmolvmServeUnitRoute, registered: boolean) => {
  const spawner = scriptedSpawner((program, args) =>
    (program === "launchctl" && args[0] === "print") || args.includes("is-active")
      ? { exitCode: registered ? 0 : 3 }
      : { exitCode: 0 },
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
      expect((yield* fileSystem.stat(docker)).mode & 0o777).toBe(0o700);
      expect(yield* fileSystem.readDirectory(docker)).toEqual([]);
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );
});

describe("smolvmServeRestarted", () => {
  const seenThen = Effect.fnUntraced(function* (seen: number | undefined, uptime: number) {
    const fileSystem = yield* FileSystem.FileSystem;
    const places = smolvmPlaces(yield* temporaryDirectoryScoped());
    yield* fileSystem.makeDirectory(places.state, { recursive: true });

    if (seen !== undefined) yield* fileSystem.writeFileString(places.serveSeen, String(seen));
    yield* TestClock.setTime(NOW);

    return yield* smolvmServeRestarted(places, uptime);
  });

  it.effect("holds serve as the same one when its start is within the rounding of a second", () =>
    Effect.gen(function* () {
      const started = NOW - Duration.toMillis(Duration.minutes(30));

      expect(yield* seenThen(started - 1500, 30 * 60)).toBe(false);
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );

  it.effect("holds serve as restarted when it started after the start last seen", () =>
    Effect.gen(function* () {
      const started = NOW - Duration.toMillis(Duration.minutes(30));

      expect(yield* seenThen(started - 2500, 30 * 60)).toBe(true);
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );

  it.effect("holds serve as restarted when no start was seen before", () =>
    Effect.gen(function* () {
      expect(yield* seenThen(undefined, 60)).toBe(true);
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );
});
