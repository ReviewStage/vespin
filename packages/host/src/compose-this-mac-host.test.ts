import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { HOSTED_SERVICE_PATH, type OwnEnrollOutcome } from "@repo/features";
import { DEVICE_ARCH, DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import { HOST_RELEASE } from "@repo/features/host-release";
import { HOST_WIRE } from "@repo/features/host-wire";
import { GATEWAY_EVENT } from "@repo/gateway";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { KEEP_AWAKE, type KeepAwake } from "@repo/settings";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { Duration, Effect, Layer, Option, Predicate, PubSub, Result, Stream } from "effect";
import * as FileSystem from "effect/FileSystem";
import * as HttpClient from "effect/http/HttpClient";
import { systemError } from "effect/PlatformError";
import { TestClock } from "effect/testing";
import type { AppThisMacHost, AppThisMacHosts } from "./app-state.js";
import { composeThisMacHost } from "./compose-this-mac-host.js";
import type { LaunchdJob } from "./daemon/launchd-job.js";
import {
  type ReportAttributes,
  reporterLayer,
  THIS_MAC_AGENT_STATUS,
  type ThisMacAgentStatus,
  ThisMacHost,
} from "./effect/seams.js";
import { type HostDevice, readHostDevice, writeHostDevice } from "./host-device-record.js";
import { readKeepAwake } from "./keep-awake-record.js";
import { keepOwnedAgent } from "./local-agent-state.js";
import { scriptedSpawner } from "./testing/scripted-spawner.js";

const USER_ID = "user-fixture";
const MINTED_ID = "5f0c7a1e-2b3d-4e5f-8a9b-0c1d2e3f4a5b";
const KEPT_ID = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const MACHINE_ID = "e".repeat(64);
const SERVICE = "https://app.test";
const SECRET = `${HOST_WIRE.DEVICE_SECRET_PREFIX}${"c".repeat(43)}`;
const OLD_SECRET = `${HOST_WIRE.DEVICE_SECRET_PREFIX}${"d".repeat(43)}`;
const AGENT_ID = "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";

const ENROLL_URL = `${SERVICE}/enroll`;
const LEAVE_URL = `${SERVICE}${HOSTED_SERVICE_PATH.DEVICE_AGENT_LEAVE}`;

const INSTALL_URL = `${SERVICE}${HOST_WIRE.INSTALL_SCRIPT_PATH}`;
const INSTALL_SCRIPT = "echo install fixture";
const FILES = Layer.merge(NodeFileSystem.layer, NodePath.layer);

interface MacOptions {
  readonly signedIn?: boolean;
  readonly listed?: readonly string[];
  readonly status?: ThisMacAgentStatus;
  readonly registeredHere?: boolean;
  readonly heldForApproval?: boolean;
  readonly failedRegisters?: number;
  readonly registers?: boolean;
  readonly leaveTaken?: boolean;
  readonly lockedFolder?: string;
}

const until = (holds: () => boolean) =>
  Effect.gen(function* () {
    while (!holds()) {
      yield* TestClock.adjust(Duration.millis(100));
      yield* Effect.yieldNow;
    }
  });

const nudged = (time: Duration.Input) =>
  Effect.gen(function* () {
    const rounds = Duration.toMillis(time) / 100;

    for (let round = 0; round < rounds; round += 1) {
      yield* TestClock.adjust(Duration.millis(100));
      yield* Effect.yieldNow;
    }
  });

const wholeCalls = <Disk extends object>(disk: Disk): Disk =>
  // SAFETY: each entry is the disk's own, a method's Effect only made uninterruptible, so the record keeps the disk's shape.
  Object.fromEntries(
    Object.entries(disk).map(([name, entry]) => [
      name,
      Predicate.isFunction(entry)
        ? (...args: unknown[]) => {
            const answered: unknown = entry(...args);

            return Effect.isEffect(answered) ? Effect.uninterruptible(answered) : answered;
          }
        : entry,
    ]),
  ) as Disk;

const thisMac = (stateRoot: string, options: MacOptions = {}) =>
  Effect.gen(function* () {
    const asked: string[] = [];
    const reported: string[] = [];
    const attributed: ({ line: string } & ReportAttributes)[] = [];
    const enrolled: { deviceId: string; version: string | null }[] = [];
    let failedRegisters = options.failedRegisters ?? 0;
    let status = options.status ?? THIS_MAC_AGENT_STATUS.NOT_REGISTERED;
    let registeredHere = options.registeredHere ?? true;
    let loaded = false;
    let job: Option.Option<LaunchdJob> = Option.none();
    const scripts: string[] = [];
    const settingsTold = yield* PubSub.unbounded<void>();
    const listed = new Set(options.listed ?? []);
    let version: string | null = null;
    let told: AppThisMacHosts | undefined;
    let keepAwake: KeepAwake = KEEP_AWAKE.WORKING;
    let userId: string | undefined = options.signedIn === false ? undefined : USER_ID;

    const client = {
      enrollOwn: (deviceId: string) =>
        HttpClient.get(ENROLL_URL).pipe(
          Effect.orDie,
          Effect.map((): OwnEnrollOutcome => {
            enrolled.push({ deviceId, version });
            asked.push("enroll");
            listed.add(deviceId);

            return { deviceId, deviceSecret: SECRET };
          }),
        ),
    };

    const files = Layer.effect(
      FileSystem.FileSystem,
      Effect.map(Effect.map(FileSystem.FileSystem, wholeCalls), (fileSystem) => ({
        ...fileSystem,
        remove: (path: string, removing?: Parameters<typeof fileSystem.remove>[1]) =>
          path === options.lockedFolder
            ? Effect.fail(
                systemError({
                  // oxlint-disable-next-line anti-slop-effect/no-manual-tagged-construction -- Effect's systemError takes its tag as data
                  _tag: "PermissionDenied",
                  module: "FileSystem",
                  method: "remove",
                  pathOrDescriptor: path,
                }),
              )
            : fileSystem.remove(path, removing),
      })),
    ).pipe(Layer.provide(NodeFileSystem.layer));

    const composer = yield* composeThisMacHost({
      kernel: {
        hostedServiceBaseUrl: SERVICE,
        createId: () => MINTED_ID,
        emit: (kind, payload) => {
          if (kind === GATEWAY_EVENT.THIS_MAC_HOST_CHANGED) {
            // SAFETY: what the composer tells on this event is the windows' This Mac, built as `AppThisMacHosts`.
            told = payload as AppThisMacHosts;
          }
        },
        runMode: { sendsNetwork: true },
      },
      account: { capabilitiesActive: () => true },
      accountId: () => userId,
      settingsTold: Effect.map(PubSub.subscribe(settingsTold), Stream.fromSubscription),
      keepAwake: Effect.sync(() => keepAwake),
      hostListed: (deviceId) => Effect.succeed(Option.some(listed.has(deviceId))),
      client,
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          files,
          NodePath.layer,
          scriptedSpawner(() => undefined).layer,
          fakeHttpClientLayer((url, init) => {
            if (url === ENROLL_URL) {
              version = new Headers(init.headers).get(HOST_WIRE.VERSION_HEADER);

              return new Response("{}");
            }

            if (url === INSTALL_URL) return new Response(INSTALL_SCRIPT);
            assert.equal(url, LEAVE_URL);
            asked.push("leave");

            return options.leaveTaken === false
              ? new Response("{}", { status: 503 })
              : Response.json({ done: true });
          }),
          reporterLayer((message, attributes) => {
            reported.push(message);

            if (attributes !== undefined) attributed.push({ line: message, ...attributes });
          }),
          Layer.succeed(ThisMacHost, {
            stateRoot,
            home: homeOf(stateRoot),
            launcher: launcherOf(stateRoot),
            runsHost: true,
            registers: options.registers ?? true,
            machine: Effect.succeed({
              name: "Studio",
              platform: DEVICE_PLATFORM.DARWIN,
              arch: DEVICE_ARCH.ARM64,
              machineId: MACHINE_ID,
            }),
            status: Effect.sync(() => status),
            registeredHere: Effect.sync(() => registeredHere),
            job: Effect.sync(() => job),
            register: Effect.sync(() => {
              asked.push("register");

              if (failedRegisters > 0) {
                failedRegisters -= 1;

                return Result.fail("macOS did not register it: not-registered");
              }

              status =
                options.heldForApproval === true
                  ? THIS_MAC_AGENT_STATUS.REQUIRES_APPROVAL
                  : THIS_MAC_AGENT_STATUS.ENABLED;
              registeredHere = true;

              return Result.succeed(undefined);
            }),
            unregister: Effect.sync(() => {
              asked.push("unregister");
              status = THIS_MAC_AGENT_STATUS.NOT_REGISTERED;

              return Result.succeed(undefined);
            }),
            loaded: Effect.sync(() => loaded),
            install: (script) =>
              Effect.sync(() => {
                asked.push("install");
                scripts.push(script);
                loaded = true;

                return Result.succeed(undefined);
              }),
            uninstall: (keepAgents) =>
              Effect.sync(() => {
                asked.push(keepAgents ? "uninstall --keep-agents" : "uninstall");
                loaded = false;

                return Result.succeed(undefined);
              }),
          }),
        ),
      ),
    );

    yield* composer.lifetime;
    const held = (): AppThisMacHost | undefined => told?.[USER_ID]?.rows;

    const turn = (on: boolean, deleteFolders?: boolean) =>
      composer.acts.HOSTS_THIS_MAC_SET(
        deleteFolders === undefined ? { on } : { on, deleteFolders },
      );

    const allow = () => {
      status = THIS_MAC_AGENT_STATUS.ENABLED;
    };

    const launchd = (now: LaunchdJob) => {
      job = Option.some(now);
    };

    const keepAwakeChosen = (choice: KeepAwake) =>
      Effect.suspend(() => {
        keepAwake = choice;

        return PubSub.publish(settingsTold, undefined);
      });

    const signOut = Effect.suspend(() => {
      userId = undefined;

      return PubSub.publish(settingsTold, undefined);
    });

    return {
      asked,
      reported,
      attributed,
      enrolled,
      scripts,
      held,
      turn,
      allow,
      launchd,
      keepAwakeChosen,
      signOut,
    };
  });

