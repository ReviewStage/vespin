import path from "node:path";
import { SMOLVM_VERSION } from "@repo/agent-runner/pins";
import { HOST_SMOLVM } from "@repo/features/host-release";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { Data, Duration, Effect, Stream } from "effect";
import * as FileSystem from "effect/FileSystem";
import { ChildProcess } from "effect/process";
import { SMOLVM_DISK } from "./smolvm-disk.js";

export const SMOLVM_SERVE_ROUTE = {
  APP: "app",
  LAUNCHD: "launchd",
  SYSTEMD: "systemd",
  CHILD: "child",
} as const;

export type SmolvmServeRoute = (typeof SMOLVM_SERVE_ROUTE)[keyof typeof SMOLVM_SERVE_ROUTE];

export type SmolvmServeUnitRoute =
  | typeof SMOLVM_SERVE_ROUTE.LAUNCHD
  | typeof SMOLVM_SERVE_ROUTE.SYSTEMD;

export const SMOLVM_SERVE_SERVICE = {
  LAUNCH_AGENT: "dev.vespin.host.standalone.smolvm",
  UNIT: "vespin-host-smolvm.service",
} as const;

const SMOLVM_STATE = {
  FOLDER: "smolvm",
  SOCKET_FOLDER: "run",
  SOCKET: "serve.sock",
  MACHINES: "machines",
  ROOTFS: "agent-rootfs",
  DOCKER: "docker",
  ENGINE: "engine",
  SERVE_ENGINE: "serve-engine",
  SERVE_SEEN: "serve-seen",
  CACHE_DISKS: "cache-disks",
  VM_FOLDER: "vm-folder",
} as const;

const TEMPLATE_ARCHIVE = ".zst";

const PROCESSES = ["-A", "-o", "command="] as const;

const PRUNE_WITHIN = Duration.seconds(10);

const UNIT_FOLDER = {
  [SMOLVM_SERVE_ROUTE.LAUNCHD]: ["Library", "LaunchAgents"],
  [SMOLVM_SERVE_ROUTE.SYSTEMD]: [".config", "systemd", "user"],
} as const;

const SERVE_PATH = "/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin";

const OWNER_ONLY = 0o700;

const PARTIAL = ".partial";

const STDERR_TAIL = 2048;

export interface SmolvmPlaces {
  readonly state: string;
  readonly vmFolderRecord: string;
  readonly chosenVmFolder: string | undefined;
  readonly vmFiles: string;
  readonly socketFolder: string;
  readonly socket: string;
  readonly machines: string;
  readonly rootfs: string;
  readonly docker: string;
  readonly engines: string;
  readonly serveEngine: string;
  readonly serveSeen: string;
  readonly cacheDisks: string;
}

export interface SmolvmServeUnit {
  readonly path: string;
  readonly contents: string;
}

export interface SmolvmServeUnitInput {
  readonly route: SmolvmServeUnitRoute;
  readonly home: string;
  readonly engine: string;
  readonly places: SmolvmPlaces;
  readonly log: string;
}

export interface SmolvmServeInstall {
  readonly route: SmolvmServeUnitRoute;
  readonly smolvm: string;
  readonly stateRoot: string;
  readonly home: string;
  readonly uid: number;
  readonly log: string;
}

export function smolvmPlaces(stateRoot: string, chosenVmFolder?: string): SmolvmPlaces {
  const state = path.join(stateRoot, SMOLVM_STATE.FOLDER);
  const socketFolder = path.join(state, SMOLVM_STATE.SOCKET_FOLDER);

  const vmFiles =
    chosenVmFolder === undefined ? state : path.join(chosenVmFolder, path.basename(stateRoot));

  return {
    state,
    vmFolderRecord: path.join(state, SMOLVM_STATE.VM_FOLDER),
    chosenVmFolder,
    vmFiles,
    socketFolder,
    socket: path.join(socketFolder, SMOLVM_STATE.SOCKET),
    machines: path.join(vmFiles, SMOLVM_STATE.MACHINES),
    rootfs: path.join(state, SMOLVM_STATE.ROOTFS),
    docker: path.join(state, SMOLVM_STATE.DOCKER),
    engines: path.join(state, SMOLVM_STATE.ENGINE),
    serveEngine: path.join(state, SMOLVM_STATE.SERVE_ENGINE),
    serveSeen: path.join(state, SMOLVM_STATE.SERVE_SEEN),
    cacheDisks: path.join(vmFiles, SMOLVM_STATE.CACHE_DISKS),
  };
}

