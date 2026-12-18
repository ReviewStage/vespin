import assert from "node:assert/strict";
import { basename, dirname, join } from "node:path";
import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { HOSTED_SERVICE_PATH, type OwnEnrollOutcome } from "@repo/features";
import { DEVICE_ARCH, DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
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
import { chosenVmFolderRead } from "./daemon/smolvm-serve.js";
import { vmFilesKept, vmFilesMoved } from "./daemon/vm-folder.js";
import {
  type ReportAttributes,
  reporterLayer,
  THIS_MAC_AGENT_STATUS,
  type ThisMacAgentStatus,
  ThisMacHost,
} from "./effect/seams.js";
import { type HostDevice, readHostDevice, writeHostDevice } from "./host-device-record.js";
import { scriptedSpawner } from "./testing/scripted-spawner.js";

const USER_ID = "user-fixture";
const MINTED_ID = "5f0c7a1e-2b3d-4e5f-8a9b-0c1d2e3f4a5b";
const KEPT_ID = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const MACHINE_ID = "e".repeat(64);
const SERVICE = "https://app.test";
const SECRET = `${HOST_WIRE.DEVICE_SECRET_PREFIX}${"c".repeat(43)}`;
const OLD_SECRET = `${HOST_WIRE.DEVICE_SECRET_PREFIX}${"d".repeat(43)}`;

const ENROLL_URL = `${SERVICE}/enroll`;
const LEAVE_URL = `${SERVICE}${HOSTED_SERVICE_PATH.DEVICE_AGENT_LEAVE}`;
const PRESENCE_URL = `${SERVICE}${HOSTED_SERVICE_PATH.DEVICE_AGENT_PRESENCE}`;
const HOST_REMOVED = { error: "invalid-token", hostRemoved: true } as const;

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
  readonly presence?: () => Response;
  readonly vmsStillListed?: boolean;
  readonly outsideApplications?: boolean;
  readonly vmFolderSays?: Readonly<Record<string, string>>;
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

            if (url === PRESENCE_URL) {
              asked.push("presence");

              return options.presence?.() ?? new Response("{}", { status: 503 });
            }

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
            appName: "Vespin Preview",
            inApplications: Effect.succeed(options.outsideApplications !== true),
            machine: Effect.succeed({
              name: "Studio",
              platform: DEVICE_PLATFORM.DARWIN,
              arch: DEVICE_ARCH.ARM64,
              machineId: MACHINE_ID,
            }),
            usage: Effect.succeed(undefined),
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
            vmsRan: (command) =>
              Effect.sync(() => {
                asked.push(command);

                const lists = options.vmsStillListed === true && command !== "stop-vms";

                return lists
                  ? Result.fail("smolVM still lists 1 VM: agent-a")
                  : Result.succeed(undefined);
              }),
            serveUnregistered: Effect.sync(() => {
              asked.push("unregister smolvm");

              return Result.succeed(undefined);
            }),
            vmFolderAsked: Effect.succeed(undefined),
            vmFiles: vmFilesKept(stateRoot).pipe(Effect.provide(files)),
            vmFilesMoved: (input) =>
              vmFilesMoved({ ...input, stateRoot }).pipe(
                Effect.provide(files),
                Effect.map((oldLeft) => Result.succeed(oldLeft)),
                Effect.orElseSucceed(() => Result.fail("could not move")),
              ),
            vmFolderChecked: (folder) =>
              Effect.sync(() => {
                const said = options.vmFolderSays?.[folder];

                return said === undefined ? Result.succeed(undefined) : Result.fail(said);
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

    const moveVmFiles = (folder: string | null, deleteOld: boolean) =>
      composer.acts.HOSTS_THIS_MAC_VM_FOLDER_SET({ folder, deleteOld });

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
      moveVmFiles,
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

const recorded = (record: HostDevice) =>
  Effect.gen(function* () {
    const stateRoot = yield* freshState;
    yield* writeHostDevice(stateRoot, record);

    return stateRoot;
  });

const STANDING = { deviceId: KEPT_ID, deviceSecret: OLD_SECRET, serviceOrigin: SERVICE } as const;

const ANOTHER_ACCOUNTS = { failure: "not-found", anotherAccount: true } as const;

it.effect(
  "moving VM files restarts this Mac's host on the chosen folder and deletes only the old VM files, where a folder macOS can't hold them, or another name for the same folder, changes nothing, and one inside the old says its files were kept",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const stateRoot = yield* recorded(STANDING);
        const drive = join(dirname(stateRoot), "drive");
        const stick = join(dirname(stateRoot), "stick");
        const oldDisk = join(stateRoot, "smolvm", "machines", "vms", "agent-a", "storage.raw");
        yield* fileSystem.makeDirectory(drive);
        yield* fileSystem.makeDirectory(stick);
        yield* fileSystem.makeDirectory(dirname(oldDisk), { recursive: true });
        yield* fileSystem.writeFileString(oldDisk, "disk");

        const mac = yield* thisMac(stateRoot, {
          listed: [KEPT_ID],
          status: THIS_MAC_AGENT_STATUS.ENABLED,
          vmFolderSays: { [stick]: "volume exfat" },
        });

        yield* until(() => mac.held() !== undefined);
        yield* nudged(Duration.seconds(1));

        expect(yield* mac.moveVmFiles(stick, true)).toEqual({
          failure: "unanswered",
          refused: { reason: "volume", volume: "exfat" },
        });
        expect(mac.asked).toEqual([]);
        expect(yield* chosenVmFolderRead(stateRoot)).toBeUndefined();

        expect(yield* mac.moveVmFiles(drive, true)).toEqual({ done: true });
        yield* until(() => mac.asked.includes("register"));

        expect(mac.asked).toEqual(["unregister", "stop-vms", "unregister smolvm", "register"]);
        expect(yield* chosenVmFolderRead(stateRoot)).toBe(drive);
        expect(yield* fileSystem.exists(oldDisk)).toBe(false);
        expect(yield* fileSystem.exists(drive)).toBe(true);
        expect(mac.held()?.vmFiles).toEqual({ folder: drive, chosen: true });

        const kept = join(drive, basename(stateRoot), "notes.txt");

        const driveDisk = join(
          drive,
          basename(stateRoot),
          "machines",
          "vms",
          "agent-a",
          "storage.raw",
        );

        const alias = join(dirname(stateRoot), "alias");

        yield* fileSystem.makeDirectory(dirname(driveDisk), { recursive: true });
        yield* fileSystem.writeFileString(driveDisk, "disk");
        yield* fileSystem.writeFileString(kept, "the member's own");
        yield* fileSystem.symlink(drive, alias);

        expect(yield* mac.moveVmFiles(alias, true)).toEqual({ done: true });
        expect(yield* chosenVmFolderRead(stateRoot)).toBe(alias);
        expect(yield* fileSystem.exists(driveDisk)).toBe(true);

        expect(yield* mac.moveVmFiles(null, true)).toEqual({ done: true });
        expect(yield* chosenVmFolderRead(stateRoot)).toBeUndefined();
        expect(yield* fileSystem.exists(driveDisk)).toBe(false);
        expect(yield* fileSystem.readFileString(kept)).toBe("the member's own");

        const inner = join(stateRoot, "smolvm", "inner");

        yield* fileSystem.makeDirectory(inner);
        yield* fileSystem.makeDirectory(dirname(oldDisk), { recursive: true });
        yield* fileSystem.writeFileString(oldDisk, "disk");

        expect(yield* mac.moveVmFiles(inner, true)).toEqual({
          done: true,
          oldLeft: "the old folder holds the new one, so its files were kept",
        });
        expect(yield* fileSystem.exists(oldDisk)).toBe(true);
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

        assert.deepEqual(mac.asked, ["presence", "unregister", "stop-vms", "unregister smolvm"]);
        assert.deepEqual(Option.getOrUndefined(yield* readHostDevice(stateRoot)), STANDING);
      }).pipe(Effect.provide(FILES)),
    ),
);

