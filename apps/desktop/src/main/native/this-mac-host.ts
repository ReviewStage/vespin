import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { NodeFileSystem } from "@effect/platform-node";
import { DEVICE_ARCH } from "@repo/features/device-agent-wire";
import { HOST_INSTALL_PATH } from "@repo/features/host-release";
import type { AppFlavorHost } from "@repo/host/app-flavor";
import { buildCarriesDeveloperIdSigning } from "@repo/host/app-identity";
import {
  DARWIN_HOST,
  launchdJobOf,
  machineUsageSampler,
  smolvmEngineServed,
  vmFilesKept,
  vmFilesMoved,
} from "@repo/host/daemon";
import { THIS_MAC_AGENT_STATUS, ThisMacHost, type ThisMacHostSeam } from "@repo/host/effect";
import { Duration, Effect, Layer, Option, Result, Schedule, Stream } from "effect";
import { ChildProcess } from "effect/process";
import { app, BrowserWindow, dialog } from "electron";

const LAUNCH_AGENTS = ["Library", "LaunchAgents"] as const;

const LAUNCHER = ["MacOS", "vespin-host"] as const;

const SMOLVM_LAUNCHER = ["MacOS", "vespin-host-smolvm"] as const;

const VM_FOLDER_CHECK = "check-vm-folder";

const VM_FOLDER_DIALOG = {
  title: "Choose where VM files live",
  buttonLabel: "Use Folder",
} as const;

const SMOLVM = ["host", "smolvm"] as const;

const DAEMON_RUN = { script: "host/lib/vespin-host.mjs", args: "run --bundled" } as const;

const REGISTERED_FILE = "this-mac-host-registered";

const VM_STAT = "/usr/bin/vm_stat";

const SMOLVM_REGISTERED_FILE = "this-mac-host-smolvm-registered";

const ANSWER_WITHIN = Duration.seconds(30);
const EXIT_WITHIN = Duration.seconds(30);
const EXIT_READ_EVERY = Duration.millis(250);

const KILL_GRACE = Duration.seconds(1);

const INSTALL_WITHIN = Duration.minutes(10);

const VM_FOLDER_CHECK_WITHIN = Duration.seconds(10);

const machine = Effect.sync(() => ({
  name: DARWIN_HOST.deviceName(),
  platform: DARWIN_HOST.platform,
  arch: DEVICE_ARCH.ARM64,
  ...DARWIN_HOST.machine(),
}));

const ran = (command: string, args: readonly string[]) =>
  Effect.scoped(
    Effect.gen(function* () {
      const handle = yield* ChildProcess.make(command, [...args], { forceKillAfter: KILL_GRACE });

      const [out, code] = yield* Effect.all(
        [Stream.mkString(Stream.decodeText(handle.stdout)), handle.exitCode],
        { concurrency: "unbounded" },
      );

      return { code: Number(code), out };
    }),
  ).pipe(
    Effect.timeoutOption(ANSWER_WITHIN),
    Effect.orElseSucceed(() => Option.none<{ readonly code: number; readonly out: string }>()),
  );

const output = (command: string, args: readonly string[]) =>
  Effect.map(
    ran(command, args),
    Option.flatMap((done) => (done.code === 0 ? Option.some(done.out) : Option.none())),
  );

const completed = (
  command: string,
  args: readonly string[],
  input?: string,
  env?: Readonly<Record<string, string>>,
  within: Duration.Duration = INSTALL_WITHIN,
) =>
  Effect.scoped(
    Effect.gen(function* () {
      const handle = yield* ChildProcess.make(command, [...args], {
        stdin: input === undefined ? "ignore" : Stream.make(new TextEncoder().encode(input)),
        ...(env === undefined ? undefined : { env: { ...env }, extendEnv: true }),
        ...(within === INSTALL_WITHIN ? undefined : { forceKillAfter: KILL_GRACE }),
      });

      const [, said, code] = yield* Effect.all(
        [
          Stream.runDrain(handle.stdout),
          Stream.mkString(Stream.decodeText(handle.stderr)),
          handle.exitCode,
        ],
        { concurrency: "unbounded" },
      );

      return Number(code) === 0
        ? Result.succeed<void>(undefined)
        : Result.fail(said.trim() || `${command} ${args.join(" ")} exited ${Number(code)}`);
    }),
  ).pipe(
    Effect.timeoutOption(within),
    Effect.map(
      Option.getOrElse(() =>
        Result.fail<string>(`${command} did not answer in ${Duration.format(within)}`),
      ),
    ),
    Effect.catch((failure) => Effect.succeed(Result.fail(`${command}: ${String(failure)}`))),
  );

interface ThisMacHostFacts {
  readonly stateRoot: string;
  readonly appVersion: string;
  readonly packaged: boolean;
  readonly host: AppFlavorHost;
  readonly appName: string;
}

function launchAgentService(label: string) {
  return { type: "agentService", serviceName: `${label}.plist` } as const;
}

