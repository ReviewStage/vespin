import { spawn } from "node:child_process";
import { appendFileSync, mkdirSync, realpathSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  NodeChildProcessSpawner,
  NodeFileSystem,
  NodePath,
  NodeRuntime,
} from "@effect/platform-node";
import {
  APP_RUNS_HOST_WORDS,
  appRefusesCommand,
  connectHostDevice,
  cursorLogin,
  HOST_CONNECT_OUTCOME,
  HOST_DAEMON_END,
  HOST_LEAVE_OUTCOME,
  HOST_LOCK,
  HOST_SERVICE,
  HOST_VMS_COMMAND,
  type HostPairingCode,
  type HostReleases,
  type HostRuntime,
  type HostService,
  hostArch,
  hostDaemon,
  hostDeviceWhen,
  hostLockTaken,
  hostPlatform,
  hostRefusedRest,
  hostRuntime,
  hostServiceOf,
  hostVms,
  hostVmsDeleted,
  hostVmsListed,
  hostVmsNoneListed,
  hostVmsStopped,
  LINUX_HOST,
  leaveHostDevice,
  readHostDevice,
  readSetupStatus,
  SETUP_STEP,
  type SetupStatus,
  SMOLVM_SERVE_ROUTE,
  type SmolvmServeRoute,
} from "@repo/device/daemon";
import { armedWatchLayer, reportedLine, reportToStderr } from "@repo/device/node";
import { HOST_INSTALL_PATH, HOST_SMOLVM } from "@repo/features/host-release";
import { HOST_COMMAND, HOST_WIRE, hostInstallCommand } from "@repo/features/host-wire";
import { LINK_ORIGIN } from "@repo/features/link-home";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { Environment, type ReportAttributes, reporterLayer } from "@repo/host/effect";
import { sendLineToSentry } from "@repo/host/sentry-line";
import * as Sentry from "@sentry/node";
import { ConfigProvider, Duration, Effect, Exit, Layer, Option } from "effect";
import * as FileSystem from "effect/FileSystem";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import type { PlatformError } from "effect/PlatformError";
import { ChildProcess } from "effect/process";

const VERSION = process.env.APP_HOST_VERSION ?? "0.0.0";

const SENTRY_DSN = process.env.APP_HOST_SENTRY_DSN ?? "";

const LOG_FOLDER = path.join(
  os.homedir(),
  process.env.APP_HOST_LOG_FOLDER ?? path.join("Library", "Logs", `${PRODUCT_NAME} Host`),
);

const LOG_FILE =
  process.platform === "darwin" && process.argv.includes("--bundled")
    ? path.join(LOG_FOLDER, "vespin-host.log")
    : undefined;

const SMOLVM_SERVE_LOG = path.join(LOG_FOLDER, "smolvm-serve.log");

const DEFAULT_SERVICE_ORIGIN = LINK_ORIGIN;

const DEFAULT_INSTALL_COMMAND = hostInstallCommand(
  new URL(HOST_WIRE.INSTALL_SCRIPT_PATH, DEFAULT_SERVICE_ORIGIN).href,
);

const ACCOUNT_RELEASES = {
  FOLDER: HOST_INSTALL_PATH.RELEASES.join("/"),
  VERSIONS: "versions",
} as const;

const CGROUP_FILE = "/proc/self/cgroup";

const RESTART_ASK = Duration.seconds(10);

const CONNECT_EXIT = {
  CONNECTED: 0,
  FAILED: 1,
  DENIED: 2,
  EXPIRED: 3,
  UPGRADE_NEEDED: 4,
  BRAKED: 5,
  CONNECTED_ELSEWHERE: 6,
  USAGE: 64,
} as const;

const LEAVE_EXIT = { LEFT: 0, UNANSWERED: 1 } as const;

const RELEASE_COMMAND = "bin/vespin-host";

const UNINSTALL_KEEPING_AGENTS = ["uninstall", "--keep-agents", "--remove"] as const;

const UNINSTALL_UNIT = "vespin-host-uninstall";