const freshState = Effect.gen(function* () {
  const stateRoot = join(yield* temporaryDirectoryScoped("this-mac-"), "state");
  yield* (yield* FileSystem.FileSystem).makeDirectory(stateRoot);

  return stateRoot;
});

const homeOf = (stateRoot: string) => join(dirname(stateRoot), "home");

const launcherOf = (stateRoot: string) =>
  join(dirname(stateRoot), "Vespin.app", "Contents", "MacOS", "vespin-host");

const agentFolderOf = (stateRoot: string) => join(homeOf(stateRoot), ".vespin", "agents", AGENT_ID);

const recorded = (record: HostDevice) =>
  Effect.gen(function* () {
    const stateRoot = yield* freshState;
    yield* writeHostDevice(stateRoot, record);

    return stateRoot;
  });

const STANDING = { deviceId: KEPT_ID, deviceSecret: OLD_SECRET, serviceOrigin: SERVICE } as const;

const ANOTHER_ACCOUNTS = { failure: "not-found", anotherAccount: true } as const;

const UNENROLLED = {
  machineId: MACHINE_ID,
  enrolled: false,
  agentFolders: 0,
  needsApproval: false,
  setupFailed: false,
  wontStart: false,
} as const;

it.effect.each([
  { case: "its agent registered", registers: true, started: ["enroll", "register"] },
  {
    case: "the install script run, where this build does not register the agent",
    registers: false,
    started: ["enroll", "install"],
  },
] as const)(
  "a Mac with no record runs nothing until it is turned on, then is enrolled under a new id on the release's version, its record written, and $case",
  ({ registers, started }) =>
    Effect.scoped(
      Effect.gen(function* () {
        const stateRoot = yield* freshState;
        const mac = yield* thisMac(stateRoot, { registers });
        yield* until(() => mac.held() !== undefined);
        yield* nudged(Duration.minutes(1));
        assert.equal(mac.asked.length, 0, "nothing is enrolled unasked");
        assert.deepEqual(mac.held(), UNENROLLED);

        assert.deepEqual(yield* mac.turn(true), { done: true });
        yield* until(() => mac.asked.length >= 2);
        yield* nudged(Duration.minutes(1));

        assert.deepEqual(mac.asked, started);
        assert.deepEqual(mac.scripts, registers ? [] : [INSTALL_SCRIPT]);
        assert.deepEqual(mac.enrolled, [{ deviceId: MINTED_ID, version: HOST_RELEASE?.VERSION }]);
        assert.deepEqual(Option.getOrUndefined(yield* readHostDevice(stateRoot)), {
          deviceId: MINTED_ID,
          deviceSecret: SECRET,
          serviceOrigin: SERVICE,
        });
        const fileSystem = yield* FileSystem.FileSystem;
        const mode = (yield* fileSystem.stat(join(stateRoot, "device.json"))).mode & 0o777;
        assert.equal(mode, 0o600, "the record is readable by its owner alone");
        assert.deepEqual(mac.held(), { ...UNENROLLED, deviceId: MINTED_ID, enrolled: true });
      }).pipe(Effect.provide(FILES)),
    ),
);

