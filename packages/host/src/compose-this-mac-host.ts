import { HostedDeviceAgentClient, OWN_ENROLL_FAILURE } from "@repo/features";
import type {
  ThisMacHostSetAnswerView,
  ThisMacVmFolderChooseAnswerView,
  ThisMacVmFolderSetAnswerView,
  VmFolderRefused,
} from "@repo/features/agent-view";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { HOST_RELEASE } from "@repo/features/host-release";
import { HOST_WIRE } from "@repo/features/host-wire";
import { carried, GATEWAY_EVENT } from "@repo/gateway";
import type { KeepAwake } from "@repo/settings";
import { cappedExponential } from "@repo/wire/effect";
import {
  Cause,
  Duration,
  Effect,
  Exit,
  MutableRef,
  Option,
  type Path,
  PubSub,
  Result,
  type Scope,
  Semaphore,
  Stream,
} from "effect";
import type * as FileSystem from "effect/FileSystem";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import type { ChildProcessSpawner } from "effect/process";
import {
  type AppThisMacHost,
  type AppThisMacHosts,
  type AppThisMacVmFiles,
  NO_KEYS_HELD,
} from "./app-state.js";
import type { AccountComposer } from "./compose-account.js";
import type { Composer } from "./composer.js";
import type { AGENT_ACTS } from "./contract/index.js";
import {
  appHostCommandLinked,
  COMMAND_LINK_OUTCOME,
  HOST_VMS_COMMAND,
  type HostVmsCommand,
} from "./daemon/app-host-command.js";
import { HOST_LEAVE_OUTCOME } from "./daemon/host-leave.js";
import { hostServiceStanding } from "./daemon/host-standing.js";
import { uninstallBundledHost } from "./daemon/host-uninstall.js";
import { keepsQuitting, type LaunchdJob, lastRunFailure } from "./daemon/launchd-job.js";
import { Reporter, THIS_MAC_AGENT_STATUS, ThisMacHost } from "./effect/seams.js";
import type { HostActTable } from "./host-acts.js";
import type { HOST_PLATFORM_CONCERN, PlatformConcernMethods } from "./host-concerns.js";
import {
  type HostDevice,
  hostDeviceMoves,
  markHostDeviceRefused,
  readHostDevice,
  removeHostDevice,
  writeHostDevice,
} from "./host-device-record.js";
import type { HostKernel } from "./host-kernel.js";
import { handKeepAwake } from "./keep-awake-record.js";
import { ownedAgents, ownedAgentsMoves } from "./local-agent-state.js";
import type { RunMode } from "./run-mode.js";
import { vmFolderRefusedOf } from "./this-mac-vm-folder.js";

const SETTLE = Duration.millis(200);

const APPROVAL_READ_EVERY = Duration.seconds(3);

const VM_FOLDER_READ_EVERY = Duration.seconds(30);

const QUIT_READ_EVERY = Duration.minutes(5);

const RETRY_AFTER = {
  FIRST: Duration.seconds(10),
  LONGEST: Duration.hours(1),
} as const;

const RETRY = cappedExponential(RETRY_AFTER.FIRST, RETRY_AFTER.LONGEST);

function failedWords(cause: Cause.Cause<unknown>): string {
  const failure = Cause.squash(cause);

  return failure instanceof Error ? failure.message : String(failure);
}

interface FailedStep {
  readonly step: string;
  readonly reason?: string;
  readonly printed?: string;
}

type Kept = { readonly userId: string; readonly turns: number } | typeof SIGNED_OUT | undefined;

const SIGNED_OUT = { userId: undefined, turns: 0 } as const;

const sameKept = (one: Kept, other: Kept) =>
  one?.userId === other?.userId && one?.turns === other?.turns;

const sameVmFiles = (one: AppThisMacVmFiles | undefined, other: AppThisMacVmFiles | undefined) =>
  one?.folder === other?.folder &&
  one?.chosen === other?.chosen &&
  JSON.stringify(one?.refused) === JSON.stringify(other?.refused);