export const VM_FOLDER_END = "\n";

export const chosenVmFolderRead = Effect.fnUntraced(function* (stateRoot: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const record = smolvmPlaces(stateRoot).vmFolderRecord;

  const kept = yield* fileSystem
    .readFileString(record)
    .pipe(Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed("")));

  const folder = kept.endsWith(VM_FOLDER_END) ? kept.slice(0, -VM_FOLDER_END.length) : kept;

  return path.isAbsolute(folder) ? folder : undefined;
});

export const smolvmPlacesRead = (stateRoot: string) =>
  Effect.map(chosenVmFolderRead(stateRoot), (chosen) => smolvmPlaces(stateRoot, chosen));

export class SmolvmVmFolderMissing extends Data.TaggedError("SmolvmVmFolderMissing")<{
  readonly folder: string;
}> {
  override get message() {
    return `the folder chosen for VM files, ${this.folder}, is not there, so its drive may be disconnected`;
  }
}

export function smolvmServeArgs(places: SmolvmPlaces): readonly string[] {
  return [
    "serve",
    "start",
    "--listen",
    `unix://${places.socket}`,
    "--state-dir",
    places.machines,
    "--cache-disk-dir",
    places.cacheDisks,
  ];
}

export function smolvmServeEnvironment(input: {
  readonly home: string;
  readonly engine: string;
  readonly places: SmolvmPlaces;
}) {
  return {
    HOME: input.home,
    PATH: SERVE_PATH,
    SMOLVM_LIB_DIR: path.join(input.engine, HOST_SMOLVM.LIB),
    SMOLVM_AGENT_ROOTFS: input.places.rootfs,
    DOCKER_CONFIG: input.places.docker,
    SMOLVM_ALLOW_HOST_LOOPBACK: "0",
    SMOLVM_IMAGE_SEED_MAX_BYTES: String(SMOLVM_DISK.IMAGE_SEED_MAX_BYTES),
  };
}

const unitQuoted = (value: string) =>
  `"${value
    .replaceAll("\\", "\\\\")
    .replaceAll('"', '\\"')
    .replaceAll("%", "%%")
    .replaceAll("\n", "\\n")
    .replaceAll("\r", "\\r")}"`;

const xml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");

const systemdUnit = (program: readonly string[], env: Readonly<Record<string, string>>) =>
  [
    "[Unit]",
    `Description=${PRODUCT_NAME} host smolVM`,
    "[Service]",
    `ExecStart=${program.map((arg) => unitQuoted(arg.replaceAll("$", "$$"))).join(" ")}`,
    "Restart=always",
    "RestartSec=1",
    "KillMode=process",
    "TimeoutStopSec=10",
    "UMask=0077",
    ...Object.entries(env).map(([key, value]) => `Environment=${unitQuoted(`${key}=${value}`)}`),
    "[Install]",
    "WantedBy=default.target",
    "",
  ].join("\n");

const launchAgent = (
  program: readonly string[],
  env: Readonly<Record<string, string>>,
  log: string,
) =>
  [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0"><dict>',
    `<key>Label</key><string>${xml(SMOLVM_SERVE_SERVICE.LAUNCH_AGENT)}</string>`,
    `<key>ProgramArguments</key><array>${program.map((arg) => `<string>${xml(arg)}</string>`).join("")}</array>`,
    `<key>EnvironmentVariables</key><dict>${Object.entries(env)
      .map(([key, value]) => `<key>${xml(key)}</key><string>${xml(value)}</string>`)
      .join("")}</dict>`,
    "<key>RunAtLoad</key><true/>",
    "<key>KeepAlive</key><true/>",
    "<key>AbandonProcessGroup</key><true/>",
    "<key>ThrottleInterval</key><integer>1</integer>",
    "<key>Umask</key><integer>63</integer>",
    `<key>StandardOutPath</key><string>${xml(log)}</string>`,
    `<key>StandardErrorPath</key><string>${xml(log)}</string>`,
    "</dict></plist>",
    "",
  ].join("\n");

export function smolvmServeUnit(input: SmolvmServeUnitInput): SmolvmServeUnit {
  const program = [path.join(input.engine, HOST_SMOLVM.BINARY), ...smolvmServeArgs(input.places)];
  const env = smolvmServeEnvironment(input);
  const folder = path.join(input.home, ...UNIT_FOLDER[input.route]);

  return input.route === SMOLVM_SERVE_ROUTE.LAUNCHD
    ? {
        path: path.join(folder, `${SMOLVM_SERVE_SERVICE.LAUNCH_AGENT}.plist`),
        contents: launchAgent(program, env, input.log),
      }
    : {
        path: path.join(folder, SMOLVM_SERVE_SERVICE.UNIT),
        contents: systemdUnit(program, env),
      };
}