it.effect(
  "how the member keeps this Mac awake reaches the host's state as the settings are told again",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const stateRoot = yield* recorded(STANDING);
        const mac = yield* thisMac(stateRoot);
        yield* until(() => mac.held() !== undefined);

        yield* mac.keepAwakeChosen(KEEP_AWAKE.PLUGGED_IN);
        let read = yield* readKeepAwake(stateRoot);

        for (let round = 0; round < 2_000 && read !== KEEP_AWAKE.PLUGGED_IN; round += 1) {
          yield* nudged(Duration.millis(100));
          read = yield* readKeepAwake(stateRoot);
        }

        assert.equal(read, KEEP_AWAKE.PLUGGED_IN);
      }).pipe(Effect.provide(FILES)),
    ),
);

it.effect(
  "a record the host writes reaches the windows as its state folder moves, with no window asking",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const stateRoot = yield* freshState;
        const mac = yield* thisMac(stateRoot);
        yield* until(() => mac.held() !== undefined);
        assert.deepEqual(mac.held(), UNENROLLED);

        yield* writeHostDevice(stateRoot, STANDING);
        yield* until(() => mac.held()?.deviceId !== undefined);

        assert.deepEqual(mac.held(), { ...UNENROLLED, deviceId: KEPT_ID, enrolled: true });
      }).pipe(Effect.provide(FILES)),
    ),
);