it.effect(
  "signing out of an account whose host the service says was removed deletes its VMs and removes the host, where any other answer only drains it",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const signedOut = (presence: () => Response, settled: string) =>
          Effect.gen(function* () {
            const stateRoot = yield* recorded(STANDING);

            const mac = yield* thisMac(stateRoot, {
              listed: [KEPT_ID],
              status: THIS_MAC_AGENT_STATUS.ENABLED,
              presence,
            });

            yield* until(() => mac.held() !== undefined);
            yield* nudged(Duration.seconds(1));
            yield* mac.signOut;
            yield* until(() => mac.reported.includes(settled));

            return { asked: mac.asked, record: yield* readHostDevice(stateRoot) };
          });

        const removed = yield* signedOut(
          () => Response.json(HOST_REMOVED, { status: 401 }),
          "this Mac's host was removed, as the service refused it",
        );

        const refused = yield* signedOut(
          () => Response.json({ error: "invalid-token" }, { status: 401 }),
          "this Mac's host was stopped, since its account signed out",
        );

        assert.deepEqual(removed.asked, [
          "presence",
          "unregister",
          "delete-vms",
          "unregister smolvm",
        ]);
        assert.equal(Option.isNone(removed.record), true);
        assert.deepEqual(refused.asked, [
          "presence",
          "unregister",
          "stop-vms",
          "unregister smolvm",
        ]);
        assert.deepEqual(Option.getOrUndefined(refused.record), STANDING);
      }).pipe(Effect.provide(FILES)),
    ),
);