const COMMAND = {
  RUN: "run",
  CONNECT: "connect",
  LEAVE: "leave",
  VERSION: "version",
  STATUS: "status",
  CURSOR_LOGIN: "cursor-login",
  STOP_VMS: HOST_VMS_COMMAND.STOP,
  DELETE_VMS: HOST_VMS_COMMAND.DELETE,
  CHECK_VMS: HOST_VMS_COMMAND.CHECK,
  COUNT_VMS: "count-vms",
} as const;

const STATUS_WAIT = Duration.minutes(10);

const STATUS_READ_EVERY = Duration.seconds(2);

const STATUS_WORDS = {
  [SETUP_STEP.SETTING_UP]:
    "Setting up: fetching Claude Code, Codex, GitHub's CLI, and on a Mac Grok Build's SDK…",
  [SETUP_STEP.FAILED]: "Failed",
  [SETUP_STEP.READY]: "Ready: this machine takes agents.",
} as const;

const NOT_STARTED_WORDS = "Not set up yet: the host has not started setting up.";

const installFolder = path.resolve(fileURLToPath(new URL("..", import.meta.url)));

function realInstallFolder(): string {
  try {
    return realpathSync(installFolder);
  } catch {
    return installFolder;
  }
}

function accountReleases(): HostReleases | undefined {
  let real: string;

  try {
    real = realpathSync(installFolder);
  } catch {
    return undefined;
  }

  const versions = path.dirname(real);
  const folder = path.dirname(versions);

  if (
    path.basename(versions) !== ACCOUNT_RELEASES.VERSIONS ||
    !folder.endsWith(`/${ACCOUNT_RELEASES.FOLDER}`)
  ) {
    return undefined;
  }

  return { folder, running: path.basename(real) };
}

const runtimeHome = process.env.HOME ?? os.homedir();

const runtimeOfOs = hostRuntime({ platform: process.platform, home: runtimeHome });

const stateRootOverride =
  process.env.APP_HOST_STATE_ROOT ??
  (process.env.APP_HOST_STATE_FOLDER === undefined
    ? undefined
    : path.join(runtimeHome, process.env.APP_HOST_STATE_FOLDER));

const runtime: HostRuntime | undefined =
  runtimeOfOs === undefined || stateRootOverride === undefined
    ? runtimeOfOs
    : { ...runtimeOfOs, stateRoot: stateRootOverride };

if (SENTRY_DSN !== "") {
  Sentry.init({
    dsn: SENTRY_DSN,
    release: `vespin-host@${VERSION}`,
    environment: process.env.APP_HOST_SENTRY_ENVIRONMENT ?? "production",
    defaultIntegrations: false,
    sendClientReports: false,
    initialScope: { tags: { component: "host", bundled: LOG_FILE !== undefined } },
  });
}

function logToFile(message: string): void {
  if (LOG_FILE === undefined) return;

  try {
    mkdirSync(path.dirname(LOG_FILE), { recursive: true });
    appendFileSync(LOG_FILE, `${new Date().toISOString()} ${message}\n`);
  } catch {}
}

function reportEverywhere(message: string, attributes?: ReportAttributes): void {
  reportToStderr(message, attributes);
  logToFile(reportedLine(message, attributes));

  if (SENTRY_DSN === "") return;
  sendLineToSentry(Sentry, message, attributes);
}

const nodeServices = Layer.mergeAll(
  NodeChildProcessSpawner.layer.pipe(
    Layer.provideMerge(
      Layer.mergeAll(NodeFileSystem.layer.pipe(Layer.provide(armedWatchLayer)), NodePath.layer),
    ),
  ),
  FetchHttpClient.layer,
  reporterLayer(reportEverywhere),
  Layer.succeed(Environment, ConfigProvider.fromEnv()),
);

const arch = ({ os: hostOs }: HostRuntime) =>
  Effect.suspend(() => {
    const read = hostArch(hostOs, process.arch);

    return read === undefined
      ? Effect.fail(
          `${PRODUCT_NAME} host runs on ${hostOs.arches.join(" and ")} ${hostOs.name}, not ${process.arch}.`,
        )
      : Effect.succeed(read);
  });

