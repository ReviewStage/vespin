import { randomUUID } from "node:crypto";
import { SANDBOX_PROVIDER } from "@repo/wire";
import {
  type CommandResult,
  defineProvider,
  type InstanceInfo,
  type Provider,
  type ProviderInstance,
  type RunCommandOptions,
} from "computesdk";
import { Option, Predicate, Schema } from "effect";
import { commandWords } from "../command-line.js";
import type {
  SandboxFileBytes,
  SandboxSessionReader,
  SnapshotCreatedReader,
} from "../compute-sandbox.js";
import {
  abortedWith,
  COMMAND_SIGNAL,
  type CommandSignal,
  type NativeCommands,
  type NativeProcess,
  onInstance,
} from "../native-commands.js";
import {
  type CommandAsk,
  type CommandRun,
  type DetachedCommandAsk,
  SANDBOX_STATUS,
  type SandboxFile,
  type SandboxSource,
  type SandboxStatus,
} from "../vocabulary.js";

export const MEMORY_PROVIDER = SANDBOX_PROVIDER.VERCEL;

export const MEMORY_CALL = {
  CREATE: "create",
  GET: "get",
  INFO: "info",
  RESUME: "resume",
  DESTROY: "destroy",
  RUN: "run",
  START: "start",
  INPUT: "input",
  READ: "read",
  KILL: "kill",
  WRITE: "write",
  READ_FILE: "read-file",
  SNAPSHOT: "snapshot",
  TOUCH: "touch",
  VOLUME: "volume",
} as const;

export type MemoryCall = (typeof MEMORY_CALL)[keyof typeof MEMORY_CALL];

export interface MemoryRefusal {
  readonly status?: number;
  readonly message: string;
  readonly limit?: string;
  readonly retryable?: boolean;
  readonly retryAfterSeconds?: number;
}

export interface MemorySandboxRecord {
  readonly name: string;
  status: SandboxStatus;
  failed?: boolean;
  running: string;
  tags: Readonly<Record<string, string>>;
  snapshotId: string | undefined;
  readonly persistent: boolean;
  createdAt: number;
  readonly from: SandboxSource;
  readonly vcpus: number | undefined;
  readonly env: Readonly<Record<string, string>>;
  expiresAt: number | undefined;
  readonly mounts: Readonly<Record<string, string>>;
}

export interface MemoryCommand {
  readonly id: string;
  readonly name: string;
  readonly running: string;
  readonly tags: Readonly<Record<string, string>>;
  readonly ask: CommandAsk | DetachedCommandAsk;
  readonly detached: boolean;
  exit: number | null;
  stdout: string;
  stderr: string;
  readonly signals: CommandSignal[];
  readonly input: string[];
}

export const MEMORY_SNAPSHOT_STATUS = {
  PENDING: "pending",
  READY: "ready",
  FAILED: "failed",
} as const;

export type MemorySnapshotStatus =
  (typeof MEMORY_SNAPSHOT_STATUS)[keyof typeof MEMORY_SNAPSHOT_STATUS];

export interface MemorySnapshot {
  readonly id: string;
  readonly name: string;
  readonly running: string;
  readonly source: string | undefined;
  status: MemorySnapshotStatus;
}

export interface MemorySandboxHooks {
  readonly run?: (
    command: MemoryCommand,
    sandbox: MemorySandboxRecord,
  ) => CommandRun | undefined | Promise<CommandRun | undefined>;
  readonly start?: (command: MemoryCommand, sandbox: MemorySandboxRecord) => void | Promise<void>;
  readonly output?: (command: MemoryCommand) => void | Promise<void>;
  readonly outlives?: (command: MemoryCommand, sent: CommandSignal) => boolean;
  readonly creating?: (label: string) => Promise<void>;
  readonly execs?: (
    command: string,
    options: RunCommandOptions | undefined,
  ) => Promise<CommandResult>;
  readonly destroying?: (name: string) => Promise<void>;
  readonly refuse?: (
    call: MemoryCall,
    name: string,
    ask?: DetachedCommandAsk,
  ) => MemoryRefusal | undefined;
  readonly written?: (file: SandboxFile) => void;
  readonly snapshotLeaves?: SandboxStatus;
  readonly snapshotKeepsSource?: boolean;
  readonly snapshotsPending?: boolean;
  readonly idOf?: (label: string) => string;
  readonly restoreKeepsSize?: boolean;
  readonly planSized?: boolean;
  readonly machines?: number;
  readonly unseen?: (name: string) => boolean;
  readonly fixedLifetime?: boolean;
  readonly keepsNoSnapshots?: boolean;
  readonly pauses?: boolean;
  readonly pauseKeepsMemory?: boolean;
  readonly routedAt?: (name: string, port: number) => string;
}