it.effect(
  "turning the host off deletes its VMs before smolVM is unregistered and its state goes",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const stateRoot = yield* recorded(STANDING);

        const mac = yield* thisMac(stateRoot, {
          listed: [KEPT_ID],
          status: THIS_MAC_AGENT_STATUS.ENABLED,
        });

        yield* until(() => mac.held() !== undefined);
        yield* mac.turn(false);

        assert.deepEqual(mac.asked, ["unregister", "delete-vms", "unregister smolvm", "leave"]);
        assert.equal(Option.isNone(yield* readHostDevice(stateRoot)), true);
      }).pipe(Effect.provide(FILES)),
    ),
);

const vmDisk = (stateRoot: string) => join(stateRoot, "smolvm", "machines", "agent-a", "disk");

const withVm = (record: HostDevice) =>
  Effect.gen(function* () {
    const stateRoot = yield* recorded(record);
    const fileSystem = yield* FileSystem.FileSystem;
    yield* fileSystem.makeDirectory(dirname(vmDisk(stateRoot)), { recursive: true });
    yield* fileSystem.writeFileString(vmDisk(stateRoot), "");

    return stateRoot;
  });

it.effect(
  "turning the host off keeping its agents stops its VMs and keeps the state they live in, its record gone and the service not told it left",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const stateRoot = yield* withVm(STANDING);

        const mac = yield* thisMac(stateRoot, {
          listed: [KEPT_ID],
          status: THIS_MAC_AGENT_STATUS.ENABLED,
          vmsStillListed: true,
        });

        yield* until(() => mac.held() !== undefined);

        assert.deepEqual(yield* mac.turn(false, false), { done: true });
        assert.deepEqual(mac.asked, ["unregister", "stop-vms", "check-vms", "unregister smolvm"]);
        assert.equal(Option.isNone(yield* readHostDevice(stateRoot)), true);
        assert.equal(yield* (yield* FileSystem.FileSystem).exists(vmDisk(stateRoot)), true);
      }).pipe(Effect.provide(FILES)),
    ),
);

it.effect("turning the host off keeping its agents removes its state once smolVM lists no VM", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const stateRoot = yield* recorded(STANDING);

      const mac = yield* thisMac(stateRoot, {
        listed: [KEPT_ID],
        status: THIS_MAC_AGENT_STATUS.ENABLED,
      });

      yield* until(() => mac.held() !== undefined);
      yield* mac.turn(false, false);

      assert.equal(yield* (yield* FileSystem.FileSystem).exists(stateRoot), false);
    }).pipe(Effect.provide(FILES)),
  ),
);

it.effect("turning the host off keeps its state while smolVM still lists a VM", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const stateRoot = yield* withVm(STANDING);

      const mac = yield* thisMac(stateRoot, {
        listed: [KEPT_ID],
        status: THIS_MAC_AGENT_STATUS.ENABLED,
        vmsStillListed: true,
      });

      yield* until(() => mac.held() !== undefined);
      yield* mac.turn(false);

      assert.deepEqual(mac.asked, ["unregister", "delete-vms", "unregister smolvm", "leave"]);
      assert.equal(Option.isNone(yield* readHostDevice(stateRoot)), true);
      assert.equal(yield* (yield* FileSystem.FileSystem).exists(vmDisk(stateRoot)), true);
    }).pipe(Effect.provide(FILES)),
  ),
);

it.effect(
  "turning the host off keeping its agents, then on again, enrolls a fresh device the service folds the kept one into",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const stateRoot = yield* withVm(STANDING);

        const mac = yield* thisMac(stateRoot, {
          listed: [KEPT_ID],
          status: THIS_MAC_AGENT_STATUS.ENABLED,
          vmsStillListed: true,
        });

        yield* until(() => mac.held() !== undefined);
        yield* mac.turn(false, false);
        yield* nudged(Duration.seconds(1));

        assert.equal(mac.asked.includes("register"), false, "turned off stays off");

        assert.deepEqual(yield* mac.turn(true), { done: true });
        assert.deepEqual(
          mac.enrolled.map((enroll) => enroll.deviceId),
          [MINTED_ID],
        );
        assert.equal(mac.asked.includes("leave"), false);
        assert.equal(yield* (yield* FileSystem.FileSystem).exists(vmDisk(stateRoot)), true);
      }).pipe(Effect.provide(FILES)),
    ),
);