const follow = (
  runtime: HostRuntime,
  releases: HostReleases | undefined,
  route: SmolvmServeRoute,
) =>
  Effect.gen(function* () {
    const { stateRoot } = runtime;
    const device = yield* readHostDevice(stateRoot);

    if (Option.isNone(device)) {
      reportToStderr(
        `${PRODUCT_NAME} host: this box is not connected. Run ${HOST_COMMAND} connect, or the install command from Settings › Your machines › Add a machine (${DEFAULT_INSTALL_COMMAND}), and approve the code it shows in ${PRODUCT_NAME}.`,
      );
      yield* hostDeviceWhen(stateRoot, Option.isSome);

      return undefined;
    }

    if (device.value.refused === true) {
      yield* hostRefusedRest({ stateRoot, device: device.value });

      return undefined;
    }

    const boxArch = yield* arch(runtime);

    const platform = yield* hostPlatform({
      os: runtime.os,
      installFolder,
      arch: boxArch,
      stateRoot,
      tempFolder: os.tmpdir(),
      node: process.execPath,
      user: { uid: process.getuid?.() ?? 0, gid: process.getgid?.() ?? 0 },
    });

    reportToStderr(
      `${PRODUCT_NAME} host ${VERSION}: following ${device.value.serviceOrigin} as ${platform.deviceName}.`,
    );

    const ended = yield* hostDaemon({
      stateRoot,
      device: device.value,
      version: VERSION,
      platform,
      releases,
      pid: process.pid,
      vms: hostVms({
        platform: runtime.os.platform,
        route,
        smolvm: path.join(installFolder, HOST_SMOLVM.FOLDER),
        stateRoot,
        home: os.homedir(),
        uid: process.getuid?.() ?? 0,
        log: SMOLVM_SERVE_LOG,
      }),
    });

    if (ended === HOST_DAEMON_END.REMOVED) {
      reportToStderr(`${PRODUCT_NAME} host: stopped all of its agents.`);

      return releases === undefined ? undefined : ended;
    }

    return ended;
  }).pipe(Effect.repeat({ until: (ended) => ended !== undefined }));

const serviceRunning = (runtime: HostRuntime) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;

    const cgroup =
      runtime.os.platform === LINUX_HOST.platform
        ? yield* fileSystem.readFileString(CGROUP_FILE).pipe(Effect.orElseSucceed(() => ""))
        : "";

    return hostServiceOf({
      platform: runtime.os.platform,
      cgroup,
      launchdLabel: process.env.XPC_SERVICE_NAME,
    });
  });

const serveRouteOf = (service: HostService | undefined): SmolvmServeRoute => {
  if (service === HOST_SERVICE.LAUNCH_AGENT) return SMOLVM_SERVE_ROUTE.LAUNCHD;

  return service === HOST_SERVICE.UNIT ? SMOLVM_SERVE_ROUTE.SYSTEMD : SMOLVM_SERVE_ROUTE.CHILD;
};

const restartAsked = (service: HostService | undefined) =>
  service !== HOST_SERVICE.UNIT
    ? Effect.void
    : Effect.scoped(
        Effect.flatMap(
          ChildProcess.make("systemctl", ["--user", "restart", "--no-block", service], {
            stdin: "ignore",
            stdout: "ignore",
            stderr: "ignore",
          }),
          (handle) => handle.exitCode,
        ),
      ).pipe(
        Effect.timeoutOption(RESTART_ASK),
        Effect.map(Option.exists((code) => Number(code) === 0)),
        Effect.orElseSucceed(() => false),
        Effect.flatMap((asked) =>
          asked
            ? Effect.void
            : Effect.sync(() =>
                reportToStderr(
                  `${PRODUCT_NAME} host: could not restart ${service} through systemd. It will start on the new release within a minute.`,
                ),
              ),
        ),
      );

const uninstallApart = (service: HostService | undefined) => {
  const command = path.join(installFolder, RELEASE_COMMAND);

  if (service === HOST_SERVICE.UNIT) {
    return Effect.scoped(
      Effect.flatMap(
        ChildProcess.make(
          "systemd-run",
          [
            "--user",
            "--collect",
            "--quiet",
            "--unit",
            UNINSTALL_UNIT,
            command,
            ...UNINSTALL_KEEPING_AGENTS,
          ],
          { stdin: "ignore", stdout: "ignore", stderr: "ignore" },
        ),
        (handle) => handle.exitCode,
      ),
    ).pipe(
      Effect.map((code) => Number(code) === 0),
      Effect.orElseSucceed(() => false),
    );
  }

  return Effect.callback<boolean>((resume) => {
    try {
      const child = spawn(command, UNINSTALL_KEEPING_AGENTS, {
        detached: true,
        stdio: ["ignore", "inherit", "inherit"],
      });

      child.once("spawn", () => {
        child.unref();
        resume(Effect.succeed(true));
      });
      child.once("error", () => resume(Effect.succeed(false)));
    } catch {
      resume(Effect.succeed(false));
    }
  });
};