it.effect(
  "taking over the account install's host moves vespin-host to the app's launcher, and leaves its state, its agents' folders, the clones, and its releases",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const stateRoot = yield* recorded(STANDING);
        const home = homeOf(stateRoot);
        const link = join(home, ".local", "bin", "vespin-host");
        const releases = join(home, ".local", "share", "vespin-host");
        const kept = [agentFolderOf(stateRoot), join(home, ".vespin", "clones"), releases];

        for (const folder of kept) yield* fileSystem.makeDirectory(folder, { recursive: true });
        yield* fileSystem.makeDirectory(dirname(link), { recursive: true });
        yield* fileSystem.symlink(join(releases, "current", "bin", "vespin-host"), link);
        const mac = yield* thisMac(stateRoot, { listed: [KEPT_ID] });

        yield* until(() => mac.asked.includes("register"));
        const linked = Effect.orElseSucceed(fileSystem.readLink(link), () => undefined);

        while ((yield* linked) !== launcherOf(stateRoot)) yield* nudged(Duration.millis(100));

        assert.deepEqual(Option.getOrUndefined(yield* readHostDevice(stateRoot)), STANDING);

        for (const folder of kept) assert.ok(yield* fileSystem.exists(folder), folder);
      }).pipe(Effect.provide(FILES)),
    ),
);

