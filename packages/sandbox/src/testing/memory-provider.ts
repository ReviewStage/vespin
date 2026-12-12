import { randomUUID } from "node:crypto";
import { SANDBOX_PROVIDER } from "@repo/wire";
import {
  type CommandResult,
  defineProvider,
  type InstanceInfo,
  type ProviderInstance,
  REPLY_END,
  REPLY_MARKER,
  type RunCommandOptions,
} from "computesdk";
import { Option, Schema } from "effect";
import { ENV_HANDOFF, ENV_READ, IN_FOLDER } from "../command-line.js";
import type {
  SandboxFileBytes,
  SandboxSessionReader,
  SnapshotCreatedReader,
} from "../compute-sandbox.js";
import {
  type CommandAsk,
  type CommandRun,
  type DetachedCommandAsk,
  SANDBOX_STATUS,
  type SandboxFile,
  type SandboxSource,
  type SandboxStatus,
} from "../vocabulary.js";
import { quotedWordAt, shellStatements } from "./shell-words.js";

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
  TOUCH: "touch",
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
  expiresAt: number | undefined;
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
}

export interface MemorySnapshot {
  readonly id: string;
  readonly name: string;
  readonly running: string;
}

export interface MemorySandboxHooks {
  readonly run?: (
    command: MemoryCommand,
    sandbox: MemorySandboxRecord,
  ) => CommandRun | undefined | Promise<CommandRun | undefined>;
  readonly start?: (command: MemoryCommand, sandbox: MemorySandboxRecord) => void | Promise<void>;
  readonly creating?: (label: string) => Promise<void>;
  readonly destroying?: (name: string) => Promise<void>;
  readonly refuse?: (
    call: MemoryCall,
    name: string,
    ask?: DetachedCommandAsk,
  ) => MemoryRefusal | undefined;
  readonly written?: (file: SandboxFile) => void;
  readonly snapshotLeaves?: SandboxStatus;
  readonly idOf?: (label: string) => string;
  readonly restoreKeepsSize?: boolean;
  readonly planSized?: boolean;
  readonly machines?: number;
  readonly unseen?: (name: string) => boolean;
  readonly fixedLifetime?: boolean;
  readonly keepsNoSnapshots?: boolean;
  readonly pauses?: boolean;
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

const KILLED_EXIT = 143;

const SNAPSHOT_NOT_FOUND = "snapshot_not_found";

const MACHINES_IN_USE = {
  LIMIT: "machines",
  SAID: "every machine the plan allows is in use",
} as const;

const sizedOf = Schema.decodeUnknownOption(Schema.Struct({ vcpus: Schema.Number }));

const SCRIPT_SENT = /sh -c "\$\(printf '%s' '([A-Za-z0-9+/=]+)' \| base64 -d\)"$/u;

const JOB_FOLDER = /\/\.computesdk\/jobs\/([A-Za-z0-9_-]+)"/u;

const READ_CURSOR = /tail -c \+(\d+) /u;

const RUN_FILE_WRITE = "printf '%s' ";

const RUN_FILE_TARGET = ' > "$D/run.sh"';

const EXEC_ARGUMENT_BYTES = 131_072;

const SCRIPT_KIND = {
  LAUNCH: RUN_FILE_TARGET,
  CONFIRM: ': > "$D/go"',
  KILL: "printf 'SIG%s'",
  READ: REPLY_END,
} as const;

const memorySessionOfInfo = Schema.decodeUnknownOption(Schema.Struct({ session: Schema.String }));

const MEMORY_SNAPSHOT_CREATED = "created";

const memorySnapshotOf = Schema.decodeUnknownOption(Schema.Struct({ status: Schema.String }));

function refusal(
  status: number | undefined,
  message: string,
  said: Pick<MemoryRefusal, "limit" | "retryable"> = {},
): Error {
  const answered = status ?? (said.limit === undefined ? undefined : ANSWER.PAYMENT_REQUIRED);
  const words = answered === undefined ? message : `Status code ${answered} is not ok: ${message}`;

  return Object.assign(
    new Error(words),
    answered === undefined ? {} : { status: answered },
    said.limit === undefined ? {} : { code: said.limit },
    said.retryable === undefined ? {} : { retryable: said.retryable },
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

function answered(stdout: string, exitCode = 0, stderr = ""): CommandResult {
  return { stdout, stderr, exitCode, durationMs: 0 };
}

function replied(...lines: readonly string[]): CommandResult {
  return answered(`${lines.join("\n")}\n`);
}

function scriptOf(command: string): string | undefined {
  const encoded = SCRIPT_SENT.exec(command)?.[1];

  return encoded === undefined ? undefined : Buffer.from(encoded, "base64").toString("utf8");
}

function execWords(statement: readonly string[] | undefined): readonly string[] {
  return statement?.[0] === "exec" ? statement.slice(1) : (statement ?? []);
}

interface FolderWords {
  readonly cwd: string | undefined;
  readonly rest: readonly string[];
}

interface Handoff {
  readonly envFile: string | undefined;
  readonly words: readonly string[];
}

type EnvFileRead = (path: string) => Record<string, string>;

function handoffOf(words: readonly string[]): Handoff {
  const { OPEN, PASS, AND } = ENV_HANDOFF;
  const opened = words[0] === "exec" && words[1] === OPEN && words[3] === AND && words[4] === "rm";

  if (!opened || words[7] !== AND) return { envFile: undefined, words };
  const rest = words.slice(8);

  return { envFile: words[2], words: rest.at(-1) === PASS ? rest.slice(0, -1) : rest };
}

function envReadOf(words: readonly string[]): readonly string[] {
  const [shell, flag, script, name, ...rest] = words;

  return shell === "bash" && flag === "-c" && script === ENV_READ && name === "bash" ? rest : words;
}

function envFileOf(contents: string) {
  return Object.fromEntries(
    shellStatements(contents).flatMap(([head, assignment = ""]) => {
      if (head !== "export") return [];
      const at = assignment.indexOf("=");

      return [[assignment.slice(0, at), assignment.slice(at + 1)] as const];
    }),
  );
}

function inFolderOf(words: readonly string[]): FolderWords {
  const [shell, flag, script, name, cwd, ...rest] = words;

  return shell === "bash" && flag === "-c" && script === IN_FOLDER && name === "bash"
    ? { cwd, rest }
    : { cwd: undefined, rest: words };
}

function targetOf(
  words: readonly string[],
  outer: { readonly cwd: string | undefined; readonly env: Record<string, string> },
): CommandAsk {
  const [command = "", ...args] = words;
  const env = Object.keys(outer.env).length === 0 ? undefined : outer.env;

  return {
    command,
    args,
    ...(outer.cwd === undefined ? undefined : { cwd: outer.cwd }),
    ...(env === undefined ? undefined : { env }),
  };
}

function detachedAskOf(runFile: string, envFileRead: EnvFileRead): DetachedCommandAsk {
  const statements = shellStatements(runFile);
  let cwd: string | undefined;

  for (const statement of statements) {
    if (statement[0] === "cd") cwd = statement[1];
  }

  const handoff = handoffOf(statements.at(-1) ?? []);
  const env = handoff.envFile === undefined ? {} : envFileRead(handoff.envFile);
  const words = execWords(handoff.words);

  if (words[0] === "sudo" && words[1] === "-u") {
    const folder = inFolderOf(envReadOf(words.slice(4)));

    return { ...targetOf(folder.rest, { cwd: folder.cwd, env }), user: words[2] ?? "" };
  }

  if (words[0] === "sudo" && words[1] === "--") {
    const folder = inFolderOf(envReadOf(words.slice(2)));

    return { ...targetOf(folder.rest, { cwd: folder.cwd, env }), sudo: true };
  }

  return { ...targetOf(envReadOf(words), { cwd, env }), sudo: false };
}

function boundedOf(ask: DetachedCommandAsk): CommandAsk | undefined {
  const [kill, grace, within, command, ...args] = ask.args;

  if (ask.command !== "timeout" || kill !== "-k" || grace === undefined || within === undefined) {
    return undefined;
  }

  return {
    command: command ?? "",
    args,
    ...(ask.cwd === undefined ? undefined : { cwd: ask.cwd }),
    ...(ask.env === undefined ? undefined : { env: ask.env }),
  };
}

function runFileOf(script: string): string | undefined {
  let at = script.indexOf(RUN_FILE_WRITE);

  while (at !== -1) {
    const quoted = quotedWordAt(script, at + RUN_FILE_WRITE.length);

    if (quoted !== undefined && script.startsWith(RUN_FILE_TARGET, quoted.end)) {
      return quoted.word;
    }

    at = script.indexOf(RUN_FILE_WRITE, at + 1);
  }

  return undefined;
}

function framedLog(command: MemoryCommand): Buffer {
  const frame = (tag: string, text: string) => {
    const bytes = Buffer.from(text, "utf8");

    return bytes.length === 0
      ? Buffer.alloc(0)
      : Buffer.concat([Buffer.from(`${tag}${bytes.length}\n`, "ascii"), bytes]);
  };

  return Buffer.concat([frame("O", command.stdout), frame("E", command.stderr)]);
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

export function memoryProvider({ state, hooks, now }: MemoryProviderOptions) {
  const nextCommand = counter("cmd_");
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
      const record = upOf(handle);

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

  const commandMade = (
    record: MemorySandboxRecord,
    ask: CommandAsk | DetachedCommandAsk,
    detached: boolean,
    id = nextCommand(),
  ): MemoryCommand => {
    const made: MemoryCommand = {
      id,
      name: record.name,
      running: record.running,
      tags: record.tags,
      ask,
      detached,
      exit: null,
      stdout: "",
      stderr: "",
    };

    state.commands.push(made);

    return made;
  };

  const jobOf = (record: MemorySandboxRecord, script: string) => {
    const jobId = JOB_FOLDER.exec(script)?.[1];

    return state.commands.find((each) => each.id === jobId && each.running === record.running);
  };

  const envFileRead = (record: MemorySandboxRecord) => (path: string) => {
    const at = state.files.findLastIndex(
      (each) => each.running === record.running && each.file.path === path,
    );

    const [written] = at === -1 ? [] : state.files.splice(at, 1);

    if (written === undefined) throw new Error(`no env file at ${path}`);

    return envFileOf(Buffer.from(written.file.contents).toString("utf8"));
  };

  const finished = async (made: MemoryCommand, record: MemorySandboxRecord) => {
    const answered = (await hooks.run?.(made, record)) ?? { exitCode: 0, stdout: "", stderr: "" };
    const done = made.exit === null ? answered : { ...answered, exitCode: made.exit };
    made.exit = done.exitCode;
    made.stdout = done.stdout;
    made.stderr = done.stderr;

    return done;
  };

  const launched = async (record: MemorySandboxRecord, script: string) => {
    const runFile = runFileOf(script);

    const jobId = JOB_FOLDER.exec(script)?.[1];

    if (runFile === undefined || jobId === undefined) {
      throw new Error("the launch named no run file or no job");
    }

    const ask = detachedAskOf(runFile, envFileRead(record));
    const bounded = boundedOf(ask);

    if (bounded !== undefined) {
      refused(MEMORY_CALL.RUN, record.name);
      await finished(commandMade(record, bounded, false, jobId), record);

      return replied(`${REPLY_MARKER} ok 1`);
    }

    refused(MEMORY_CALL.START, record.name, ask);
    const command = commandMade(record, ask, true, jobId);
    await hooks.start?.(command, record);

    return replied(`${REPLY_MARKER} ok 1`);
  };

  const read = (record: MemorySandboxRecord, script: string) => {
    refused(MEMORY_CALL.READ, record.name);
    const job = jobOf(record, script);

    if (job === undefined) return replied(`${REPLY_MARKER} missing - - 0 0 -`, REPLY_END);
    const cursor = Number(READ_CURSOR.exec(script)?.[1] ?? "1") - 1;
    const log = job.exit === null ? Buffer.alloc(0) : framedLog(job);
    const standing = job.exit === null ? "running" : "exited";
    const code = job.exit === null ? "-" : String(job.exit);
    const tail = log.length > cursor ? [log.subarray(cursor).toString("base64")] : [];

    return replied(`${REPLY_MARKER} ${standing} ${code} - 0 ${log.length} 1`, ...tail, REPLY_END);
  };

  const killed = (record: MemorySandboxRecord, script: string) => {
    refused(MEMORY_CALL.KILL, record.name);
    const job = jobOf(record, script);

    if (job === undefined) return replied(`${REPLY_MARKER} missing`);

    if (job.exit !== null) return replied(`${REPLY_MARKER} exited`);
    job.exit = KILLED_EXIT;

    return replied(`${REPLY_MARKER} ok`);
  };

  const jobScript = (record: MemorySandboxRecord, script: string) => {
    if (script.includes(SCRIPT_KIND.LAUNCH)) return launched(record, script);

    if (script.includes(SCRIPT_KIND.CONFIRM)) {
      return Promise.resolve(
        replied(`${REPLY_MARKER} ${jobOf(record, script) === undefined ? "missing" : "ok"}`),
      );
    }

    if (script.includes(SCRIPT_KIND.KILL)) return Promise.resolve(killed(record, script));

    if (script.includes(SCRIPT_KIND.READ)) return Promise.resolve(read(record, script));

    return Promise.reject(new Error("a job script the memory provider does not know"));
  };

  const ran = async (record: MemorySandboxRecord, command: string, options?: RunCommandOptions) => {
    refused(MEMORY_CALL.RUN, record.name);
    const handoff = handoffOf(shellStatements(command)[0] ?? []);
    const statement = envReadOf(execWords(handoff.words));
    const handed = handoff.envFile === undefined ? {} : envFileRead(record)(handoff.envFile);
    const merged = { ...options?.env, ...handed };
    const env = Object.keys(merged).length === 0 ? undefined : merged;

    const made = commandMade(
      record,
      {
        command: statement[0] ?? "",
        args: statement.slice(1),
        ...(options?.cwd === undefined ? undefined : { cwd: options.cwd }),
        ...(env === undefined ? undefined : { env }),
      },
      false,
    );

    const done = await finished(made, record);

    return answered(done.stdout, done.exitCode, done.stderr);
  };

  const runCommand = async (
    handle: MemoryHandle,
    command: string,
    options?: RunCommandOptions,
  ): Promise<CommandResult> => {
    const record = upOf(handle);
    const script = scriptOf(command);
    state.sent.push(command, ...(script === undefined ? [] : [script]));

    if (Buffer.byteLength(command) > EXEC_ARGUMENT_BYTES) {
      throw refusal(undefined, "start command: fork/exec /bin/sh: argument list too long");
    }

    if (script !== undefined) return jobScript(record, script);

    return ran(record, command, options);
  };

  const resumed = (record: MemorySandboxRecord) => {
    refused(MEMORY_CALL.RESUME, record.name);

    if (record.status === SANDBOX_STATUS.RUNNING) return record;

    if (record.snapshotId !== undefined && state.goneSnapshots.has(record.snapshotId)) {
      throw snapshotMissing();
    }

    record.status = SANDBOX_STATUS.RUNNING;
    record.running = memorySessionOpened(state);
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

  return defineProvider<MemoryHandle>({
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

          if (record.status === SANDBOX_STATUS.RUNNING) stop(record);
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
        getInfo: async (handle) => {
          refused(MEMORY_CALL.INFO, handle.name);

          return infoOf(handle);
        },
        getUrl: async (handle, { port }) => `https://${upOf(handle).name}-${port}.memory`,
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
              create: async (_config, name) => {
                refused(MEMORY_CALL.SNAPSHOT, name);
                const record = upOf({ name });
                const id = `snap_${randomUUID()}`;
                state.snapshots.push({ id, name: record.name, running: record.running });
                stop(record);
                record.status = hooks.snapshotLeaves ?? SANDBOX_STATUS.STOPPED;
                record.snapshotId = id;

                return { id, metadata: { status: MEMORY_SNAPSHOT_CREATED } };
              },
              list: async () => state.snapshots.map((each) => ({ id: each.id })),
              delete: async (_config, snapshotId) => {
                state.goneSnapshots.add(snapshotId);
              },
              capabilities: {
                scope: "rootfs",
                memory: false,
                destroysSource: true,
                source: "stopped",
                readiness: "immediate",
              },
            },
          }),
    },
  });
}

function memoryBoxOf(instance: ProviderInstance): MemoryBox {
  const box: unknown = instance.getInstance();

  if (!(box instanceof MemoryBox)) throw new Error("not a memory sandbox");

  return box;
}

export const memoryFileBytes: SandboxFileBytes = {
  write: async (instance, files) => memoryBoxOf(instance).files.write(memoryBoxOf(instance), files),
  read: async (instance, path, maxBytes) =>
    memoryBoxOf(instance).files.read(memoryBoxOf(instance), path, maxBytes),
};