const exited = (command: string, args: readonly string[]) =>
  Effect.scoped(
    Effect.flatMap(
      ChildProcess.make(command, [...args], {
        stdin: "ignore",
        stdout: "ignore",
        stderr: "pipe",
      }),
      (handle) =>
        Effect.all(
          [
            Effect.map(handle.exitCode, Number),
            Stream.runFold(
              Stream.decodeText(handle.stderr),
              () => "",
              (kept, text) => (kept + text).slice(-STDERR_TAIL),
            ),
          ],
          { concurrency: 2 },
        ),
    ),
  );

const printed = (command: string, args: readonly string[]) =>
  Effect.scoped(
    Effect.flatMap(
      ChildProcess.make(command, [...args], {
        stdin: "ignore",
        stdout: "pipe",
        stderr: "ignore",
      }),
      (handle) =>
        Effect.all(
          [Effect.map(handle.exitCode, Number), Stream.mkString(Stream.decodeText(handle.stdout))],
          { concurrency: 2 },
        ),
    ),
  );

const ran = (command: string, args: readonly string[]) =>
  Effect.flatMap(exited(command, args), ([code, stderr]) =>
    code === 0
      ? Effect.void
      : Effect.fail(`${command} ${args.join(" ")} exited ${code}: ${stderr.trim()}`),
  );

const succeeds = (command: string, args: readonly string[]) =>
  exited(command, args).pipe(
    Effect.map(([code]) => code === 0),
    Effect.orElseSucceed(() => false),
  );

const ownerOnlyFolder = Effect.fnUntraced(function* (folder: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  yield* fileSystem.makeDirectory(folder, { recursive: true, mode: OWNER_ONLY });
  yield* fileSystem.chmod(folder, OWNER_ONLY);
});

const homeFolders = Effect.fnUntraced(function* (places: SmolvmPlaces) {
  yield* ownerOnlyFolder(places.state);
  yield* ownerOnlyFolder(places.socketFolder);
  yield* ownerOnlyFolder(places.docker);
});

export const smolvmServeFolders = Effect.fnUntraced(function* (places: SmolvmPlaces) {
  yield* homeFolders(places);

  if (places.chosenVmFolder !== undefined) {
    const fileSystem = yield* FileSystem.FileSystem;

    const standing = yield* fileSystem.stat(places.chosenVmFolder).pipe(
      Effect.map((info) => info.type === "Directory"),
      Effect.orElseSucceed(() => false),
    );

    if (!standing)
      return yield* Effect.fail(new SmolvmVmFolderMissing({ folder: places.chosenVmFolder }));
    yield* ownerOnlyFolder(places.vmFiles);
  }

  yield* ownerOnlyFolder(places.cacheDisks);
});

const templatesCopied = Effect.fnUntraced(function* (smolvm: string, engine: string) {
  const fileSystem = yield* FileSystem.FileSystem;

  const templates = (yield* fileSystem.readDirectory(smolvm)).filter(
    (name) => path.extname(name) === TEMPLATE_ARCHIVE,
  );

  for (const name of templates) {
    const target = path.join(engine, name);

    if (yield* fileSystem.exists(target)) continue;
    const partial = `${target}${PARTIAL}`;
    yield* fileSystem.copyFile(path.join(smolvm, name), partial);
    yield* fileSystem.rename(partial, target);
  }
});

const engineCopied = Effect.fnUntraced(function* (smolvm: string, places: SmolvmPlaces) {
  const fileSystem = yield* FileSystem.FileSystem;
  const engine = path.join(places.engines, SMOLVM_VERSION);

  if (yield* fileSystem.exists(engine)) {
    yield* Effect.ignore(templatesCopied(smolvm, engine));

    return engine;
  }

  const partial = `${engine}${PARTIAL}`;
  yield* fileSystem.remove(partial, { recursive: true, force: true });
  yield* fileSystem.makeDirectory(partial, { recursive: true, mode: OWNER_ONLY });
  yield* fileSystem.copy(path.join(smolvm, HOST_SMOLVM.LIB), path.join(partial, HOST_SMOLVM.LIB));
  yield* fileSystem.copyFile(
    path.join(smolvm, HOST_SMOLVM.BINARY),
    path.join(partial, HOST_SMOLVM.BINARY),
  );
  yield* fileSystem.chmod(path.join(partial, HOST_SMOLVM.BINARY), 0o755);
  yield* templatesCopied(smolvm, partial);
  yield* fileSystem.rename(partial, engine);

  return engine;
});