it.effect(
  "signing out unregisters the account's agent, which stops it and keeps it from starting, removing nothing",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const stateRoot = yield* recorded(STANDING);

        const mac = yield* thisMac(stateRoot, {
          listed: [KEPT_ID],
          status: THIS_MAC_AGENT_STATUS.ENABLED,
        });

        yield* until(() => mac.held() !== undefined);
        yield* nudged(Duration.seconds(1));
        assert.deepEqual(
          mac.asked,
          [],
          "an agent this version registered is left running while signed in",
        );

        yield* mac.signOut;
        yield* until(() => mac.asked.length > 0);
        yield* nudged(Duration.seconds(1));

        assert.deepEqual(mac.asked, ["unregister"]);
        assert.deepEqual(Option.getOrUndefined(yield* readHostDevice(stateRoot)), STANDING);
      }).pipe(Effect.provide(FILES)),
    ),
);

it.effect(
  "a run never signed in leaves the host alone, since another build of the app may be running it",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const mac = yield* thisMac(yield* recorded(STANDING), {
          listed: [KEPT_ID],
          status: THIS_MAC_AGENT_STATUS.ENABLED,
          signedIn: false,
        });

        yield* nudged(Duration.minutes(1));

        assert.deepEqual(mac.asked, []);
      }).pipe(Effect.provide(FILES)),
    ),
);

it.effect(
  "the account's standing record is never enrolled again, its agent registered only where macOS holds none, and again where another version of the app registered it",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const stopped = yield* thisMac(yield* recorded(STANDING), { listed: [KEPT_ID] });

        const running = yield* thisMac(yield* recorded(STANDING), {
          listed: [KEPT_ID],
          status: THIS_MAC_AGENT_STATUS.ENABLED,
        });

        const updated = yield* thisMac(yield* recorded(STANDING), {
          listed: [KEPT_ID],
          status: THIS_MAC_AGENT_STATUS.ENABLED,
          registeredHere: false,
        });

        yield* until(() => stopped.asked.length > 0 && updated.asked.length > 1);
        yield* nudged(Duration.minutes(1));

        assert.deepEqual(stopped.asked, ["register"]);
        assert.equal(running.asked.length, 0, "an agent this version registered is left as it is");
        assert.deepEqual(updated.asked, ["unregister", "register"]);
      }).pipe(Effect.provide(FILES)),
    ),
);

it.effect(
  "an agent macOS holds for approval is left for the member and told the windows, until they allow it in Login Items",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const stateRoot = yield* freshState;
        const mac = yield* thisMac(stateRoot, { heldForApproval: true });
        yield* until(() => mac.held() !== undefined);
        yield* mac.turn(true);
        yield* until(() => mac.held()?.needsApproval === true);
        yield* nudged(Duration.minutes(1));
        assert.deepEqual(mac.asked, ["enroll", "register"], "registered once, never again");

        mac.allow();
        yield* until(() => mac.held()?.needsApproval === false);
        assert.deepEqual(mac.asked, ["enroll", "register"]);
      }).pipe(Effect.provide(FILES)),
    ),
);