export const MEMORY_PORT_ACCESS = {
  PUBLIC: "public",
  PRIVATE: "private",
} as const;

export type MemoryPortAccess = (typeof MEMORY_PORT_ACCESS)[keyof typeof MEMORY_PORT_ACCESS];

export interface MemoryPublishedPort {
  readonly name: string;
  readonly port: number;
  readonly access: MemoryPortAccess;
  readonly token: string | undefined;
}

export interface MemorySandboxState {
  readonly sandboxes: Map<string, MemorySandboxRecord>;
  readonly made: MemorySandboxRecord[];
  readonly commands: MemoryCommand[];
  readonly files: { readonly name: string; readonly running: string; readonly file: SandboxFile }[];
  readonly snapshots: MemorySnapshot[];
  readonly goneSnapshots: Set<string>;
  readonly stopped: { readonly name: string; readonly running: string }[];
  readonly deleted: string[];
  readonly resumed: { readonly name: string; readonly running: string }[];
  readonly touched: { readonly name: string; readonly running: string }[];
  readonly sent: string[];
  readonly started: { last: number };
  readonly sessions: { opened: number };
  readonly published: MemoryPublishedPort[];
  readonly volumes: Set<string>;
  readonly deletedVolumes: string[];
}

interface MemoryHandle {
  readonly name: string;
}

interface MemoryFiles {
  readonly write: (handle: MemoryHandle, files: readonly SandboxFile[]) => void;
  readonly read: (handle: MemoryHandle, path: string, maxBytes: number) => Uint8Array | undefined;
}

class MemoryBox implements MemoryHandle {
  constructor(
    readonly name: string,
    readonly files: MemoryFiles,
  ) {}
}

const ANSWER = {
  PAYMENT_REQUIRED: 402,
  NOT_FOUND: 404,
  NAME_TAKEN: 409,
  GONE: 410,
} as const;

const EXIT_OF_SIGNAL = {
  [COMMAND_SIGNAL.TERM]: 143,
  [COMMAND_SIGNAL.KILL]: 137,
} as const satisfies Record<CommandSignal, number>;

const KILLED_EXIT = EXIT_OF_SIGNAL[COMMAND_SIGNAL.TERM];

const SNAPSHOT_NOT_FOUND = "snapshot_not_found";

const MACHINES_IN_USE = {
  LIMIT: "machines",
  SAID: "every machine the plan allows is in use",
} as const;

const sizedOf = Schema.decodeUnknownOption(Schema.Struct({ vcpus: Schema.Number }));

const EXEC_ARGUMENT_BYTES = 131_072;

const memorySessionOfInfo = Schema.decodeUnknownOption(Schema.Struct({ session: Schema.String }));

const MEMORY_SNAPSHOT_CREATED = "created";

const memorySnapshotOf = Schema.decodeUnknownOption(Schema.Struct({ status: Schema.String }));

function refusal(
  status: number | undefined,
  message: string,
  said: Pick<MemoryRefusal, "limit" | "retryable" | "retryAfterSeconds"> = {},
): Error {
  const answered = status ?? (said.limit === undefined ? undefined : ANSWER.PAYMENT_REQUIRED);
  const words = answered === undefined ? message : `Status code ${answered} is not ok: ${message}`;

  return Object.assign(
    new Error(words),
    answered === undefined ? {} : { status: answered },
    said.limit === undefined ? {} : { code: said.limit },
    said.retryable === undefined ? {} : { retryable: said.retryable },
    said.retryAfterSeconds === undefined ? {} : { retryAfterSeconds: said.retryAfterSeconds },
  );
}