const sameThisMac = (one: AppThisMacHost, other: AppThisMacHost) =>
  one.deviceId === other.deviceId &&
  one.machineId === other.machineId &&
  one.enrolled === other.enrolled &&
  one.agentFolders === other.agentFolders &&
  one.needsApproval === other.needsApproval &&
  one.setupFailed === other.setupFailed &&
  one.wontStart === other.wontStart &&
  sameVmFiles(one.vmFiles, other.vmFiles);

const DONE = { done: true } as const satisfies ThisMacHostSetAnswerView;

const UNDONE = {
  failure: AGENT_CALL_FAILURE.UNANSWERED,
} as const satisfies ThisMacHostSetAnswerView;

const ANOTHER_ACCOUNTS = {
  failure: AGENT_CALL_FAILURE.NOT_FOUND,
  anotherAccount: true,
} as const satisfies ThisMacHostSetAnswerView;

export interface ThisMacHostDependencies {
  kernel: Pick<HostKernel, "hostedServiceBaseUrl" | "createId" | "emit"> & {
    runMode: Pick<RunMode, "sendsNetwork">;
  };
  account: Pick<AccountComposer, "capabilitiesActive">;
  accountId: () => string | undefined;
  keepAwake: Effect.Effect<KeepAwake>;
  settingsTold: Effect.Effect<Stream.Stream<void>, never, Scope.Scope>;
  deviceIdFor?: (userId: string) => Effect.Effect<string>;
  hostListed: (
    deviceId: string,
  ) => Effect.Effect<Option.Option<boolean>, never, HttpClient.HttpClient>;
  client: Pick<HostedDeviceAgentClient, "enrollOwn">;
}

type ThisMacHostServices =
  | Reporter
  | ThisMacHost
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | HttpClient.HttpClient;

export type ThisMacHostAct =
  | "HOSTS_THIS_MAC_SET"
  | "HOSTS_THIS_MAC_VM_FOLDER_CHOOSE"
  | "HOSTS_THIS_MAC_VM_FOLDER_SET";

type ThisMacHostActs = Pick<typeof AGENT_ACTS, ThisMacHostAct>;

export interface ThisMacHostComposer extends Composer {
  readonly acts: HostActTable<ThisMacHostActs>;
}