it.effect(
  "an agent launchd starts again and again, each run failing, is told the windows as one that won't start and reported once, until it stays up",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const stateRoot = yield* recorded(STANDING);

        const mac = yield* thisMac(stateRoot, {
          listed: [KEPT_ID],
          status: THIS_MAC_AGENT_STATUS.ENABLED,
        });

        const quitLine = (line: string) => line.includes("keeps quitting");

        mac.launchd({ runs: 1, lastExit: undefined, lastSignal: undefined });
        yield* until(() => mac.held() !== undefined);
        yield* nudged(Duration.minutes(1));

        mac.launchd({ runs: 6, lastExit: 1, lastSignal: undefined });
        yield* until(() => mac.held()?.wontStart === true);
        mac.launchd({ runs: 11, lastExit: 1, lastSignal: undefined });
        yield* nudged(Duration.minutes(5));
        assert.equal(mac.held()?.wontStart, true);
        assert.deepEqual(
          mac.attributed.filter(({ line }) => quitLine(line)),
          [
            {
              line: "this Mac's host keeps quitting as launchd starts it",
              reason: "last exit code 1",
            },
          ],
        );

        mac.launchd({ runs: 12, lastExit: 1, lastSignal: undefined });
        yield* until(() => mac.held()?.wontStart === false);
        assert.equal(mac.reported.filter(quitLine).length, 1);
      }).pipe(Effect.provide(FILES)),
    ),
);

it.effect(
  "a record the service refused has its agent unregistered and the host removed, its agents' folders kept, never enrolled again unasked",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const stateRoot = yield* recorded({ ...STANDING, refused: true });
        const fileSystem = yield* FileSystem.FileSystem;
        const folder = agentFolderOf(stateRoot);
        yield* fileSystem.makeDirectory(folder, { recursive: true });
        yield* keepOwnedAgent(stateRoot, AGENT_ID);
        const mac = yield* thisMac(stateRoot, { status: THIS_MAC_AGENT_STATUS.ENABLED });
        yield* until(() =>
          mac.reported.some((line) => line.includes("removed, as the service refused")),
        );
        yield* nudged(Duration.minutes(1));

        assert.deepEqual(mac.asked, ["unregister"], "a refused record has nothing to leave");
        assert.equal(yield* fileSystem.exists(stateRoot), false);
        assert.equal(yield* fileSystem.exists(folder), true, "as a remote Remove keeps them");
        assert.equal(mac.held()?.enrolled, false);
      }).pipe(Effect.provide(FILES)),
    ),
);

it.effect(
  "a register that failed after the enroll is reported with why, and tried again after a backoff, never by enrolling again",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const stateRoot = yield* freshState;
        const mac = yield* thisMac(stateRoot, { failedRegisters: 1 });
        yield* until(() => mac.held() !== undefined);
        yield* nudged(Duration.minutes(1));
        yield* mac.turn(true);
        yield* until(() => mac.asked.length >= 2);
        yield* nudged(Duration.seconds(5));
        assert.deepEqual(
          mac.asked,
          ["enroll", "register"],
          "nothing is tried again before the backoff",
        );

        yield* until(() => mac.asked.length >= 3);
        assert.deepEqual(mac.asked, ["enroll", "register", "register"]);
        assert.equal(Option.getOrUndefined(yield* readHostDevice(stateRoot))?.deviceId, MINTED_ID);

        assert.deepEqual(
          mac.attributed,
          [
            {
              line: "this Mac's host: could not register it, so it is tried again",
              reason: "macOS did not register it: not-registered",
              attempt: 1,
            },
          ],
          "the line names the step alone, and why it failed and which try it was are reported beside it",
        );
      }).pipe(Effect.provide(FILES)),
    ),
);

it.effect.each([
  {
    case: "unregisters its agent before the host leaves and its state goes",
    registers: true,
    deleteFolders: true,
    launched: [],
    removed: ["unregister", "leave"],
  },
  {
    case: "runs the account install's uninstall, keeping its agents' folders as asked, where this build does not register the agent",
    registers: false,
    deleteFolders: false,
    launched: ["install"],
    removed: ["uninstall --keep-agents"],
  },
] as const)(
  "turning This Mac off $case, and reads off until it is turned on again",
  ({ registers, deleteFolders, launched, removed }) =>
    Effect.scoped(
      Effect.gen(function* () {
        const stateRoot = yield* recorded(STANDING);

        const mac = yield* thisMac(stateRoot, {
          listed: [KEPT_ID],
          registers,
          status: THIS_MAC_AGENT_STATUS.ENABLED,
        });

        yield* until(() => mac.held()?.enrolled === true && mac.asked.length >= launched.length);
        yield* nudged(Duration.minutes(1));
        assert.deepEqual(mac.asked, launched);
        const before = mac.asked.length;

        assert.deepEqual(yield* mac.turn(false, deleteFolders), { done: true });
        yield* nudged(Duration.minutes(1));

        assert.deepEqual(mac.asked.slice(before), removed);
        assert.ok(Option.isNone(yield* readHostDevice(stateRoot)), "its record is gone");
        assert.deepEqual(mac.held(), UNENROLLED);
      }).pipe(Effect.provide(FILES)),
    ),
);