it.effect("removing the host with its agents tells the service it left and deletes its VMs", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const stateRoot = yield* withVm(STANDING);

      const mac = yield* thisMac(stateRoot, {
        listed: [KEPT_ID],
        status: THIS_MAC_AGENT_STATUS.ENABLED,
      });

      yield* until(() => mac.held() !== undefined);

      assert.deepEqual(yield* mac.turn(false, true), { done: true });
      assert.deepEqual(mac.asked, ["unregister", "delete-vms", "unregister smolvm", "leave"]);
      assert.equal(yield* (yield* FileSystem.FileSystem).exists(stateRoot), false);
    }).pipe(Effect.provide(FILES)),
  ),
);

it.effect(
  "removing a host already turned off deletes the VMs it kept, though it keeps its agents' folders",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const stateRoot = yield* freshState;
        const fileSystem = yield* FileSystem.FileSystem;
        yield* fileSystem.makeDirectory(dirname(vmDisk(stateRoot)), { recursive: true });
        yield* fileSystem.writeFileString(vmDisk(stateRoot), "");

        const mac = yield* thisMac(stateRoot);

        yield* until(() => mac.held() !== undefined);

        assert.deepEqual(yield* mac.turn(false, false), { done: true });
        assert.deepEqual(mac.asked, ["unregister", "delete-vms", "unregister smolvm"]);
        assert.equal(yield* fileSystem.exists(stateRoot), false);
      }).pipe(Effect.provide(FILES)),
    ),
);

it.effect("a corrupt record reads as no host, so turning on enrolls a fresh device", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const stateRoot = yield* freshState;
      yield* (yield* FileSystem.FileSystem).writeFileString(join(stateRoot, "device.json"), "{");

      const mac = yield* thisMac(stateRoot, { listed: [KEPT_ID] });

      yield* until(() => mac.held() !== undefined);
      assert.equal(mac.held()?.enrolled, false);

      assert.deepEqual(yield* mac.turn(true), { done: true });
      assert.deepEqual(
        mac.enrolled.map((enroll) => enroll.deviceId),
        [MINTED_ID],
      );
      assert.equal(Option.getOrUndefined(yield* readHostDevice(stateRoot))?.deviceId, MINTED_ID);
    }).pipe(Effect.provide(FILES)),
  ),
);

it.effect("a host the service refused deletes its VMs, though it keeps its agents' folders", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const stateRoot = yield* withVm({ ...STANDING, refused: true });

      const mac = yield* thisMac(stateRoot, { status: THIS_MAC_AGENT_STATUS.ENABLED });

      yield* until(() => mac.reported.some((line) => line.endsWith("as the service refused it")));

      assert.deepEqual(mac.asked, ["unregister", "delete-vms", "unregister smolvm"]);
      assert.equal(yield* (yield* FileSystem.FileSystem).exists(stateRoot), false);
    }).pipe(Effect.provide(FILES)),
  ),
);

it.effect("keeping the agents of a host the service already refused still deletes its VMs", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const stateRoot = yield* withVm({ ...STANDING, refused: true });
      const mac = yield* thisMac(stateRoot, { status: THIS_MAC_AGENT_STATUS.ENABLED });

      yield* mac.turn(false, false);

      assert.equal(mac.asked.includes("delete-vms"), true);
      assert.equal(mac.asked.includes("stop-vms"), false);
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

it.effect(
  "turning the host on from outside Applications is refused before anything is enrolled or registered",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const stateRoot = yield* freshState;
        const mac = yield* thisMac(stateRoot, { outsideApplications: true });
        yield* until(() => mac.held() !== undefined);

        assert.deepEqual(yield* mac.turn(true), {
          failure: "unanswered",
          outsideApplications: { appName: "Vespin Preview" },
        });
        yield* nudged(Duration.seconds(10));

        assert.deepEqual(mac.asked, []);
        assert.equal(Option.isNone(yield* readHostDevice(stateRoot)), true);
      }).pipe(Effect.provide(FILES)),
    ),
);

it.effect(
  "an agent from an older version is not registered again while the app runs outside Applications",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const stateRoot = yield* recorded(STANDING);

        const mac = yield* thisMac(stateRoot, {
          listed: [KEPT_ID],
          status: THIS_MAC_AGENT_STATUS.ENABLED,
          registeredHere: false,
          outsideApplications: true,
        });

        yield* until(() => mac.attributed.length > 0);
        yield* nudged(Duration.seconds(10));

        assert.deepEqual(mac.asked, ["unregister"]);
        assert.equal(mac.attributed[0]?.reason, "outside Applications");
      }).pipe(Effect.provide(FILES)),
    ),
);
