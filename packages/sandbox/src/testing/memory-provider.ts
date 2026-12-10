import { randomUUID } from "node:crypto";
import { SANDBOX_PROVIDER } from "@repo/wire";
import {
  type CommandResult,
  defineProvider,
  type InstanceInfo,
  type Provider,
  type ProviderInstance,
  REPLY_END,
  REPLY_MARKER,
} from "computesdk";
import { Option, Predicate, Schema } from "effect";
import { commandWords } from "../command-line.js";
import type {
  SandboxFileBytes,
  SandboxSessionReader,
  SandboxStateReader,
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
import { answeredRefusal, type ProviderRefusal, REFUSAL } from "../refusal.js";
import {
  type CommandAsk,
  type CommandRun,
  type DetachedCommandAsk,
  SANDBOX_STATUS,
  type SandboxFile,
  type SandboxSource,
  type SandboxStatus,
  UP_STATUSES,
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
  READ: "read",
  KILL: "kill",
  WRITE: "write",
  READ_FILE: "read-file",
  SNAPSHOT: "snapshot",
  VOLUME: "volume",
} as const;

export type MemoryCall = (typeof MEMORY_CALL)[keyof typeof MEMORY_CALL];

export interface MemoryRefusal {
  readonly status?: number;
  readonly message: string;
  readonly limit?: string;
  readonly retryable?: boolean;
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
  readonly lifetimeMs: number | undefined;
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
  readonly machines?: number;
  readonly wakesOnUse?: boolean;
  readonly unseen?: (name: string) => boolean;
  readonly keepsNoSnapshots?: boolean;
  readonly pauses?: boolean;
  readonly routedAt?: (name: string, port: number) => string;
  readonly extendsLifetime?: boolean;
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
  readonly sent: string[];
  readonly started: { last: number };
  readonly sessions: { opened: number };
  readonly shellTierJobs: MemoryShellTierJob[];
  readonly published: MemoryPublishedPort[];
  readonly volumes: Set<string>;
  readonly deletedVolumes: string[];
}

export interface MemoryShellTierJob {
  readonly id: string;
  readonly running: string;
  exit: number | null;
  readonly stdout: string;
  readonly stderr: string;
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
  NOT_FOUND: 404,
  NAME_TAKEN: 409,
  GONE: 410,
} as const;

const EXIT_OF_SIGNAL = {
  [COMMAND_SIGNAL.TERM]: 143,
  [COMMAND_SIGNAL.KILL]: 137,
} as const satisfies Record<CommandSignal, number>;

const KILLED_EXIT = EXIT_OF_SIGNAL[COMMAND_SIGNAL.TERM];

const MACHINES_IN_USE = {
  LIMIT: "machines",
  SAID: "every machine the plan allows is in use",
} as const;

const sizedOf = Schema.decodeUnknownOption(Schema.Struct({ vcpus: Schema.Number }));

const EXEC_ARGUMENT_BYTES = 131_072;

const SHELL_TIER_SCRIPT = /sh -c "\$\(printf '%s' '([A-Za-z0-9+/=]+)' \| base64 -d\)"$/u;

const SHELL_TIER_JOB = /\/\.computesdk\/jobs\/([A-Za-z0-9_-]+)"/u;

const SHELL_TIER_CURSOR = /tail -c \+(\d+) /u;

const SHELL_TIER_KILL = "printf 'SIG%s'";

const SaidSchema = Schema.Struct({
  limit: Schema.optionalKey(Schema.String),
  retryable: Schema.optionalKey(Schema.Boolean),
});

const saidOf = Schema.decodeUnknownOption(SaidSchema);

const MEMORY_STATE = {
  PENDING: "pending",
  RUNNING: "running",
  SUSPENDED: "suspended",
  STOPPING: "stopping",
  STOPPED: "stopped",
  FAILED: "failed",
} as const;

type MemoryState = (typeof MEMORY_STATE)[keyof typeof MEMORY_STATE];

const STATUS_OF_MEMORY_STATE = {
  [MEMORY_STATE.PENDING]: SANDBOX_STATUS.STARTING,
  [MEMORY_STATE.RUNNING]: SANDBOX_STATUS.RUNNING,
  [MEMORY_STATE.SUSPENDED]: SANDBOX_STATUS.RUNNING,
  [MEMORY_STATE.STOPPING]: SANDBOX_STATUS.STOPPING,
  [MEMORY_STATE.STOPPED]: SANDBOX_STATUS.STOPPED,
  [MEMORY_STATE.FAILED]: SANDBOX_STATUS.FAILED,
} as const satisfies Record<MemoryState, SandboxStatus>;

const MEMORY_STATE_OF_STATUS = {
  [SANDBOX_STATUS.STARTING]: MEMORY_STATE.PENDING,
  [SANDBOX_STATUS.RUNNING]: MEMORY_STATE.RUNNING,
  [SANDBOX_STATUS.STOPPING]: MEMORY_STATE.STOPPING,
  [SANDBOX_STATUS.STOPPED]: MEMORY_STATE.STOPPED,
  [SANDBOX_STATUS.FAILED]: MEMORY_STATE.FAILED,
} as const satisfies Record<SandboxStatus, MemoryState>;

const memoryStateOfInfo = Schema.decodeUnknownOption(
  Schema.Struct({ state: Schema.Literals(Object.values(MEMORY_STATE)) }),
);

const memorySessionOfInfo = Schema.decodeUnknownOption(Schema.Struct({ session: Schema.String }));

const MEMORY_SNAPSHOT_CREATED = "created";

const memorySnapshotOf = Schema.decodeUnknownOption(Schema.Struct({ status: Schema.String }));

function refusal(
  status: number | undefined,
  message: string,
  said: Pick<MemoryRefusal, "limit" | "retryable"> = {},
): Error {
  const answered = status === undefined ? message : `Status code ${status} is not ok: ${message}`;

  return Object.assign(new Error(answered), status === undefined ? {} : { status }, said);
}

function upCount(state: MemorySandboxState): number {
  return [...state.sandboxes.values()].filter((each) => UP_STATUSES.has(each.status)).length;
}

export const memoryStateOf: SandboxStateReader = (_instance, info) =>
  Option.getOrUndefined(
    Option.map(memoryStateOfInfo(info.metadata), ({ state }) => STATUS_OF_MEMORY_STATE[state]),
  );

export const memorySessionOf: SandboxSessionReader = (_instance, info) =>
  Option.getOrUndefined(memorySessionOfInfo(info.metadata))?.session;

export const memorySnapshotCreated: SnapshotCreatedReader = (taken) =>
  Option.getOrUndefined(memorySnapshotOf(taken.metadata))?.status === MEMORY_SNAPSHOT_CREATED;

export function memoryRefusal(cause: unknown): ProviderRefusal {
  const said = Option.getOrUndefined(saidOf(cause));

  if (said?.limit !== undefined) {
    return { code: REFUSAL.PLAN_LIMIT, retryable: false, limit: said.limit };
  }

  const answered = answeredRefusal(cause);

  return said?.retryable === undefined || answered.code !== REFUSAL.UNAVAILABLE
    ? answered
    : { ...answered, retryable: said.retryable };
}

function infoStatusOf(record: MemorySandboxRecord): InstanceInfo["status"] {
  if (record.failed === true || record.status === SANDBOX_STATUS.FAILED) return "error";

  return UP_STATUSES.has(record.status) ? "running" : "stopped";
}

function counter(prefix: string): () => string {
  let next = 0;

  return () => {
    next += 1;

    return `${prefix}${next}`;
  };
}

function answered(stdout: string, exitCode = 0, stderr = ""): CommandResult {
  return { stdout, stderr, exitCode, durationMs: 0 };
}

function replied(...lines: readonly string[]): CommandResult {
  return answered(`${lines.join("\n")}\n`);
}

function shellTierScriptOf(command: string): string | undefined {
  const encoded = SHELL_TIER_SCRIPT.exec(command)?.[1];

  return encoded === undefined ? undefined : Buffer.from(encoded, "base64").toString("utf8");
}

function framedLog(job: MemoryShellTierJob): Buffer {
  const frame = (tag: string, text: string) => {
    const bytes = Buffer.from(text, "utf8");

    return bytes.length === 0
      ? Buffer.alloc(0)
      : Buffer.concat([Buffer.from(`${tag}${bytes.length}\n`, "ascii"), bytes]);
  };

  return Buffer.concat([frame("O", job.stdout), frame("E", job.stderr)]);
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

    if (!UP_STATUSES.has(record.status)) {
      throw refusal(ANSWER.GONE, "the sandbox has stopped");
    }

    return record;
  };

  const filesOf = (record: MemorySandboxRecord) => {
    const kept = files.get(record.running) ?? new Map<string, string>();
    files.set(record.running, kept);

    return kept;
  };

  const boxFiles: MemoryFiles = {
    write: (handle, written) => {
      refused(MEMORY_CALL.WRITE, handle.name);
      const record = wokenOf(handle);

      for (const file of written) {
        state.files.push({ name: record.name, running: record.running, file });
        hooks.written?.(file);
      }
    },
    read: (handle, path, maxBytes) => {
      refused(MEMORY_CALL.READ_FILE, handle.name);
      const record = wokenOf(handle);

      return state.files
        .findLast((each) => each.running === record.running && each.file.path === path)
        ?.file.contents.slice(0, maxBytes);
    },
  };

  const boxOf = (name: string) => new MemoryBox(name, boxFiles);

  const stop = (record: MemorySandboxRecord) => {
    record.status = SANDBOX_STATUS.STOPPED;
    state.stopped.push({ name: record.name, running: record.running });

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
        made.input.push(new TextDecoder().decode(bytes));
      },
      closed: async () => undefined,
    },
    released: () => undefined,
  });

  const wokenOf = (handle: MemoryHandle) => {
    const asleep = recordOf(handle);

    if (hooks.wakesOnUse === true && asleep.status === SANDBOX_STATUS.STOPPED) {
      asleep.status = SANDBOX_STATUS.RUNNING;
    }

    return upOf(handle);
  };

  const commands: NativeCommands<MemoryHandle> = {
    stdin: true,
    run: async (handle, { ask }) => {
      const record = wokenOf(handle);
      refused(MEMORY_CALL.RUN, record.name);
      sentOf({ ...ask, sudo: false });
      const made = commandMade(record, ask, false);

      return processOf(made, finished(made, record));
    },
    start: async (handle, ask) => {
      const record = wokenOf(handle);
      refused(MEMORY_CALL.START, record.name, ask);
      sentOf(ask);
      const made = commandMade(record, ask, true);
      await hooks.start?.(made, record);

      return processOf(made);
    },
    attach: async (handle, id) => {
      const record = upOf(handle);
      const made = state.commands.find((each) => each.id === id && each.running === record.running);

      if (made === undefined) throw refusal(ANSWER.NOT_FOUND, "no such command");

      return processOf(made);
    },
  };

  const shellTierJobOf = (record: MemorySandboxRecord, script: string) => {
    const id = SHELL_TIER_JOB.exec(script)?.[1];

    return state.shellTierJobs.find((each) => each.id === id && each.running === record.running);
  };

  const shellTierRead = (record: MemorySandboxRecord, script: string) => {
    refused(MEMORY_CALL.READ, record.name);
    const job = shellTierJobOf(record, script);

    if (job === undefined) return replied(`${REPLY_MARKER} missing - - 0 0 -`, REPLY_END);
    const cursor = Number(SHELL_TIER_CURSOR.exec(script)?.[1] ?? "1") - 1;
    const log = job.exit === null ? Buffer.alloc(0) : framedLog(job);
    const standing = job.exit === null ? "running" : "exited";
    const code = job.exit === null ? "-" : String(job.exit);
    const tail = log.length > cursor ? [log.subarray(cursor).toString("base64")] : [];

    return replied(`${REPLY_MARKER} ${standing} ${code} - 0 ${log.length} 1`, ...tail, REPLY_END);
  };

  const shellTierKilled = (record: MemorySandboxRecord, script: string) => {
    refused(MEMORY_CALL.KILL, record.name);
    const job = shellTierJobOf(record, script);

    if (job === undefined) return replied(`${REPLY_MARKER} missing`);

    if (job.exit !== null) return replied(`${REPLY_MARKER} exited`);
    job.exit = KILLED_EXIT;

    return replied(`${REPLY_MARKER} ok`);
  };

  const shellTierAnswer = (record: MemorySandboxRecord, script: string) => {
    if (script.includes(SHELL_TIER_KILL)) return shellTierKilled(record, script);

    if (script.includes(REPLY_END)) return shellTierRead(record, script);

    throw new Error("the memory provider answers only a shell-tier job's reads and kills");
  };

  const runCommand = async (handle: MemoryHandle, command: string): Promise<CommandResult> => {
    const record = wokenOf(handle);
    state.sent.push(command);
    const script = shellTierScriptOf(command);

    if (script !== undefined) return shellTierAnswer(record, script);

    throw new Error("the memory provider runs commands through its native commands");
  };

  const resumed = (record: MemorySandboxRecord) => {
    refused(MEMORY_CALL.RESUME, record.name);

    if (UP_STATUSES.has(record.status)) return record;

    if (record.snapshotId !== undefined && state.goneSnapshots.has(record.snapshotId)) {
      throw refusal(ANSWER.GONE, "snapshot not found");
    }

    record.status = SANDBOX_STATUS.RUNNING;
    record.running = memorySessionOpened(state);
    state.resumed.push({ name: record.name, running: record.running });

    return record;
  };

  const nativeStateOf = (record: MemorySandboxRecord) => {
    if (record.status === SANDBOX_STATUS.STOPPED && hooks.wakesOnUse === true) {
      return MEMORY_STATE.SUSPENDED;
    }

    return MEMORY_STATE_OF_STATUS[record.status];
  };

  const infoOf = (handle: MemoryHandle): InstanceInfo => {
    const record = recordOf(handle);

    return {
      id: record.name,
      provider: MEMORY_PROVIDER,
      status: infoStatusOf(record),
      createdAt: new Date(record.createdAt),
      timeout: record.lifetimeMs ?? 0,
      metadata: { ...record.tags, state: nativeStateOf(record), session: record.running },
    };
  };

  const provider = defineProvider<MemoryHandle>({
    name: MEMORY_PROVIDER,
    sizes: (_config, profile, options) =>
      hooks.restoreKeepsSize === true && options?.snapshotId !== undefined
        ? { status: "unsupported", reason: "a restore keeps its snapshot's size" }
        : { status: "supported", nativeOptions: { vcpus: profile.vcpus } },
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
            throw refusal(ANSWER.GONE, "snapshot not found");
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
            lifetimeMs: options?.timeout,
            mounts: Object.fromEntries(
              (options?.volumes ?? []).map((mount) => [
                mount.mountPath,
                Predicate.isString(mount.volume) ? mount.volume : (mount.volume.name ?? ""),
              ]),
            ),
          };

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

          if (UP_STATUSES.has(record.status)) stop(record);
          state.sandboxes.delete(name);
          state.deleted.push(name);
        },
        runCommand,
        ...(hooks.pauses === true
          ? {
              pause: async (handle: MemoryHandle) => {
                stop(recordOf(handle));
              },
              resume: async (handle: MemoryHandle) => {
                resumed(recordOf(handle));
              },
            }
          : undefined),
        ...(hooks.extendsLifetime === true
          ? {
              extendLifetime: async () => undefined,
            }
          : undefined),
        getInfo: async (handle) => {
          refused(MEMORY_CALL.INFO, handle.name);

          return infoOf(handle);
        },
        replacesUrlTokens: true,
        getUrl: async (handle, ask) => publishedUrl(upOf(handle).name, ask),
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
                const record = wokenOf({ name });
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
  read: async (instance, path, maxBytes) =>
    memoryBoxOf(instance).files.read(memoryBoxOf(instance), path, maxBytes),
};