export function composeThisMacHost(
  dependencies: ThisMacHostDependencies,
): Effect.Effect<ThisMacHostComposer, never, ThisMacHostServices> {
  return Effect.gen(function* () {
    const { report } = yield* Reporter;

    const reportFailed = (failed: FailedStep, attempt?: number) => {
      const ending = attempt === undefined ? "" : ", so it is tried again";
      const line = `this Mac's host: could not ${failed.step}${ending}`;

      report(failed.printed === undefined ? line : `${line}: ${failed.printed}`, {
        ...(failed.reason === undefined ? undefined : { reason: failed.reason }),
        ...(attempt === undefined ? undefined : { attempt }),
      });
    };

    const host = yield* ThisMacHost;
    const services = yield* Effect.context<ThisMacHostServices>();
    const { kernel, account, client } = dependencies;
    const serviceOrigin = new URL(kernel.hostedServiceBaseUrl).origin;

    const ownService = (record: HostDevice) =>
      URL.canParse(record.serviceOrigin) && new URL(record.serviceOrigin).origin === serviceOrigin;

    const ownServiceRecord = Effect.map(readHostDevice(host.stateRoot), Option.filter(ownService));

    const machineId = yield* Effect.cached(
      Effect.map(host.machine, (machine) => machine.machineId),
    );

    const keepFailed = MutableRef.make(false);

    const quitting = MutableRef.make(false);

    const starting = MutableRef.make(false);

    const vmFolderRefused = (folder: string) =>
      Effect.map(host.vmFolderChecked(folder), (done) =>
        Result.isFailure(done) ? vmFolderRefusedOf(done.failure) : undefined,
      );

    const vmFilesRead = Effect.gen(function* () {
      if (!host.runsHost || !host.registers) return undefined;
      const read = yield* Effect.option(host.vmFiles);

      if (Option.isNone(read)) return undefined;
      const kept = read.value;

      if (!kept.chosen) return { folder: kept.folder, chosen: false };
      const refused = yield* vmFolderRefused(kept.folder);

      return { ...kept, ...(refused === undefined ? undefined : { refused }) };
    });

    const read = Effect.map(
      Effect.all([
        ownServiceRecord,
        machineId,
        ownedAgents(host.stateRoot),
        host.status,
        vmFilesRead,
      ]),
      ([record, id, folders, status, vmFiles]): AppThisMacHost => ({
        ...(Option.isSome(record) ? { deviceId: record.value.deviceId } : undefined),
        ...(id === undefined ? undefined : { machineId: id }),
        enrolled: Option.isSome(record) && record.value.refused !== true,
        agentFolders: folders.length,
        needsApproval: status === THIS_MAC_AGENT_STATUS.REQUIRES_APPROVAL,
        setupFailed: MutableRef.get(keepFailed),
        wontStart: MutableRef.get(quitting),
        ...(vmFiles === undefined ? undefined : { vmFiles }),
      }),
    );

    let told: { readonly userId: string | undefined; readonly thisMac: AppThisMacHost } | undefined;

    const tellThisMac = Effect.gen(function* () {
      const userId = dependencies.accountId();
      const thisMac = yield* read;

      if (told !== undefined && told.userId === userId && sameThisMac(told.thisMac, thisMac))
        return;
      told = { userId, thisMac };

      const held: AppThisMacHosts =
        userId === undefined ? NO_KEYS_HELD : { [userId]: { rows: thisMac } };

      kernel.emit(GATEWAY_EVENT.THIS_MAC_HOST_CHANGED, carried(held));
    });

    const ownedHere = MutableRef.make<string | undefined>(undefined);

    const accountOwns = (record: HostDevice) =>
      Effect.flatMap(dependencies.hostListed(record.deviceId), (listed) => {
        if (Option.isNone(listed))
          return Effect.fail<FailedStep>({ step: "read the account's hosts" });
        MutableRef.set(ownedHere, listed.value ? record.deviceId : undefined);

        return Effect.succeed(listed.value);
      });

    const enrolled = (kept: Option.Option<string>, version: string) =>
      Effect.gen(function* () {
        const userId = dependencies.accountId();

        const deviceId = Option.isSome(kept)
          ? kept.value
          : dependencies.deviceIdFor === undefined || userId === undefined
            ? kernel.createId()
            : yield* dependencies.deviceIdFor(userId);

        const outcome = yield* client
          .enrollOwn(deviceId, yield* host.machine)
          .pipe(
            Effect.updateService(
              HttpClient.HttpClient,
              HttpClient.mapRequest(HttpClientRequest.setHeader(HOST_WIRE.VERSION_HEADER, version)),
            ),
          );

        if ("failure" in outcome) {
          if (outcome.failure === OWN_ENROLL_FAILURE.NOT_FOUND) return false;

          return yield* Effect.fail<FailedStep>({ step: "enroll it" });
        }

        yield* writeHostDevice(host.stateRoot, {
          deviceId,
          deviceSecret: outcome.deviceSecret,
          serviceOrigin,
        }).pipe(Effect.mapError((): FailedStep => ({ step: "save its record" })));
        report("this Mac's host was enrolled");
        yield* tellThisMac;

        return true;
      }).pipe(Effect.uninterruptible);

    const commandLinked = appHostCommandLinked({ home: host.home, launcher: host.launcher }).pipe(
      Effect.flatMap((outcome) =>
        outcome === COMMAND_LINK_OUTCOME.LINKED
          ? Effect.sync(() => report("vespin-host now runs this Mac's host"))
          : Effect.void,
      ),
      Effect.catch((failure) =>
        Effect.sync(() =>
          report(`this Mac's host: could not link vespin-host: ${failure.message}`),
        ),
      ),
    );

    const registered = Effect.gen(function* () {
      if (!(yield* host.inApplications)) {
        return yield* Effect.fail<FailedStep>({
          step: "register it",
          reason: "outside Applications",
        });
      }

      const done = yield* host.register;

      if (Result.isFailure(done))
        return yield* Effect.fail<FailedStep>({ step: "register it", reason: done.failure });
      report("this Mac's host was registered");
      yield* commandLinked;
      yield* tellThisMac;
    });

    const unregistered = Effect.gen(function* () {
      const done = yield* host.unregister;

      if (Result.isFailure(done))
        return yield* Effect.fail<FailedStep>({ step: "unregister it", reason: done.failure });
    });

    const serveGone = Effect.flatMap(host.serveUnregistered, (done) =>
      Result.isFailure(done)
        ? Effect.sync(() => report(`this Mac's host: smolVM was not unregistered: ${done.failure}`))
        : Effect.void,
    );

    const vmsRanReported = (command: HostVmsCommand) =>
      Effect.flatMap(host.vmsRan(command), (done) =>
        Result.isFailure(done)
          ? Effect.sync(() => {
              report(`this Mac's host: ${command} failed: ${done.failure}`);

              return false;
            })
          : Effect.succeed(true),
      );

    const vmsReleased = (command: HostVmsCommand) =>
      vmsRanReported(command).pipe(Effect.ensuring(serveGone));

    const noneListed = Effect.map(host.vmsRan(HOST_VMS_COMMAND.CHECK), Result.isSuccess);

    const vmsGoneAfter = (command: HostVmsCommand) =>
      Effect.flatMap(vmsRanReported(command), (released) =>
        command === HOST_VMS_COMMAND.DELETE ? Effect.succeed(released) : noneListed,
      ).pipe(Effect.ensuring(serveGone));

    const uninstalled = (removeAgentFolders: boolean) =>
      Effect.gen(function* () {
        const done = yield* host.uninstall(!removeAgentFolders);

        if (Result.isFailure(done)) return yield* Effect.fail(new Error(done.failure));
        yield* removeHostDevice(host.stateRoot);

        return Option.some(HOST_LEAVE_OUTCOME.LEFT);
      });

    const removed = (removeAgentFolders: boolean, removesDevice: boolean) =>
      host.registers
        ? Effect.andThen(
            unregistered,
            vmsGoneAfter(removesDevice ? HOST_VMS_COMMAND.DELETE : HOST_VMS_COMMAND.STOP),
          ).pipe(
            Effect.flatMap((vmsGone) =>
              Effect.exit(
                uninstallBundledHost({
                  stateRoot: host.stateRoot,
                  home: host.home,
                  version: HOST_RELEASE?.VERSION ?? "0.0.0",
                  removeAgentFolders,
                  vmsGone,
                  leaves: removesDevice,
                }),
              ),
            ),
          )
        : Effect.exit(uninstalled(removeAgentFolders));

    const removedRefused = Effect.gen(function* () {
      const exit = yield* removed(false, true);

      if (Exit.isFailure(exit)) {
        return yield* Effect.fail<FailedStep>({
          step: "remove it",
          printed: failedWords(exit.cause),
        });
      }

      report("this Mac's host was removed, as the service refused it");
    });

    const removedSaid = (record: HostDevice) =>
      Effect.gen(function* () {
        const standing = yield* hostServiceStanding({
          serviceOrigin: record.serviceOrigin,
          version: HOST_RELEASE?.VERSION ?? "0.0.0",
          report: () => undefined,
        });

        const device = new HostedDeviceAgentClient({
          serviceBaseUrl: record.serviceOrigin,
          credential: { authorization: () => Effect.succeed(`Bearer ${record.deviceSecret}`) },
        });

        yield* device
          .beat(record.deviceId)
          .pipe(Effect.updateService(HttpClient.HttpClient, standing.client));

        return yield* standing.removed;
      });

    const oneAtATime = (yield* Semaphore.make(1)).withPermits(1);

    const standing = Effect.gen(function* () {
      const record = yield* ownServiceRecord;

      if (Option.isNone(record)) return Option.none<HostDevice>();

      if (record.value.refused === true) {
        yield* removedRefused;

        return Option.none<HostDevice>();
      }

      return (yield* accountOwns(record.value)) ? record : Option.none<HostDevice>();
    });

    const installed = Effect.gen(function* () {
      const script = yield* HttpClient.get(
        new URL(HOST_WIRE.INSTALL_SCRIPT_PATH, serviceOrigin).href,
      ).pipe(
        Effect.flatMap(HttpClientResponse.filterStatusOk),
        Effect.flatMap((response) => response.text),
        Effect.mapError((): FailedStep => ({ step: "read its install script" })),
      );

      const ran = yield* host.install(script);

      if (Result.isFailure(ran))
        return yield* Effect.fail<FailedStep>({ step: "install it", printed: ran.failure });
      report("this Mac's host was installed and started");
    });

    const keepRunning = oneAtATime(
      Effect.gen(function* () {
        MutableRef.set(starting, false);

        if (HOST_RELEASE === undefined || !host.runsHost) return;

        if (Option.isNone(yield* standing)) return;
        MutableRef.set(starting, true);

        if (!host.registers) {
          if (!(yield* host.loaded)) yield* installed;

          return;
        }

        const status = yield* host.status;

        if (status === THIS_MAC_AGENT_STATUS.REQUIRES_APPROVAL) return;

        if (status === THIS_MAC_AGENT_STATUS.ENABLED) {
          if (yield* host.registeredHere) return;
          yield* unregistered;
        }

        yield* registered;
      }),
    );

    const turns = MutableRef.make(0);

    const turned = yield* PubSub.sliding<void>(1);

    const turnedOn = oneAtATime(
      Effect.gen(function* () {
        if (HOST_RELEASE === undefined || !host.runsHost) return UNDONE;

        if (host.registers && !(yield* host.inApplications)) {
          return { ...UNDONE, outsideApplications: { appName: host.appName } };
        }

        const record = yield* readHostDevice(host.stateRoot);

        if (Option.isSome(record) && !ownService(record.value)) return UNDONE;

        if (Option.isSome(record) && record.value.refused !== true) {
          return (yield* accountOwns(record.value)) ? DONE : ANOTHER_ACCOUNTS;
        }

        const deviceId = Option.map(record, (kept) => kept.deviceId);

        if (!(yield* enrolled(deviceId, HOST_RELEASE.VERSION))) return UNDONE;
        MutableRef.update(turns, (count) => count + 1);

        return DONE;
      }),
    ).pipe(
      Effect.catch((failed) =>
        Effect.sync(() => {
          reportFailed(failed);

          return UNDONE;
        }),
      ),
    );

    const turnedOff = (deleteFolders: boolean) =>
      oneAtATime(
        Effect.gen(function* () {
          if (!host.runsHost) return UNDONE;
          const device = yield* readHostDevice(host.stateRoot);

          if (Option.isSome(device) && !ownService(device.value)) return UNDONE;
          const record = Option.filter(device, (kept) => kept.refused !== true);

          if (Option.isSome(record) && !(yield* accountOwns(record.value))) return ANOTHER_ACCOUNTS;
          const refused = Option.exists(device, (kept) => kept.refused === true);

          const exit = yield* removed(
            deleteFolders,
            deleteFolders || refused || Option.isNone(device),
          );

          if (Exit.isSuccess(exit)) {
            report("this Mac's host was removed");

            return Option.contains(exit.value, HOST_LEAVE_OUTCOME.UNANSWERED)
              ? { ...DONE, stillListed: true as const }
              : DONE;
          }

          const words = failedWords(exit.cause);

          if (Option.isSome(yield* readHostDevice(host.stateRoot))) {
            report(`this Mac's host could not be removed: ${words}`);

            return UNDONE;
          }

          report(`this Mac's host was removed, but an agent's folder was not: ${words}`);

          return { ...DONE, folderLeft: words };
        }),
      ).pipe(
        Effect.catch((failed) =>
          Effect.sync(() => {
            reportFailed(failed);

            return UNDONE;
          }),
        ),
      );

    const vmFolderChosen = Effect.gen(function* () {
      if (!host.runsHost || !host.registers) return UNDONE;
      const folder = yield* host.vmFolderAsked;

      if (folder === undefined) return { canceled: true } as const;
      const refused = yield* vmFolderRefused(folder);

      return refused === undefined ? { folder } : { folder, refused };
    });

    const vmFolderSet = (folder: string | null, deleteOld: boolean) =>
      oneAtATime(
        Effect.gen(function* () {
          if (!host.runsHost || !host.registers) return UNDONE;

          if (folder !== null) {
            const refused: VmFolderRefused | undefined = yield* vmFolderRefused(folder);

            if (refused !== undefined) return { ...UNDONE, refused };
          }

          const before = yield* host.vmFiles.pipe(
            Effect.mapError(
              (failure): FailedStep => ({
                step: "read the folder for VM files",
                reason: failure.message,
              }),
            ),
          );

          if (before.chosen ? before.folder === folder : folder === null) return DONE;
          const device = yield* readHostDevice(host.stateRoot);

          if (Option.isSome(device) && !ownService(device.value)) return UNDONE;
          const record = Option.filter(device, (kept) => kept.refused !== true);

          if (Option.isSome(record) && !(yield* accountOwns(record.value))) return UNDONE;

          const moved = yield* Effect.gen(function* () {
            const status = yield* host.status;

            if (
              status === THIS_MAC_AGENT_STATUS.ENABLED ||
              status === THIS_MAC_AGENT_STATUS.REQUIRES_APPROVAL
            ) {
              yield* unregistered;
            }

            const vmsStopped = yield* vmsRanReported(HOST_VMS_COMMAND.STOP);
            const serve = yield* host.serveUnregistered;

            if (Result.isFailure(serve)) {
              return yield* Effect.fail<FailedStep>({
                step: "stop this Mac's VM service",
                reason: serve.failure,
              });
            }

            return yield* host.vmFilesMoved({
              folder: folder ?? undefined,
              deleteOld,
              vmsStopped,
            });
          }).pipe(
            Effect.ensuring(Effect.sync(() => MutableRef.update(turns, (count) => count + 1))),
          );

          if (Result.isFailure(moved)) {
            return yield* Effect.fail<FailedStep>({
              step: "save the folder for VM files",
              reason: moved.failure,
            });
          }

          const oldLeft = moved.success;
          report("this Mac's VM files moved");

          return oldLeft === undefined ? DONE : { ...DONE, oldLeft };
        }),
      ).pipe(
        Effect.catch((failed) =>
          Effect.sync(() => {
            reportFailed(failed);

            return UNDONE;
          }),
        ),
      );

    const stoppedSignedOut = oneAtATime(
      Effect.gen(function* () {
        const owned = MutableRef.get(ownedHere);

        if (!host.runsHost || !host.registers || owned === undefined) return;
        const record = yield* ownServiceRecord;

        if (Option.isNone(record) || record.value.refused === true) return;

        if (record.value.deviceId !== owned) return;
        const status = yield* host.status;

        if (status === THIS_MAC_AGENT_STATUS.NOT_REGISTERED) return;

        if (status === THIS_MAC_AGENT_STATUS.NOT_FOUND) return;

        if (yield* removedSaid(record.value)) {
          yield* markHostDeviceRefused(host.stateRoot, record.value.deviceSecret).pipe(
            Effect.mapError((): FailedStep => ({ step: "save its record" })),
          );
          yield* removedRefused;
          MutableRef.set(ownedHere, undefined);

          return;
        }

        yield* unregistered;
        yield* vmsReleased(HOST_VMS_COMMAND.STOP);
        MutableRef.set(ownedHere, undefined);
        report("this Mac's host was stopped, since its account signed out");
      }),
    );

    const keptNow: Effect.Effect<Kept> = Effect.sync((): Kept => {
      if (!kernel.runMode.sendsNetwork) return undefined;
      const userId = dependencies.accountId();

      if (userId === undefined) return SIGNED_OUT;

      if (!account.capabilitiesActive()) return undefined;

      return { userId, turns: MutableRef.get(turns) };
    });

    const keep = (kept: Kept) =>
      kept === undefined
        ? Effect.void
        : Effect.suspend(() => {
            const tries = MutableRef.make(0);

            return (kept.userId === undefined ? stoppedSignedOut : keepRunning).pipe(
              Effect.tapError((failed) =>
                Effect.andThen(
                  Effect.sync(() => {
                    reportFailed(failed, MutableRef.incrementAndGet(tries));
                    MutableRef.set(
                      keepFailed,
                      kept.userId !== undefined && MutableRef.get(starting),
                    );
                  }),
                  tellThisMac,
                ),
              ),
              Effect.retry(RETRY),
              Effect.andThen(Effect.sync(() => MutableRef.set(keepFailed, false))),
              Effect.andThen(tellThisMac),
              Effect.catchDefect(() =>
                Effect.sync(() => report("this Mac's host could not be kept as asked")),
              ),
            );
          });

    const keepAwakeHanded = Effect.flatMap(dependencies.keepAwake, (choice) =>
      Effect.ignore(handKeepAwake(host.stateRoot, choice)),
    );

    const quitsWatched = Effect.gen(function* () {
      let before: LaunchdJob | undefined;

      yield* Stream.tick(QUIT_READ_EVERY).pipe(
        Stream.mapEffect(() => host.job),
        Stream.runForEach((job) =>
          Effect.gen(function* () {
            const now = Option.getOrUndefined(job);
            const next = before !== undefined && now !== undefined && keepsQuitting(before, now);
            before = now;

            if (next === MutableRef.get(quitting)) return;
            MutableRef.set(quitting, next);

            const failure = now === undefined ? undefined : lastRunFailure(now);

            if (next && failure !== undefined) {
              report("this Mac's host keeps quitting as launchd starts it", { reason: failure });
            }

            yield* tellThisMac;
          }),
        ),
      );
    });

    const lifetime = Effect.gen(function* () {
      const settingsTold = yield* dependencies.settingsTold;
      const turnedOnOrOff = Stream.fromSubscription(yield* PubSub.subscribe(turned));

      const stateMoved = Stream.merge(
        hostDeviceMoves(host.stateRoot),
        ownedAgentsMoves(host.stateRoot),
      ).pipe(Stream.debounce(SETTLE));

      const awaitingApproval = Stream.tick(APPROVAL_READ_EVERY).pipe(
        Stream.filter(() => told?.thisMac.needsApproval === true),
      );

      const vmFolderRechecked = Stream.tick(VM_FOLDER_READ_EVERY).pipe(
        Stream.filter(() => told?.thisMac.vmFiles?.chosen === true),
      );

      if (host.registers) yield* Effect.forkScoped(Effect.provideContext(quitsWatched, services));

      const changed = Stream.mergeAll(
        [settingsTold, turnedOnOrOff, stateMoved, awaitingApproval, vmFolderRechecked],
        { concurrency: "unbounded" },
      );

      yield* Effect.forkScoped(
        Stream.concat(Stream.succeed(undefined), changed).pipe(
          Stream.mapEffect(() =>
            Effect.andThen(Effect.andThen(keepAwakeHanded, tellThisMac), keptNow),
          ),
          Stream.changesWith(sameKept),
          Stream.switchMap((kept) => Stream.fromEffectDrain(keep(kept))),
          Stream.runDrain,
          Effect.provideContext(services),
        ),
      );
    });

    const methods: PlatformConcernMethods<typeof HOST_PLATFORM_CONCERN.THIS_MAC_HOST> = {};

    const acts: HostActTable<ThisMacHostActs> = {
      HOSTS_THIS_MAC_SET: ({ on, deleteFolders }) =>
        Effect.gen(function* () {
          const answer = on ? yield* turnedOn : yield* turnedOff(deleteFolders ?? true);
          yield* tellThisMac;
          yield* PubSub.publish(turned, undefined);

          return answer;
        }).pipe(Effect.provideContext(services)),
      HOSTS_THIS_MAC_VM_FOLDER_CHOOSE: () =>
        Effect.map(vmFolderChosen, (answer): ThisMacVmFolderChooseAnswerView => answer).pipe(
          Effect.provideContext(services),
        ),
      HOSTS_THIS_MAC_VM_FOLDER_SET: ({ folder, deleteOld }) =>
        Effect.gen(function* () {
          const answer: ThisMacVmFolderSetAnswerView = yield* vmFolderSet(folder, deleteOld);
          yield* tellThisMac;
          yield* PubSub.publish(turned, undefined);

          return answer;
        }).pipe(Effect.provideContext(services)),
    };

    return { methods, acts, lifetime: Effect.asVoid(lifetime) } satisfies ThisMacHostComposer;
  });
}