function snapshotMissing(): Error {
  return Object.assign(refusal(ANSWER.NOT_FOUND, "snapshot not found"), {
    code: SNAPSHOT_NOT_FOUND,
  });
}

function upCount(state: MemorySandboxState): number {
  return [...state.sandboxes.values()].filter((each) => each.status === SANDBOX_STATUS.RUNNING)
    .length;
}

export const memorySessionOf: SandboxSessionReader = (_instance, info) =>
  Option.getOrUndefined(memorySessionOfInfo(info.metadata))?.session;

export const memorySnapshotCreated: SnapshotCreatedReader = (taken) =>
  Option.getOrUndefined(memorySnapshotOf(taken.metadata))?.status === MEMORY_SNAPSHOT_CREATED;

function infoStatusOf(record: MemorySandboxRecord): InstanceInfo["status"] {
  if (record.failed === true) return "error";

  return record.status === SANDBOX_STATUS.STOPPED ? "stopped" : "running";
}

function counter(prefix: string): () => string {
  let next = 0;

  return () => {
    next += 1;

    return `${prefix}${next}`;
  };
}

export function memoryCreatedAt(state: MemorySandboxState, now: number): number {
  state.started.last = Math.max(now, state.started.last + 1);

  return state.started.last;
}

export function memorySessionOpened(state: MemorySandboxState): string {
  const taken = new Set(state.made.map((each) => each.running));
  let session: string;

  do {
    state.sessions.opened += 1;
    session = `sbx_session_${state.sessions.opened}`;
  } while (taken.has(session));

  return session;
}

export interface MemoryProviderOptions {
  readonly state: MemorySandboxState;
  readonly hooks: MemorySandboxHooks;
  readonly now: () => number;
}

export interface MemoryProvider {
  readonly provider: Provider;
  readonly commands: NativeCommands;
}