const removeItself = (runtime: HostRuntime, service: HostService | undefined) =>
  Effect.gen(function* () {
    reportToStderr(
      `${PRODUCT_NAME} host: removed in Settings › Your machines, so it removes itself from this account: its agents' VMs, its service, its state and its releases. Its agents' folders and this log stay.`,
    );

    yield* hostVmsDeleted(runtime.stateRoot).pipe(
      Effect.catch((failure) =>
        Effect.sync(() =>
          reportToStderr(
            `${PRODUCT_NAME} host: could not delete its agents' VMs, so its uninstall stops them and keeps its state: ${String(failure)}`,
          ),
        ),
      ),
    );

    if (!(yield* uninstallApart(service))) {
      reportToStderr(
        `${PRODUCT_NAME} host: could not start its uninstall. Run ${HOST_COMMAND} uninstall --keep-agents --remove to remove it.`,
      );
    }
  });

const run = (runtime: HostRuntime, bundled: boolean) =>
  Effect.gen(function* () {
    if ((yield* hostLockTaken(runtime.stateRoot)) === HOST_LOCK.HELD) {
      reportToStderr(
        `${PRODUCT_NAME} host: another ${HOST_COMMAND} is already running on ${runtime.stateRoot}. Exiting.`,
      );

      return 0;
    }

    if (bundled) return yield* Effect.as(follow(runtime, undefined, SMOLVM_SERVE_ROUTE.APP), 0);
    const service = yield* serviceRunning(runtime);
    const ended = yield* follow(runtime, accountReleases(), serveRouteOf(service));

    if (ended === HOST_DAEMON_END.UPDATED) yield* restartAsked(service);

    if (ended === HOST_DAEMON_END.REMOVED) yield* removeItself(runtime, service);

    return 0;
  }).pipe(Effect.scoped);

const leave = (runtime: HostRuntime) =>
  Effect.map(leaveHostDevice({ stateRoot: runtime.stateRoot, version: VERSION }), (outcome) => {
    if (outcome !== HOST_LEAVE_OUTCOME.UNANSWERED) return LEAVE_EXIT.LEFT;
    process.stderr.write(`Could not reach ${PRODUCT_NAME} to remove this box from it.\n`);

    return LEAVE_EXIT.UNANSWERED;
  });

function connectCommand(origin: string): string {
  return origin === DEFAULT_SERVICE_ORIGIN
    ? `${HOST_COMMAND} connect`
    : `${HOST_COMMAND} connect --origin ${origin}`;
}

const showCode = ({ url, userCode, expiresInMs }: HostPairingCode) =>
  Effect.sync(() =>
    process.stdout.write(
      [
        `To connect this box to ${PRODUCT_NAME}, open this link and approve the code:`,
        "",
        `  ${url}`,
        "",
        `  Code: ${userCode}`,
        "",
        `Waiting for approval. The code lasts ${Math.round(expiresInMs / 60_000)} minutes; Ctrl-C stops waiting.`,
        "",
      ].join("\n"),
    ),
  );

