import assert from "node:assert/strict";
import {
  type ClaudeCodeConfig,
  ClaudeCodeConfigSchema,
  type CodexConfig,
  CodexConfigSchema,
  type CursorConfig,
  CursorConfigSchema,
  type GeminiConfig,
  GeminiConfigSchema,
  type InputLine,
  InputLineSchema,
  RUNNER_ENV,
  RUNNER_LINES,
  type RunnerConfig,
  RunnerConfigSchema,
} from "@repo/agent-runner/protocol";
import { Database } from "@repo/database/core/query";
import { acceptRunnerLine } from "@repo/database/models/runner-line-store";
import { agentTable } from "@repo/database/schemas/agent";
import { runnerLine } from "@repo/database/schemas/runner-line";
import { SANDBOX_STATUS } from "@repo/sandbox";
import {
  MEMORY_CALL,
  type MemoryCommand,
  type MemorySandboxHooks,
  type MemorySandboxRecord,
  memorySandbox,
} from "@repo/sandbox/testing";
import type { UnparsedWireValue, WireValue } from "@repo/wire";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { and, asc, eq, isNull } from "drizzle-orm";
import { Effect, Layer, Option, Schema } from "effect";
import { landNativeTurnHandedValue } from "../agents/coder-host/turn-message.js";
import { EXCESS_KEYS } from "../core.js";
import { pastCredentialFolder } from "./credential-folder.js";

const AGENT_TAG = "agentId";

const KILLED_EXIT = 143;

const NOT_FOUND = 404;

const TOO_MANY_REQUESTS = 429;

const READ_FAILED = 500;

interface FailedCreates {
  remaining: number;
  retryAfterSeconds?: number;
}

export interface FakeSandbox {
  readonly name: string;
  readonly status: string;
  readonly currentSessionId: string;
  readonly tags: Readonly<Record<string, string>>;
  readonly sourceSnapshotId: string | undefined;
  readonly deleted: boolean;
  readonly createdAt: number;
}

export interface FakeCommand {
  readonly id: string;
  readonly sandboxSessionId: string;
  readonly user?: string;
  readonly agentId: string | undefined;
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string | undefined;
  readonly env: Readonly<Record<string, string>>;
  readonly sudo: boolean;
  readonly exitCode: number | null;
  readonly stderr: string;
}

type LaunchedCommand = Pick<FakeCommand, "agentId" | "env">;

export interface FakeRun {
  readonly session: string;
  readonly command: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}

type Hooks = {
  onStart?: ((command: FakeCommand) => Promise<void>) | undefined;
  onWrite?: ((files: ReadonlyMap<string, string>) => void) | undefined;
  runExit?: ((args: readonly string[]) => number) | undefined;
  runStdout?: ((args: readonly string[]) => string | undefined) | undefined;
  onRun?:
    | ((
        env: Readonly<Record<string, string>>,
        command: string,
        args: readonly string[],
      ) => Promise<void>)
    | undefined;
};

function commandView(command: MemoryCommand): FakeCommand {
  const ask = pastCredentialFolder(command.ask);

  return {
    id: command.id,
    sandboxSessionId: command.running,
    ...("user" in ask ? { user: ask.user } : undefined),
    agentId: command.tags[AGENT_TAG],
    command: ask.command,
    args: ask.args,
    cwd: ask.cwd,
    env: ask.env ?? {},
    sudo: "sudo" in ask && ask.sudo,
    get exitCode() {
      return command.exit;
    },
    get stderr() {
      return command.stderr;
    },
  };
}

function runView(command: MemoryCommand): FakeRun {
  const ask = pastCredentialFolder(command.ask);

  return {
    session: command.running,
    command: ask.command,
    args: ask.args,
    env: ask.env ?? {},
  };
}