function thisMacHost(facts: ThisMacHostFacts): ThisMacHostSeam {
  const service = launchAgentService(facts.host.label);
  const smolvmService = launchAgentService(facts.host.smolvmLabel);
  const standaloneLabel = facts.host.standaloneLabel;
  const domain = `gui/${process.getuid?.() ?? 0}`;
  const standalone = `${domain}/${standaloneLabel}`;
  const registeredFile = path.join(facts.stateRoot, REGISTERED_FILE);
  const smolvmRegisteredFile = path.join(facts.stateRoot, SMOLVM_REGISTERED_FILE);
  const launcher = path.join(path.dirname(process.resourcesPath), ...LAUNCHER);
  const smolvmLauncher = path.join(path.dirname(process.resourcesPath), ...SMOLVM_LAUNCHER);
  const daemonRun = `${path.join(process.resourcesPath, DAEMON_RUN.script)} ${DAEMON_RUN.args}`;

  const status = Effect.sync(() => app.getLoginItemSettings(service).status);

  const smolvmStatus = Effect.sync(() => app.getLoginItemSettings(smolvmService).status);

  const standsRegistered = (now: string) =>
    now === THIS_MAC_AGENT_STATUS.ENABLED || now === THIS_MAC_AGENT_STATUS.REQUIRES_APPROVAL;

  const smolvmRegisteredHere = (engine: string) =>
    Effect.sync(() => {
      try {
        return readFileSync(smolvmRegisteredFile, "utf8") === engine;
      } catch {
        return false;
      }
    });

  const smolvmUnregistered = Effect.gen(function* () {
    yield* Effect.sync(() => app.setLoginItemSettings({ ...smolvmService, openAtLogin: false }));
    yield* Effect.ignore(Effect.try(() => rmSync(smolvmRegisteredFile, { force: true })));
    const now = yield* smolvmStatus;

    return standsRegistered(now)
      ? Result.fail(`macOS did not unregister smolVM: ${now}`)
      : Result.succeed<void>(undefined);
  });

  const smolvmCopied = smolvmEngineServed({
    smolvm: path.join(process.resourcesPath, ...SMOLVM),
    stateRoot: path.join(os.homedir(), facts.host.stateFolder),
  }).pipe(
    Effect.provide(NodeFileSystem.layer),
    Effect.map((engine) => Result.succeed(engine)),
    Effect.catch((failure) =>
      Effect.succeed(Result.fail(`could not copy smolVM out of the app: ${failure.message}`)),
    ),
  );

  const smolvmRegistered = Effect.gen(function* () {
    const copied = yield* smolvmCopied;

    if (Result.isFailure(copied)) return Result.fail(copied.failure);
    const engine = copied.success;

    if (
      (yield* smolvmStatus) === THIS_MAC_AGENT_STATUS.ENABLED &&
      (yield* smolvmRegisteredHere(engine))
    )
      return Result.succeed<void>(undefined);
    yield* Effect.sync(() => app.setLoginItemSettings({ ...smolvmService, openAtLogin: false }));
    yield* Effect.sync(() => app.setLoginItemSettings({ ...smolvmService, openAtLogin: true }));
    const now = yield* smolvmStatus;

    if (!standsRegistered(now)) return Result.fail(`macOS did not register smolVM: ${now}`);
    yield* Effect.ignore(Effect.try(() => writeFileSync(smolvmRegisteredFile, engine)));

    return Result.succeed<void>(undefined);
  });

  const agentJob = `${domain}/${facts.host.label}`;

  const job = Effect.map(output("launchctl", ["print", agentJob]), Option.flatMap(launchdJobOf));

  const agentJobGone = Effect.gen(function* () {
    const held = yield* ran("launchctl", ["print", agentJob]);

    if (Option.isSome(held) && held.value.code === 0)
      yield* ran("launchctl", ["bootout", agentJob]);
  });

  const standalonePlist = path.join(os.homedir(), ...LAUNCH_AGENTS, `${standaloneLabel}.plist`);

  const standaloneLoaded = Effect.map(
    ran("launchctl", ["print", standalone]),
    Option.map((done) => done.code === 0),
  );

  const standaloneGone = Effect.gen(function* () {
    const loaded = yield* standaloneLoaded;

    if (Option.isNone(loaded)) return Result.fail(`could not ask launchd about ${standaloneLabel}`);

    if (!loaded.value && !existsSync(standalonePlist)) return Result.succeed<void>(undefined);
    const disabled = yield* output("launchctl", ["disable", standalone]);

    if (Option.isNone(disabled)) return Result.fail(`could not disable ${standaloneLabel}`);

    if (!loaded.value) return Result.succeed<void>(undefined);
    yield* ran("launchctl", ["bootout", standalone]);
    const still = yield* standaloneLoaded;

    return Option.isSome(still) && !still.value
      ? Result.succeed<void>(undefined)
      : Result.fail(`launchd still holds ${standaloneLabel}`);
  });

  const daemonRuns = Effect.map(output("ps", ["-A", "-o", "command="]), (table) =>
    Option.match(table, {
      onNone: () => true,
      onSome: (lines) => lines.split("\n").some((line) => line.trimEnd().endsWith(daemonRun)),
    }),
  );

  const daemonExited = Effect.repeat(daemonRuns, {
    schedule: Schedule.spaced(EXIT_READ_EVERY),
    until: (runs) => !runs,
  }).pipe(
    Effect.timeoutOption(EXIT_WITHIN),
    Effect.map((exited) =>
      Option.isSome(exited)
        ? Result.succeed<void>(undefined)
        : Result.fail(`its daemon did not exit in ${Duration.format(EXIT_WITHIN)}`),
    ),
  );

  return {
    stateRoot: path.join(os.homedir(), facts.host.stateFolder),
    home: os.homedir(),
    launcher,
    runsHost:
      process.platform === "darwin" &&
      (process.arch === "arm64" || app.runningUnderARM64Translation),
    registers: facts.packaged && buildCarriesDeveloperIdSigning(),
    appName: facts.appName,
    inApplications: Effect.sync(
      () => process.platform === "darwin" && app.isInApplicationsFolder(),
    ),
    machine,
    usage: machineUsageSampler({
      cpus: () => os.cpus(),
      totalBytes: () => os.totalmem(),
      vmStat: output(VM_STAT, []),
    }),
    status,
    job,
    registeredHere: Effect.sync(() => {
      try {
        return readFileSync(registeredFile, "utf8") === facts.appVersion;
      } catch {
        return false;
      }
    }),
    register: Effect.gen(function* () {
      const gone = yield* standaloneGone;

      if (Result.isFailure(gone)) return gone;
      const smolvm = yield* smolvmRegistered;

      if (Result.isFailure(smolvm)) return smolvm;
      yield* Effect.sync(() => app.setLoginItemSettings({ ...service, openAtLogin: true }));
      const now = yield* status;

      if (
        now !== THIS_MAC_AGENT_STATUS.ENABLED &&
        now !== THIS_MAC_AGENT_STATUS.REQUIRES_APPROVAL
      ) {
        return Result.fail(`macOS did not register it: ${now}`);
      }

      yield* Effect.ignore(Effect.try(() => writeFileSync(registeredFile, facts.appVersion)));

      return Result.succeed<void>(undefined);
    }),
    unregister: Effect.gen(function* () {
      yield* Effect.sync(() => app.setLoginItemSettings({ ...service, openAtLogin: false }));
      yield* Effect.ignore(Effect.try(() => rmSync(registeredFile, { force: true })));
      const now = yield* status;

      if (
        now === THIS_MAC_AGENT_STATUS.ENABLED ||
        now === THIS_MAC_AGENT_STATUS.REQUIRES_APPROVAL
      ) {
        return Result.fail(`macOS did not unregister it: ${now}`);
      }

      yield* agentJobGone;

      return yield* daemonExited;
    }),
    vmsRan: (command) => completed(launcher, [command], undefined, facts.host.environment),
    serveUnregistered: smolvmUnregistered,
    vmFolderAsked: Effect.promise(async () => {
      const options = {
        ...VM_FOLDER_DIALOG,
        properties: ["openDirectory", "createDirectory"] as const,
      };

      const parent = BrowserWindow.getFocusedWindow();

      const chosen = await (parent === null
        ? dialog.showOpenDialog({ ...options, properties: [...options.properties] })
        : dialog.showOpenDialog(parent, { ...options, properties: [...options.properties] }));

      return chosen.canceled ? undefined : chosen.filePaths[0];
    }),
    vmFolderChecked: (folder) =>
      completed(
        smolvmLauncher,
        [VM_FOLDER_CHECK, folder],
        undefined,
        undefined,
        VM_FOLDER_CHECK_WITHIN,
      ),
    vmFiles: vmFilesKept(path.join(os.homedir(), facts.host.stateFolder)).pipe(
      Effect.provide(NodeFileSystem.layer),
    ),
    vmFilesMoved: (input) =>
      vmFilesMoved({ ...input, stateRoot: path.join(os.homedir(), facts.host.stateFolder) }).pipe(
        Effect.provide(NodeFileSystem.layer),
        Effect.map((oldLeft) => Result.succeed(oldLeft)),
        Effect.catch((failure) => Effect.succeed(Result.fail(failure.message))),
      ),
    loaded: Effect.map(standaloneLoaded, (loaded) => Option.getOrElse(loaded, () => false)),
    install: (script) =>
      Effect.flatMap(output("launchctl", ["enable", standalone]), (enabled) =>
        Option.isNone(enabled)
          ? Effect.succeed(Result.fail(`could not enable ${standaloneLabel}`))
          : completed("/bin/sh", ["-s"], script),
      ),
    uninstall: (keepAgents) =>
      Effect.suspend(() => {
        const command = path.join(os.homedir(), ...HOST_INSTALL_PATH.COMMAND_LINK);

        return existsSync(command)
          ? completed(command, ["uninstall", ...(keepAgents ? ["--keep-agents"] : [])])
          : Effect.succeed(Result.succeed<void>(undefined));
      }),
  };
}

export function thisMacHostLayer(facts: ThisMacHostFacts) {
  return Layer.sync(ThisMacHost, () => thisMacHost(facts));
}