it.effect.each([
  {
    case: "the service did not take its leave, so the account may still list it",
    options: { leaveTaken: false },
    answer: { done: true, stillListed: true },
  },
  {
    case: "an agent's folder could not be removed",
    options: { lockedFolder: "agent" },
    answer: { done: true, folderLeft: AGENT_ID },
  },
] as const)(
  "turning This Mac off answers where $case, its state gone all the same",
  ({ options, answer }) =>
    Effect.scoped(
      Effect.gen(function* () {
        const stateRoot = yield* recorded(STANDING);
        const folder = agentFolderOf(stateRoot);
        const fileSystem = yield* FileSystem.FileSystem;
        yield* fileSystem.makeDirectory(folder, { recursive: true });
        yield* keepOwnedAgent(stateRoot, AGENT_ID);

        const mac = yield* thisMac(stateRoot, {
          ...options,
          ...("lockedFolder" in options ? { lockedFolder: folder } : undefined),
          listed: [KEPT_ID],
          status: THIS_MAC_AGENT_STATUS.ENABLED,
        });

        yield* until(() => mac.held()?.enrolled === true);

        const answered = yield* mac.turn(false, true);

        assert.equal(yield* fileSystem.exists(join(stateRoot, "device.json")), false);
        assert.ok("done" in answered);

        if ("folderLeft" in answer) {
          assert.ok(
            answered.folderLeft?.includes(answer.folderLeft),
            "the folder's failure is said",
          );
        } else {
          assert.deepEqual(answered, answer);
        }
      }).pipe(Effect.provide(FILES)),
    ),
);

it.effect(
  "another account's standing host on this Mac is neither turned off nor turned on over",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const stateRoot = yield* recorded(STANDING);
        const mac = yield* thisMac(stateRoot, { status: THIS_MAC_AGENT_STATUS.ENABLED });
        yield* until(() => mac.held() !== undefined);

        assert.deepEqual(yield* mac.turn(false), ANOTHER_ACCOUNTS);
        assert.deepEqual(yield* mac.turn(true), ANOTHER_ACCOUNTS);
        yield* nudged(Duration.seconds(10));

        assert.equal(mac.asked.length, 0, "nothing of the other account's host is touched");
        assert.deepEqual(Option.getOrUndefined(yield* readHostDevice(stateRoot)), STANDING);
      }).pipe(Effect.provide(FILES)),
    ),
);

it.effect.each([
  {
    case: "the record was enrolled with another service",
    record: { ...STANDING, serviceOrigin: "https://preview.app.test" },
    answer: { failure: "unanswered" },
  },
  {
    case: "the record is another account's",
    record: STANDING,
    answer: ANOTHER_ACCOUNTS,
  },
] as const)(
  "nothing is enrolled, registered, unregistered, or removed where $case, even turned off",
  ({ record, answer }) =>
    Effect.scoped(
      Effect.gen(function* () {
        const stateRoot = yield* recorded(record);
        const on = yield* thisMac(stateRoot);
        yield* nudged(Duration.minutes(1));
        assert.deepEqual(yield* on.turn(false), answer);

        assert.equal(on.asked.length, 0);
        assert.deepEqual(Option.getOrUndefined(yield* readHostDevice(stateRoot)), record);
      }).pipe(Effect.provide(FILES)),
    ),
);