export function runnerSandboxApi(
  plan: Pick<
    MemorySandboxHooks,
    | "machines"
    | "pauses"
    | "pauseKeepsMemory"
    | "snapshotLeaves"
    | "snapshotKeepsSource"
    | "snapshotsPending"
  > = {},
) {
  const hooks: Hooks = {};
  const failCreate: FailedCreates = { remaining: 0 };
  const failResume = { remaining: 0, retryAfterSeconds: 1 };
  const failWrite = { remaining: 0, status: 409, message: "machine is stopped; start it first" };
  const unreadable = new Set<string>();
  const wedged = new Set<string>();
  const failStart = { remaining: 0, status: 502 };
  const commands: FakeCommand[] = [];
  const runs: FakeRun[] = [];

  const memory = memorySandbox({
    ...plan,
    refuse: (call, name, ask) => {
      if (call === MEMORY_CALL.CREATE && failCreate.remaining > 0) {
        failCreate.remaining -= 1;

        if (failCreate.retryAfterSeconds !== undefined) {
          return {
            status: TOO_MANY_REQUESTS,
            message: "the start limit is reached",
            retryAfterSeconds: failCreate.retryAfterSeconds,
          };
        }

        return { status: NOT_FOUND, message: "the create was refused" };
      }

      if (call === MEMORY_CALL.RESUME && failResume.remaining > 0) {
        failResume.remaining -= 1;

        return {
          status: TOO_MANY_REQUESTS,
          message: "the start limit is reached",
          retryAfterSeconds: failResume.retryAfterSeconds,
        };
      }

      if (call === MEMORY_CALL.WRITE && failWrite.remaining > 0) {
        failWrite.remaining -= 1;

        return { status: failWrite.status, message: failWrite.message };
      }

      if (call === MEMORY_CALL.GET && unreadable.has(name)) {
        return { status: READ_FAILED, message: "the read failed" };
      }

      if (wedged.has(name)) return { status: READ_FAILED, message: "the instance is evacuating" };

      if (call === MEMORY_CALL.START && failStart.remaining > 0 && ask !== undefined) {
        failStart.remaining -= 1;
        commands.push(
          commandView({
            id: `refused_${commands.length}`,
            name,
            running: "",
            tags: {},
            ask,
            detached: true,
            exit: null,
            stdout: "",
            stderr: "",
            signals: [],
            input: [],
          }),
        );

        return { status: failStart.status, message: "the command's start was refused" };
      }

      return undefined;
    },
    run: async (command) => {
      const ask = pastCredentialFolder(command.ask);
      runs.push(runView(command));
      await hooks.onRun?.(ask.env ?? {}, ask.command, ask.args);

      return {
        exitCode: hooks.runExit?.(ask.args) ?? 0,
        stdout: hooks.runStdout?.(ask.args) ?? "",
        stderr: "",
      };
    },
    start: async (command) => {
      const started = commandView(command);
      commands.push(started);
      await hooks.onStart?.(started);
    },
    written: (file) => {
      hooks.onWrite?.(new Map([[file.path, new TextDecoder().decode(file.contents)]]));
    },
  });

  const { state } = memory;

  const sandboxView = (record: MemorySandboxRecord): FakeSandbox => ({
    name: record.name,
    status: record.status,
    currentSessionId: record.running,
    tags: record.tags,
    sourceSnapshotId: "snapshotId" in record.from ? record.from.snapshotId : undefined,
    deleted: state.sandboxes.get(record.name) !== record,
    createdAt: record.createdAt,
  });

  const exit = (command: FakeCommand, code: number) => memory.exited(command.id, code);

  const idleStop = () => {
    for (const record of state.sandboxes.values()) {
      if (record.status !== SANDBOX_STATUS.RUNNING) continue;
      record.status = SANDBOX_STATUS.STOPPED;

      for (const command of state.commands) {
        if (command.running === record.running && command.exit === null) {
          command.exit = KILLED_EXIT;
        }
      }
    }
  };

  const respond = async (url: string, _init?: RequestInit): Promise<Response> =>
    assert.fail(`an unexpected call from a sandbox test: ${url}`);

  return {
    layer: Layer.merge(memory.layer, fakeHttpClientLayer(respond)),
    sandboxLayer: memory.layer,
    memory,
    respond,
    get sandboxes() {
      return state.made.map(sandboxView);
    },
    commands,
    runs,
    get uploads() {
      const decoder = new TextDecoder();

      return state.files.map(({ file }) => new Map([[file.path, decoder.decode(file.contents)]]));
    },
    goneSnapshots: state.goneSnapshots,
    failStart,
    failCreate,
    failResume,
    failWrite,
    unreadable,
    wedged,
    exit,
    idleStop,
    hooks,
  };
}