const enginesPruned = Effect.fnUntraced(function* (places: SmolvmPlaces) {
  const fileSystem = yield* FileSystem.FileSystem;
  const [code, table] = yield* printed("ps", PROCESSES);

  if (code !== 0) return;
  const kept = yield* Effect.orElseSucceed(fileSystem.readDirectory(places.engines), () => []);

  for (const name of kept) {
    const engine = path.join(places.engines, name);

    if (name !== SMOLVM_VERSION && !table.includes(`${engine}${path.sep}`))
      yield* fileSystem.remove(engine, { recursive: true, force: true });
  }
});

export const smolvmEngineServed = Effect.fnUntraced(function* (input: {
  readonly smolvm: string;
  readonly stateRoot: string;
}) {
  const fileSystem = yield* FileSystem.FileSystem;
  const places = smolvmPlaces(input.stateRoot);
  yield* homeFolders(places);
  const engine = yield* engineCopied(input.smolvm, places);
  const partial = `${places.serveEngine}${PARTIAL}`;
  yield* fileSystem.writeFileString(partial, SMOLVM_VERSION);
  yield* fileSystem.rename(partial, places.serveEngine);
  yield* Effect.ignore(enginesPruned(places).pipe(Effect.timeoutOption(PRUNE_WITHIN)));

  return engine;
});

const launchdLoaded = Effect.fnUntraced(function* (
  unit: SmolvmServeUnit,
  target: { readonly domain: string; readonly job: string },
  changed: boolean,
) {
  const registered = yield* succeeds("launchctl", ["print", target.job]);

  if (registered && changed) yield* ran("launchctl", ["bootout", target.job]);

  if (!registered || changed) yield* ran("launchctl", ["bootstrap", target.domain, unit.path]);
});

const systemdLoaded = Effect.fnUntraced(function* (changed: boolean) {
  if (changed) {
    yield* ran("systemctl", ["--user", "daemon-reload"]);
    yield* ran("systemctl", ["--user", "enable", SMOLVM_SERVE_SERVICE.UNIT]);
    yield* ran("systemctl", ["--user", "restart", SMOLVM_SERVE_SERVICE.UNIT]);

    return;
  }

  if (yield* succeeds("systemctl", ["--user", "is-active", "--quiet", SMOLVM_SERVE_SERVICE.UNIT]))
    return;
  yield* ran("systemctl", ["--user", "enable", "--now", SMOLVM_SERVE_SERVICE.UNIT]);
});

export const smolvmServeInstalled = Effect.fnUntraced(function* (install: SmolvmServeInstall) {
  const fileSystem = yield* FileSystem.FileSystem;
  const places = yield* smolvmPlacesRead(install.stateRoot);
  yield* smolvmServeFolders(places);
  const engine = yield* engineCopied(install.smolvm, places);

  const unit = smolvmServeUnit({
    route: install.route,
    home: install.home,
    engine,
    places,
    log: install.log,
  });

  const kept = yield* Effect.orElseSucceed(fileSystem.readFileString(unit.path), () => undefined);
  const changed = kept !== unit.contents;

  if (changed) {
    yield* fileSystem.makeDirectory(path.dirname(unit.path), { recursive: true });
    yield* fileSystem.makeDirectory(path.dirname(install.log), { recursive: true });
    yield* fileSystem.writeFileString(unit.path, unit.contents);
  }

  if (install.route === SMOLVM_SERVE_ROUTE.SYSTEMD) return yield* systemdLoaded(changed);
  const domain = `gui/${install.uid}`;

  yield* launchdLoaded(
    unit,
    { domain, job: `${domain}/${SMOLVM_SERVE_SERVICE.LAUNCH_AGENT}` },
    changed,
  );
});

export const smolvmServeRestarted = Effect.fnUntraced(function* (
  places: SmolvmPlaces,
  bootId: string,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const kept = yield* Effect.orElseSucceed(fileSystem.readFileString(places.serveSeen), () => "");
  yield* fileSystem.writeFileString(places.serveSeen, bootId);

  return kept !== bootId;
});