export function memoryProvider({ state, hooks, now }: MemoryProviderOptions): MemoryProvider {
  const nextCommand = counter("cmd_");
  const nextToken = counter("ibp_memory_");

  const publishedUrl = (
    name: string,
    ask: { readonly port: number; readonly public?: boolean; readonly newToken?: boolean },
  ) => {
    const standing = state.published.findLast(
      (each) => each.name === name && each.port === ask.port,
    );

    const access =
      ask.public === true
        ? MEMORY_PORT_ACCESS.PUBLIC
        : ask.public === false || ask.newToken === true
          ? MEMORY_PORT_ACCESS.PRIVATE
          : (standing?.access ?? MEMORY_PORT_ACCESS.PUBLIC);

    const minted =
      access === MEMORY_PORT_ACCESS.PRIVATE &&
      (ask.newToken === true || standing?.access !== MEMORY_PORT_ACCESS.PRIVATE);

    const token = minted ? nextToken() : standing?.token;
    state.published.push({ name, port: ask.port, access, token });
    const url = hooks.routedAt?.(name, ask.port) ?? `https://${name}-${ask.port}.memory`;

    if (access === MEMORY_PORT_ACCESS.PUBLIC) return url;

    if (!minted) throw new Error(`port ${ask.port} of ${name} is already private`);
    const tokened = new URL(url);
    tokened.searchParams.set("_token", token ?? "");

    return tokened.href;
  };

  const files = new Map<string, Map<string, string>>();

  const thrown = (refusing: MemoryRefusal | undefined) => {
    if (refusing !== undefined) {
      throw refusal(refusing.status, refusing.message, {
        ...(refusing.limit === undefined ? undefined : { limit: refusing.limit }),
        ...(refusing.retryable === undefined ? undefined : { retryable: refusing.retryable }),
        ...(refusing.retryAfterSeconds === undefined
          ? undefined
          : { retryAfterSeconds: refusing.retryAfterSeconds }),
      });
    }
  };

  const refused = (call: MemoryCall, name: string, ask?: DetachedCommandAsk) => {
    thrown(hooks.refuse?.(call, name, ask));
  };

  const notFound = (call: MemoryCall, name: string) => {
    const refusing = hooks.refuse?.(call, name);

    if (refusing?.status === ANSWER.NOT_FOUND) return true;
    thrown(refusing);

    return !state.sandboxes.has(name);
  };

  const recordOf = (handle: MemoryHandle) => {
    const record = state.sandboxes.get(handle.name);

    if (record === undefined) throw refusal(ANSWER.NOT_FOUND, "no such sandbox");

    return record;
  };

  const upOf = (handle: MemoryHandle) => {
    const record = recordOf(handle);

    if (record.status !== SANDBOX_STATUS.RUNNING) {
      throw refusal(ANSWER.GONE, "the sandbox has stopped");
    }

    return record;
  };

  const filesOf = (record: MemorySandboxRecord) => {
    const kept = files.get(record.running) ?? new Map<string, string>();
    files.set(record.running, kept);

    return kept;
  };

  const inherited = new Map<string, readonly SandboxFile[]>();
  const snapshotFiles = new Map<string, readonly SandboxFile[]>();

  const filesIn = (running: string): readonly SandboxFile[] => [
    ...(inherited.get(running) ?? []),
    ...state.files.filter((each) => each.running === running).map((each) => each.file),
  ];

  const boxFiles: MemoryFiles = {
    write: (handle, written) => {
      refused(MEMORY_CALL.WRITE, handle.name);
      const record = upOf(handle);

      for (const file of written) {
        state.files.push({ name: record.name, running: record.running, file });
        hooks.written?.(file);
      }
    },
    read: (handle, path, maxBytes) => {
      refused(MEMORY_CALL.READ_FILE, handle.name);

      return filesIn(upOf(handle).running)
        .findLast((file) => file.path === path)
        ?.contents.slice(0, maxBytes);
    },
  };

  const boxOf = (name: string) => new MemoryBox(name, boxFiles);

  const paused = (record: MemorySandboxRecord) => {
    record.status = SANDBOX_STATUS.STOPPED;
    state.stopped.push({ name: record.name, running: record.running });
  };

  const stop = (record: MemorySandboxRecord) => {
    paused(record);

    for (const each of state.commands) {
      if (each.running === record.running && each.exit === null) each.exit = KILLED_EXIT;
    }
  };

  const waiting = new Map<MemoryCommand, Set<() => void>>();

  const commandMade = (
    record: MemorySandboxRecord,
    ask: CommandAsk | DetachedCommandAsk,
    detached: boolean,
  ): MemoryCommand => {
    let exit: number | null = null;

    const made: MemoryCommand = {
      id: nextCommand(),
      name: record.name,
      running: record.running,
      tags: record.tags,
      ask,
      detached,
      get exit() {
        return exit;
      },
      set exit(code) {
        exit = code;

        for (const settle of waiting.get(made) ?? []) settle();
      },
      stdout: "",
      stderr: "",
      signals: [],
      input: [],
    };

    state.commands.push(made);

    return made;
  };

  const exitOf = (made: MemoryCommand, signal: AbortSignal) =>
    abortedWith(
      signal,
      new Promise<number>((resolve) => {
        const settle = () => {
          if (made.exit === null) return;
          waiting.get(made)?.delete(settle);
          resolve(made.exit);
        };

        waiting.set(made, (waiting.get(made) ?? new Set()).add(settle));
        settle();
      }),
    );

  const finished = async (made: MemoryCommand, record: MemorySandboxRecord) => {
    const answered = (await hooks.run?.(made, record)) ?? { exitCode: 0, stdout: "", stderr: "" };
    const done = made.exit === null ? answered : { ...answered, exitCode: made.exit };
    made.exit = done.exitCode;
    made.stdout = done.stdout;
    made.stderr = done.stderr;
    made.exit = done.exitCode;
  };

  const sentOf = (ask: DetachedCommandAsk) => {
    const line = commandWords(ask).join(" ");
    state.sent.push(line);

    if (Buffer.byteLength(line) > EXEC_ARGUMENT_BYTES) {
      throw refusal(undefined, "start command: fork/exec /bin/sh: argument list too long");
    }
  };

  const processOf = (made: MemoryCommand, finishing?: Promise<void>): NativeProcess => ({
    id: made.id,
    ended: async (_within, signal) => {
      refused(MEMORY_CALL.READ, made.name);

      if (made.exit === null && finishing === undefined) return Option.none();
      await Promise.race([exitOf(made, signal), finishing ?? Promise.resolve()]);

      return Option.some(await exitOf(made, signal));
    },
    output: async () => {
      refused(MEMORY_CALL.READ, made.name);
      await hooks.output?.(made);

      return { stdout: made.stdout, stderr: made.stderr };
    },
    signaled: async (sent) => {
      refused(MEMORY_CALL.KILL, made.name);
      made.signals.push(sent);

      if (made.exit === null && hooks.outlives?.(made, sent) !== true) {
        made.exit = EXIT_OF_SIGNAL[sent];
      }
    },
    stdin: {
      written: async (bytes) => {
        refused(MEMORY_CALL.INPUT, made.name);
        made.input.push(new TextDecoder().decode(bytes));
      },
      closed: async () => undefined,
    },
    released: () => undefined,
  });

  const commands: NativeCommands<MemoryHandle> = {
    stdin: true,
    run: async (handle, { ask }) => {
      const record = upOf(handle);
      refused(MEMORY_CALL.RUN, record.name);
      sentOf({ ...ask, sudo: false });
      const made = commandMade(record, ask, false);

      return processOf(made, finished(made, record));
    },
    start: async (handle, ask) => {
      const record = upOf(handle);
      refused(MEMORY_CALL.START, record.name, ask);
      sentOf(ask);
      const made = commandMade(record, ask, true);
      await hooks.start?.(made, record);

      return processOf(made);
    },
    attach: async (handle, id) => {
      const record = upOf(handle);

      const made = state.commands.find(
        (each) =>
          each.id === id &&
          (hooks.pauses === true ? each.name === record.name : each.running === record.running),
      );

      if (made === undefined) throw refusal(ANSWER.NOT_FOUND, "no such command");

      return processOf(made);
    },
  };

  const runCommand = async (
    handle: MemoryHandle,
    command: string,
    options?: RunCommandOptions,
  ): Promise<CommandResult> => {
    upOf(handle);
    state.sent.push(command);

    if (hooks.execs !== undefined) return hooks.execs(command, options);

    throw new Error("the memory provider runs commands through its native commands");
  };

  const resumed = (record: MemorySandboxRecord) => {
    refused(MEMORY_CALL.RESUME, record.name);

    if (record.status === SANDBOX_STATUS.RUNNING) return record;

    if (record.snapshotId !== undefined && state.goneSnapshots.has(record.snapshotId)) {
      throw snapshotMissing();
    }

    const kept = filesIn(record.running);
    record.status = SANDBOX_STATUS.RUNNING;
    record.running = memorySessionOpened(state);
    inherited.set(record.running, kept);
    state.resumed.push({ name: record.name, running: record.running });

    return record;
  };

  const infoOf = (handle: MemoryHandle): InstanceInfo => {
    const record = recordOf(handle);

    return {
      id: record.name,
      provider: MEMORY_PROVIDER,
      status: infoStatusOf(record),
      createdAt: new Date(record.createdAt),
      timeout: record.expiresAt === undefined ? 0 : record.expiresAt - record.createdAt,
      metadata: { ...record.tags, session: record.running },
    };
  };

  const provider = defineProvider<MemoryHandle>({
    name: MEMORY_PROVIDER,
    sizes: (_config, profile, options) => {
      if (hooks.planSized === true) {
        return { status: "unsupported", reason: "every sandbox is placed at the plan's size" };
      }

      return hooks.restoreKeepsSize === true && options?.snapshotId !== undefined
        ? { status: "unsupported", reason: "a restore keeps its snapshot's size" }
        : { status: "supported", nativeOptions: { vcpus: profile.vcpus } };
    },
    methods: {
      instances: {
        create: async (_config, options) => {
          const label = options?.name ?? "";
          await hooks.creating?.(label);
          refused(MEMORY_CALL.CREATE, label);
          const name = hooks.idOf?.(label) ?? label;

          if (hooks.machines !== undefined && upCount(state) >= hooks.machines) {
            throw refusal(undefined, MACHINES_IN_USE.SAID, { limit: MACHINES_IN_USE.LIMIT });
          }

          if (state.sandboxes.has(name)) throw refusal(ANSWER.NAME_TAKEN, "the name is taken");
          const snapshotId = options?.snapshotId;

          if (snapshotId !== undefined && state.goneSnapshots.has(snapshotId)) {
            throw snapshotMissing();
          }

          const vcpus = Option.getOrUndefined(sizedOf(options))?.vcpus;
          const createdAt = memoryCreatedAt(state, now());

          const made: MemorySandboxRecord = {
            name,
            status: SANDBOX_STATUS.RUNNING,
            running: memorySessionOpened(state),
            tags: { ...options?.metadata },
            snapshotId: undefined,
            persistent: true,
            createdAt,
            from: snapshotId === undefined ? { blank: true } : { snapshotId },
            vcpus,
            env: { ...options?.envs },
            expiresAt: options?.timeout === undefined ? undefined : createdAt + options.timeout,
            mounts: Object.fromEntries(
              (options?.volumes ?? []).map((mount) => [
                mount.mountPath,
                Predicate.isString(mount.volume) ? mount.volume : (mount.volume.name ?? ""),
              ]),
            ),
          };

          if (snapshotId !== undefined) {
            inherited.set(made.running, snapshotFiles.get(snapshotId) ?? []);
          }

          state.sandboxes.set(name, made);
          state.made.push(made);

          return { instance: boxOf(name), instanceId: name };
        },
        getById: async (_config, name) =>
          notFound(MEMORY_CALL.GET, name) || hooks.unseen?.(name) === true
            ? null
            : { instance: boxOf(name), instanceId: name },
        list: async () =>
          [...state.sandboxes.keys()].map((name) => ({ instance: boxOf(name), instanceId: name })),
        destroy: async (_config, name) => {
          await hooks.destroying?.(name);

          if (notFound(MEMORY_CALL.DESTROY, name)) return;
          const record = recordOf({ name });

          if (record.status === SANDBOX_STATUS.RUNNING) stop(record);
          state.sandboxes.delete(name);
          state.deleted.push(name);
        },
        runCommand,
        ...(hooks.pauses === true
          ? {
              pause: async (handle: MemoryHandle) => {
                paused(recordOf(handle));
              },
              resume: async (handle: MemoryHandle) => {
                resumed(recordOf(handle));
              },
              pauseCapabilities: { memory: hooks.pauseKeepsMemory === true },
            }
          : undefined),
        getInfo: async (handle) => {
          refused(MEMORY_CALL.INFO, handle.name);

          return infoOf(handle);
        },
        replacesUrlTokens: true,
        getUrl: async (handle, ask) => publishedUrl(upOf(handle).name, ask),
        ...(hooks.fixedLifetime === true
          ? undefined
          : {
              extendLifetime: async (handle: MemoryHandle, ms: number) => {
                refused(MEMORY_CALL.TOUCH, handle.name);
                const record = upOf(handle);
                record.expiresAt = now() + ms;
                state.touched.push({ name: record.name, running: record.running });
              },
            }),
        lifetime: {},
        filesystem: {
          readFile: async (handle, path) => filesOf(resumed(recordOf(handle))).get(path) ?? "",
          writeFile: async (handle, path, content) => {
            refused(MEMORY_CALL.WRITE, upOf(handle).name);
            filesOf(upOf(handle)).set(path, content);
          },
          mkdir: async () => undefined,
          readdir: async () => [],
          exists: async (handle, path) => filesOf(upOf(handle)).has(path),
          remove: async (handle, path) => {
            filesOf(upOf(handle)).delete(path);
          },
        },
      },
      ...(hooks.keepsNoSnapshots === true
        ? undefined
        : {
            snapshot: {
              create: async (_config, name, options) => {
                refused(MEMORY_CALL.SNAPSHOT, name);
                const record = upOf({ name });
                const id = `snap_${randomUUID()}`;

                state.snapshots.push({
                  id,
                  name: record.name,
                  running: record.running,
                  source: options?.name,
                  status:
                    hooks.snapshotsPending === true
                      ? MEMORY_SNAPSHOT_STATUS.PENDING
                      : MEMORY_SNAPSHOT_STATUS.READY,
                });
                snapshotFiles.set(id, filesIn(record.running));
                record.snapshotId = id;

                const taken = { id, metadata: { status: MEMORY_SNAPSHOT_CREATED } };

                if (hooks.snapshotKeepsSource === true) return taken;
                stop(record);
                record.status = hooks.snapshotLeaves ?? SANDBOX_STATUS.STOPPED;

                return taken;
              },
              list: async (_config, options) =>
                state.snapshots
                  .filter(
                    (each) => options?.instanceId === undefined || each.name === options.instanceId,
                  )
                  .filter((each) => !state.goneSnapshots.has(each.id))
                  .map((each) => ({
                    id: each.id,
                    metadata: {
                      ...(each.source === undefined ? undefined : { name: each.source }),
                      status: each.status,
                    },
                  })),
              waitUntilReady: async (_config, snapshotId) => {
                const taken = state.snapshots.find((each) => each.id === snapshotId);

                if (taken?.status !== MEMORY_SNAPSHOT_STATUS.READY) {
                  throw refusal(undefined, `snapshot ${snapshotId} is not ready`);
                }
              },
              delete: async (_config, snapshotId) => {
                state.goneSnapshots.add(snapshotId);
              },
              capabilities: {
                scope: "rootfs",
                memory: false,
                readiness: hooks.snapshotsPending === true ? "eventual" : "immediate",
                ...(hooks.snapshotKeepsSource === true
                  ? { destroysSource: false, source: "kept" }
                  : { destroysSource: true, source: "stopped" }),
              },
            },
          }),
      volume: {
        create: async (_config, options) => {
          refused(MEMORY_CALL.VOLUME, options.name);
          state.volumes.add(options.name);

          return { id: options.name, name: options.name };
        },
        get: async (_config, name) => {
          refused(MEMORY_CALL.VOLUME, name);

          return state.volumes.has(name) ? { id: name, name } : null;
        },
        list: async () => [...state.volumes].map((name) => ({ id: name, name })),
        delete: async (_config, name) => {
          refused(MEMORY_CALL.VOLUME, name);

          if (!state.volumes.delete(name)) throw refusal(ANSWER.NOT_FOUND, "drive not found");
          state.deletedVolumes.push(name);
        },
      },
    },
  })({});

  return { provider, commands: onInstance(commands) };
}

function memoryBoxOf(instance: Pick<ProviderInstance, "getInstance">): MemoryBox {
  const box: unknown = instance.getInstance();

  if (!(box instanceof MemoryBox)) throw new Error("not a memory sandbox");

  return box;
}

export function memoryInstanceName(instance: Pick<ProviderInstance, "getInstance">): string {
  return memoryBoxOf(instance).name;
}

export const memoryFileBytes: SandboxFileBytes = {
  write: async (instance, files) => memoryBoxOf(instance).files.write(memoryBoxOf(instance), files),
  stage: async (instance, files) => {
    memoryBoxOf(instance).files.write(memoryBoxOf(instance), files);

    return ":";
  },
  read: async (instance, path, maxBytes) =>
    memoryBoxOf(instance).files.read(memoryBoxOf(instance), path, maxBytes),
};