const connect = (runtime: HostRuntime, name: string, origin: string) =>
  Effect.gen(function* () {
    const outcome = yield* connectHostDevice({
      stateRoot: runtime.stateRoot,
      serviceOrigin: origin,
      name,
      platform: runtime.os.platform,
      arch: yield* arch(runtime),
      machine: yield* runtime.os.machine,
      version: VERSION,
      shown: showCode,
    });

    switch (outcome.outcome) {
      case HOST_CONNECT_OUTCOME.CONNECTED:
        process.stdout.write(
          `Connected as ${name} (secret kept readable by ${os.userInfo().username} only)\n`,
        );

        return CONNECT_EXIT.CONNECTED;
      case HOST_CONNECT_OUTCOME.ALREADY_CONNECTED:
        process.stdout.write(
          `This box is already connected to ${outcome.serviceOrigin}, so nothing was changed. To connect it to another account instead, run ${HOST_COMMAND} uninstall --remove, then install again.\n`,
        );

        return CONNECT_EXIT.CONNECTED;
      case HOST_CONNECT_OUTCOME.CONNECTED_ELSEWHERE:
        process.stderr.write(
          `This box is connected to ${outcome.serviceOrigin}, not ${origin}, so it stays connected there. To connect it to ${origin} instead, run ${HOST_COMMAND} uninstall --remove, then install again.\n`,
        );

        return CONNECT_EXIT.CONNECTED_ELSEWHERE;
      case HOST_CONNECT_OUTCOME.DENIED:
        process.stderr.write(
          `The code was denied in ${PRODUCT_NAME}, so this box was not connected. Run ${connectCommand(origin)} again for a new code.\n`,
        );

        return CONNECT_EXIT.DENIED;
      case HOST_CONNECT_OUTCOME.EXPIRED:
        process.stderr.write(
          `The code expired before it was approved, so this box was not connected. Run ${connectCommand(origin)} again for a new code.\n`,
        );

        return CONNECT_EXIT.EXPIRED;
      case HOST_CONNECT_OUTCOME.BRAKED:
        process.stderr.write(
          `${PRODUCT_NAME} is taking no more connections from this address for now. Wait a few minutes, then run ${connectCommand(origin)} again.\n`,
        );

        return CONNECT_EXIT.BRAKED;
      case HOST_CONNECT_OUTCOME.UPGRADE_NEEDED:
        process.stderr.write(
          `${PRODUCT_NAME} needs a newer host than ${VERSION}${outcome.minimumVersion === undefined ? "" : ` (${outcome.minimumVersion} or later)`}. Run the install command again to fetch it.\n`,
        );

        return CONNECT_EXIT.UPGRADE_NEEDED;
      case HOST_CONNECT_OUTCOME.REFUSED:
        process.stderr.write(`${PRODUCT_NAME} at ${origin} refused to pair this box.\n`);

        return CONNECT_EXIT.FAILED;
      case HOST_CONNECT_OUTCOME.UNANSWERED:
        process.stderr.write(`Could not reach ${PRODUCT_NAME} at ${origin}.\n`);

        return CONNECT_EXIT.FAILED;
    }
  }).pipe(
    Effect.onInterrupt(() =>
      Effect.sync(() => process.stderr.write("\nStopped, so this box was not connected.\n")),
    ),
  );

function statusLine(status: Option.Option<SetupStatus>): string {
  if (Option.isNone(status)) return NOT_STARTED_WORDS;
  const { step, failure } = status.value;

  return step === SETUP_STEP.FAILED && failure !== undefined
    ? `${STATUS_WORDS[step]}: ${failure}.`
    : STATUS_WORDS[step];
}

const status = (runtime: HostRuntime, wait: boolean) =>
  Effect.gen(function* () {
    const read = readSetupStatus(runtime.stateRoot);
    let printed: string | undefined;

    const print = (line: string) =>
      Effect.sync(() => {
        if (line !== printed) process.stdout.write(`${line}\n`);
        printed = line;
      });

    const settled = Effect.gen(function* () {
      for (;;) {
        const now = yield* read;
        yield* print(statusLine(now));

        if (!wait) return 0;

        if (Option.isSome(now) && now.value.step === SETUP_STEP.READY) return 0;

        if (Option.isSome(now) && now.value.step === SETUP_STEP.FAILED) return 1;
        yield* Effect.sleep(STATUS_READ_EVERY);
      }
    });

    return yield* settled.pipe(
      Effect.timeoutOrElse({
        duration: STATUS_WAIT,
        orElse: () =>
          Effect.as(
            print(
              `Still setting up after ${Duration.format(STATUS_WAIT)}. Run vespin-host status later to check.`,
            ),
            2,
          ),
      }),
    );
  });