const WHOLE = { onExcessProperty: EXCESS_KEYS.REFUSE } as const;
const decodeRunnerConfig = Schema.decodeUnknownSync(RunnerConfigSchema);
const decodeClaudeCodeConfig = Schema.decodeUnknownSync(ClaudeCodeConfigSchema);
const decodeCodexConfig = Schema.decodeUnknownSync(CodexConfigSchema);
const decodeCursorConfig = Schema.decodeUnknownSync(CursorConfigSchema);
const decodeGeminiConfig = Schema.decodeUnknownSync(GeminiConfigSchema);
const decodeInputLine = Schema.decodeUnknownSync(InputLineSchema);

export const readRunnerConfig = (input: UnparsedWireValue): RunnerConfig =>
  decodeRunnerConfig(input, WHOLE);

export const readClaudeCodeConfig = (input: UnparsedWireValue): ClaudeCodeConfig =>
  decodeClaudeCodeConfig(input, WHOLE);

export const readCodexConfig = (input: UnparsedWireValue): CodexConfig =>
  decodeCodexConfig(input, WHOLE);

export const readCursorConfig = (input: UnparsedWireValue): CursorConfig =>
  decodeCursorConfig(input, WHOLE);

export const readGeminiConfig = (input: UnparsedWireValue): GeminiConfig =>
  decodeGeminiConfig(input, WHOLE);

export const readInputLine = (input: UnparsedWireValue): InputLine => decodeInputLine(input, WHOLE);

const decodeConfigOption = Schema.decodeUnknownOption(RunnerConfigSchema);

function launchOf(command: LaunchedCommand): number {
  const pull = command.env[RUNNER_ENV.LINES_URL];
  assert.ok(pull !== undefined, "the runner was handed no lines to pull");

  return Number(new URL(pull).searchParams.get(RUNNER_LINES.QUERY.LAUNCH));
}

export const launchLines = (command: LaunchedCommand | undefined) =>
  Effect.gen(function* () {
    assert.ok(command?.agentId !== undefined);
    const db = yield* Database;

    const queued = yield* db
      .select({ text: runnerLine.text })
      .from(runnerLine)
      .where(and(eq(runnerLine.agentId, command.agentId), eq(runnerLine.launch, launchOf(command))))
      .orderBy(asc(runnerLine.seq));

    return queued.map((row): WireValue => JSON.parse(row.text));
  });

export const launchRead = <Config>(
  command: LaunchedCommand | undefined,
  readConfig: (input: UnparsedWireValue) => Config,
) =>
  Effect.map(launchLines(command), (lines) => {
    const at = lines.findIndex((line) => Option.isSome(decodeConfigOption(line)));
    assert.ok(at !== -1, "the launch was handed no config");

    return {
      config: readConfig(lines[at]),
      lines: lines.filter((_, index) => index !== at).map(readInputLine),
    };
  });

export const launchConfig = <Config>(
  command: LaunchedCommand | undefined,
  readConfig: (input: UnparsedWireValue) => Config,
) => Effect.map(launchRead(command, readConfig), ({ config }) => config);

export const pulledInputLines = (texts: readonly string[]): readonly InputLine[] =>
  texts.flatMap((text) => {
    const value: WireValue = JSON.parse(text);

    return Option.isSome(decodeConfigOption(value)) ? [] : [readInputLine(value)];
  });

export const runnerTook = (agentId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const waiting = yield* db
      .select({
        lineId: runnerLine.lineId,
        userId: runnerLine.userId,
        conversationId: agentTable.conversationId,
      })
      .from(runnerLine)
      .innerJoin(agentTable, eq(agentTable.id, runnerLine.agentId))
      .where(and(eq(runnerLine.agentId, agentId), isNull(runnerLine.acceptedAt)))
      .orderBy(asc(runnerLine.seq));

    for (const line of waiting) {
      if (line.lineId === null) continue;
      const handed = yield* acceptRunnerLine(line.userId, agentId, line.lineId);

      if (Option.isSome(handed)) yield* landNativeTurnHandedValue(line, handed.value);
    }

    yield* db
      .update(runnerLine)
      .set({ acceptedAt: new Date(0) })
      .where(and(eq(runnerLine.agentId, agentId), isNull(runnerLine.acceptedAt)));
  });

export function launchBearer(command: FakeCommand | undefined): string | undefined {
  return command?.env[RUNNER_ENV.BEARER];
}