const vmsReleased = <E, R>(released: Effect.Effect<void, E, R>) =>
  released.pipe(
    Effect.as(0),
    Effect.catch((failure) =>
      Effect.sync(() => {
        process.stderr.write(`${PRODUCT_NAME} host: smolVM: ${String(failure)}\n`);

        return 1;
      }),
    ),
  );

type HostServices = Layer.Success<typeof nodeServices>;

function main(
  argv: readonly string[],
): Effect.Effect<number, string | PlatformError, HostServices> {
  const [command, ...rest] = argv;

  if (appRefusesCommand(realInstallFolder(), command)) {
    return Effect.sync(() => process.stderr.write(`${APP_RUNS_HOST_WORDS}\n`)).pipe(Effect.as(1));
  }

  if (command === COMMAND.VERSION) {
    return Effect.sync(() => process.stdout.write(`${VERSION}\n`)).pipe(Effect.as(0));
  }

  if (runtime === undefined) {
    return Effect.sync(() =>
      process.stderr.write(
        `${PRODUCT_NAME} host runs on Linux and macOS, not ${process.platform}.\n`,
      ),
    ).pipe(Effect.as(1));
  }

  if (command === COMMAND.RUN) {
    const { values } = parseArgs({ args: [...rest], options: { bundled: { type: "boolean" } } });

    return run(runtime, values.bundled === true);
  }

  if (command === COMMAND.LEAVE) return leave(runtime);

  if (command === COMMAND.STOP_VMS) return vmsReleased(hostVmsStopped(runtime.stateRoot));

  if (command === COMMAND.DELETE_VMS) return vmsReleased(hostVmsDeleted(runtime.stateRoot));

  if (command === COMMAND.CHECK_VMS) return vmsReleased(hostVmsNoneListed(runtime.stateRoot));

  if (command === COMMAND.COUNT_VMS) {
    return vmsReleased(
      Effect.flatMap(hostVmsListed(runtime.stateRoot), (names) =>
        Effect.sync(() => process.stdout.write(`${names.length}\n`)),
      ),
    );
  }

  if (command === COMMAND.STATUS) {
    const { values } = parseArgs({ args: [...rest], options: { wait: { type: "boolean" } } });

    return status(runtime, values.wait === true);
  }

  if (command === COMMAND.CURSOR_LOGIN) {
    const { values } = parseArgs({ args: [...rest], options: { again: { type: "boolean" } } });
    const arch = hostArch(runtime.os, process.arch);

    return Effect.flatMap(runtime.os.deviceName, (deviceName) =>
      cursorLogin({
        stateRoot: runtime.stateRoot,
        pin: arch === undefined ? undefined : runtime.os.agentClis(arch).cursor,
        deviceName,
        again: values.again === true,
        say: (line) => process.stdout.write(`${line}\n`),
      }),
    );
  }

  if (command === COMMAND.CONNECT) {
    const { values } = parseArgs({
      args: [...rest],
      options: { name: { type: "string" }, origin: { type: "string" } },
    });

    const named = values.name === undefined ? runtime.os.deviceName : Effect.succeed(values.name);

    return Effect.flatMap(named, (name) => {
      if (name.length === 0) {
        return Effect.sync(() => process.stderr.write("vespin-host connect needs a --name\n")).pipe(
          Effect.as(CONNECT_EXIT.USAGE),
        );
      }

      return connect(runtime, name, (values.origin ?? DEFAULT_SERVICE_ORIGIN).replace(/\/+$/u, ""));
    });
  }

  return Effect.sync(() =>
    process.stderr.write(
      "usage: vespin-host run [--bundled] | connect [--origin <url>] [--name <name>] | status [--wait] | cursor-login [--again] | stop-vms | delete-vms | check-vms | count-vms | version | uninstall [--keep-agents] [--remove]\n",
    ),
  ).pipe(Effect.as(CONNECT_EXIT.USAGE));
}

NodeRuntime.runMain(
  main(process.argv.slice(2)).pipe(
    Effect.catch((failure) =>
      Effect.sync(() => process.stderr.write(`${PRODUCT_NAME} host: ${String(failure)}\n`)).pipe(
        Effect.as(1),
      ),
    ),
    Effect.provide(nodeServices),
  ),
  { teardown: (exit) => process.exit(Exit.isSuccess(exit) ? Number(exit.value) : 1) },
);
