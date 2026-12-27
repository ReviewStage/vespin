import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  type Cause,
  Deferred,
  type Duration,
  Effect,
  Fiber,
  Layer,
  Option,
  Predicate,
  Queue,
  Schema,
  Sink,
  Stream,
} from "effect";
import * as PlatformError from "effect/PlatformError";
import { type ChildProcess, ChildProcessSpawner } from "effect/process";
import { agyPath } from "../agy-install.js";
import { AGY_RELAY_BEARER, AGY_RELAY_LISTED_DIR } from "../agy-mcp.js";

export const FAKE_SESSION = "7a8dc184-3080-4a7d-adda-3b6851dc7b50";

export function fakeForkSession(index: number): string {
  return `f0${index}dc184-3080-4a7d-adda-3b6851dc7b50`;
}

type FakePermissionOption = {
  readonly optionId: string;
  readonly name: string;
  readonly kind: string;
};

export interface FakePermission {
  readonly toolCall: Schema.Json;
  readonly options?: readonly FakePermissionOption[];
}

const ONE_TIME_OPTIONS: readonly FakePermissionOption[] = [
  { optionId: "allow", name: "Allow", kind: "allow_once" },
  { optionId: "deny", name: "Deny", kind: "reject_once" },
];

export interface FakePrompt {
  readonly replaces?: Readonly<Record<string, string>>;
  readonly updates?: readonly Schema.Json[];
  readonly signedOut?: boolean;
  readonly permissions?: readonly FakePermission[];
  readonly hang?: boolean;
  readonly gate?: Deferred.Deferred<void>;
  readonly error?: { readonly code: number; readonly message: string };
  readonly stopReason?: string;
  readonly usage?: Schema.Json;
  readonly usageWhenSteered?: Schema.Json;
  readonly asksAsSteered?: FakePermission;
  readonly endsAsSteered?: boolean;
}

interface FakeSession {
  readonly prompts: readonly FakePrompt[];
  prompted: number;
  playing: Playing | undefined;
  canceled: Deferred.Deferred<void>;
}

function fakeSession(prompts: readonly FakePrompt[]): FakeSession {
  return { prompts, prompted: 0, playing: undefined, canceled: Deferred.makeUnsafe<void>() };
}

interface Playing {
  readonly id: number | string;
  readonly prompt: FakePrompt;
  asking: boolean;
  canceling: boolean;
  fiber: Fiber.Fiber<void> | undefined;
}

const REFUSED_STEER = {
  ASKING:
    "the running prompt is waiting for a permission or question answer; answer it or send session/cancel, then send this prompt again",
  CANCELING:
    "the running prompt is being canceled; wait for it to finish, then send this prompt again",
} as const;

export interface FakeAgyScript {
  readonly sessions?: readonly string[];
  readonly signedOut?: boolean;
  readonly replay?: readonly Schema.Json[];
  readonly images?: boolean;
  readonly lists?: boolean;
  readonly listsAfter?: Duration.Input;
  readonly listsOnSession?: boolean;
  readonly exitsOnSession?: boolean;
  readonly launcher?: boolean;
  readonly recorded?: readonly RecordedLine[];
  readonly prompts: readonly FakePrompt[];
  readonly forks?: readonly (readonly FakePrompt[])[];
}

const decodeConfig = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      mcpServers: Schema.optionalKey(
        Schema.Record(
          Schema.String,
          Schema.Struct({ env: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)) }),
        ),
      ),
    }),
  ),
);

const decodeEnv = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.String)),
);

function launchedEnv(command: ChildProcess.StandardCommand): Record<string, string | undefined> {
  return decodeEnv(
    execFileSync(command.command, [...command.args], {
      env: command.options.env,
      encoding: "utf8",
    }),
  );
}

function listServers(
  env: Readonly<Record<string, string | undefined>>,
  args: readonly string[],
): readonly string[] {
  const named = args.indexOf("--gemini-dir");
  const geminiDir = named === -1 ? join(env.HOME ?? "", ".gemini") : args[named + 1];

  if (geminiDir === undefined) return [];
  const path = join(geminiDir, "config", "mcp_config.json");

  if (!existsSync(path)) return [];

  const servers = Option.getOrUndefined(decodeConfig(readFileSync(path, "utf8")))?.mcpServers ?? {};

  return Object.entries(servers).flatMap(([server, entry]) => {
    const relayEnv = { ...env, ...entry.env };
    const folder = relayEnv[AGY_RELAY_LISTED_DIR];

    if (folder === undefined || relayEnv[AGY_RELAY_BEARER] === undefined) return [];
    writeFileSync(join(folder, encodeURIComponent(server)), "");

    return [server];
  });
}

const MessageSchema = Schema.Struct({
  id: Schema.optionalKey(Schema.Union([Schema.Number, Schema.String])),
  method: Schema.optionalKey(Schema.String),
  params: Schema.optionalKey(Schema.Json),
  result: Schema.optionalKey(Schema.Json),
  error: Schema.optionalKey(Schema.Json),
});

export type FakeMessage = typeof MessageSchema.Type;

const decodeMessage = Schema.decodeUnknownOption(Schema.fromJsonString(MessageSchema));

const RecordedLineSchema = Schema.Struct({
  phase: Schema.String,
  direction: Schema.Literals(["client", "server", "runner"]),
  message: Schema.Record(Schema.String, Schema.Json),
});

type RecordedLine = typeof RecordedLineSchema.Type;

const decodeRecordedLine = Schema.decodeUnknownSync(Schema.fromJsonString(RecordedLineSchema));
const decodeSent = Schema.decodeUnknownSync(MessageSchema);

export function recordedGeminiSession(phase: string) {
  const recorded = readFileSync(new URL("./gemini.jsonl", import.meta.url), "utf8")
    .split("\n")
    .filter((text) => text !== "")
    .map((text) => decodeRecordedLine(text))
    .filter((line) => line.phase === phase);

  const opened = recorded.findIndex((line) => line.direction === "runner");

  return {
    script: { recorded, prompts: [] } satisfies FakeAgyScript,
    sent: recorded.flatMap(({ direction, message }) =>
      direction === "client" ? [decodeSent(message)] : [],
    ),
    posted: recorded
      .slice(opened)
      .flatMap(({ direction, message }) =>
        direction === "runner" || (direction === "server" && message.method === "session/update")
          ? [message]
          : [],
      ),
  };
}

function recordedReplies(recorded: readonly RecordedLine[], answered: number) {
  const starts = recorded.flatMap(({ direction }, index) =>
    direction === "client" ? [index] : [],
  );

  return recorded
    .slice(starts[answered] ?? recorded.length, starts[answered + 1])
    .flatMap(({ direction, message }) => (direction === "server" ? [message] : []));
}

function initializeResult(images: boolean): Schema.Json {
  return {
    protocolVersion: 1,
    agentCapabilities: {
      loadSession: true,
      promptCapabilities: { image: images, audio: false, embeddedContext: true },
      sessionCapabilities: { resume: {}, close: {}, load: {}, list: {} },
    },
    agentInfo: { name: "Antigravity ACP Server", version: "1.5.21" },
  };
}

const RECORDED_LEVELS = new Map([
  [
    "gemini-4-neon",
    [
      { value: "low", name: "Low" },
      { value: "medium", name: "Medium" },
      { value: "high", name: "High" },
      { value: "xhigh", name: "Extra" },
    ],
  ],
  [
    "gemini-3.1-pro",
    [
      { value: "low", name: "Low" },
      { value: "high", name: "High" },
    ],
  ],
]);

const RECORDED_MODELS = [
  { value: "gemini-4-neon", name: "Gemini 4 Neon" },
  { value: "gemini-3.1-pro", name: "Gemini 3.1 Pro" },
];

const RECORDED_MODES = [
  {
    value: "default",
    name: "Default",
    description: "Ask before edits and commands, per your permission settings.",
  },
  {
    value: "accept-edits",
    name: "Accept edits",
    description: "Approve file edits in the workspace without asking.",
  },
  { value: "plan", name: "Plan", description: "Plan carefully before executing a task." },
];

interface Chosen {
  model: string;
  thoughtLevel: string;
  mode: string;
}

function configOptionsOf(chosen: Chosen): Schema.Json {
  return [
    {
      id: "model",
      name: "Model",
      category: "model",
      type: "select",
      currentValue: chosen.model,
      options: RECORDED_MODELS,
    },
    {
      id: "thought_level",
      name: "Thinking Level",
      category: "thought_level",
      type: "select",
      currentValue: chosen.thoughtLevel,
      options: RECORDED_LEVELS.get(chosen.model) ?? [],
    },
    {
      id: "mode",
      name: "Mode",
      category: "mode",
      type: "select",
      currentValue: chosen.mode,
      options: RECORDED_MODES,
    },
  ];
}

function chose(chosen: Chosen, configId: string, value: string): string | undefined {
  switch (configId) {
    case "model": {
      const levels = (RECORDED_LEVELS.get(value) ?? []).map((level) => level.value);

      if (levels.length === 0) return `Model "${value}" is not available`;
      chosen.model = value;

      if (!levels.includes(chosen.thoughtLevel)) chosen.thoughtLevel = levels.at(-1) ?? "";

      return undefined;
    }

    case "thought_level":
      if (!(RECORDED_LEVELS.get(chosen.model) ?? []).some((level) => level.value === value)) {
        return `Thinking level "${value}" is not offered for model "${chosen.model}"`;
      }

      chosen.thoughtLevel = value;

      return undefined;
    case "mode":
      if (!RECORDED_MODES.some((mode) => mode.value === value)) {
        return "Auto mode is not available: it needs the OS terminal sandbox and may not be rolled out to you yet";
      }

      chosen.mode = value;

      return undefined;
    default:
      return `no config option ${configId}`;
  }
}

const RECORDED_USAGE = {
  inputTokens: 234,
  outputTokens: 63,
  cachedReadTokens: 1000,
  cachedWriteTokens: 0,
  thoughtTokens: 7,
  totalTokens: 1297,
};

export interface SpawnedAgy {
  readonly program: string;
  readonly args: readonly string[];
  readonly cwd: string | undefined;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly received: FakeMessage[];
  listed: readonly string[];
  ended: boolean;
}

const encoder = new TextEncoder();

export function receivedParams(process: SpawnedAgy | undefined, method: string): Schema.Json[] {
  return (process?.received ?? []).flatMap((message) =>
    message.method === method ? [message.params ?? null] : [],
  );
}

function handleOf(
  pid: number,
  stdout: Queue.Queue<Uint8Array, PlatformError.PlatformError | Cause.Done>,
  isRunning: Effect.Effect<boolean>,
) {
  return ChildProcessSpawner.makeHandle({
    pid: ChildProcessSpawner.ProcessId(pid),
    exitCode: Effect.never,
    isRunning,
    kill: () => Effect.void,
    stdin: Sink.drain,
    stdout: Stream.fromQueue(stdout),
    stderr: Stream.empty,
    all: Stream.fromQueue(stdout),
    getInputFd: () => Sink.drain,
    getOutputFd: () => Stream.empty,
    unref: Effect.succeed(Effect.void),
  });
}

function installRun(stalls: boolean) {
  return ChildProcessSpawner.makeHandle({
    pid: ChildProcessSpawner.ProcessId(1),
    exitCode: stalls ? Effect.never : Effect.succeed(ChildProcessSpawner.ExitCode(0)),
    isRunning: Effect.succeed(stalls),
    kill: () => Effect.void,
    stdin: Sink.drain,
    stdout: stalls ? Stream.never : Stream.make(encoder.encode(`${agyPath()}\n`)),
    stderr: Stream.empty,
    all: Stream.empty,
    getInputFd: () => Sink.drain,
    getOutputFd: () => Stream.empty,
    unref: Effect.succeed(Effect.void),
  });
}

function usageRun(output: string | undefined) {
  return ChildProcessSpawner.makeHandle({
    pid: ChildProcessSpawner.ProcessId(2),
    exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(output === undefined ? 1 : 0)),
    isRunning: Effect.succeed(false),
    kill: () => Effect.void,
    stdin: Sink.drain,
    stdout: output === undefined ? Stream.empty : Stream.make(encoder.encode(output)),
    stderr: Stream.empty,
    all: Stream.empty,
    getInputFd: () => Sink.drain,
    getOutputFd: () => Stream.empty,
    unref: Effect.succeed(Effect.void),
  });
}

export function fakeAgy(
  scripts: readonly FakeAgyScript[],
  install: { readonly stalls?: boolean; readonly usage?: string | undefined } = {},
) {
  const spawned: SpawnedAgy[] = [];
  const installs: string[][] = [];
  const usages: (Readonly<Record<string, string | undefined>> | undefined)[] = [];
  const installing = Deferred.makeUnsafe<void>();

  const spawn = (command: ChildProcess.Command) =>
    Effect.gen(function* () {
      if (!Predicate.isTagged(command, "StandardCommand"))
        return yield* Effect.die("a pipeline was spawned");

      if (command.command === "sudo") {
        installs.push([...command.args]);
        yield* Deferred.succeed(installing, undefined);

        return installRun(install.stalls === true);
      }

      if (command.args[0] === "usage") {
        usages.push(command.options.env);

        return usageRun(install.usage);
      }

      const script = scripts[spawned.length];

      if (script === undefined) {
        return yield* Effect.fail(
          PlatformError.systemError({
            // oxlint-disable-next-line anti-slop-effect/no-manual-tagged-construction -- Effect's systemError takes its tag as data
            _tag: "NotFound",
            module: "ChildProcess",
            method: "spawn",
            description: `no script for ${command.command}`,
          }),
        );
      }

      const record: SpawnedAgy = {
        program: command.command,
        args: command.args,
        cwd: command.options.cwd,
        env: command.options.env ?? {},
        received: [],
        listed: [],
        ended: false,
      };

      spawned.push(record);

      const list = Effect.sync(() => {
        record.listed = listServers(
          script.launcher === true ? launchedEnv(command) : record.env,
          record.args,
        );
      });

      const listWhenReady = Effect.gen(function* () {
        if (script.lists === false) return;

        if (script.listsAfter === undefined) return yield* list;

        yield* Effect.sleep(script.listsAfter).pipe(Effect.andThen(list), Effect.forkScoped);
      });

      if (script.listsOnSession !== true) yield* listWhenReady;

      const stdout = yield* Queue.unbounded<Uint8Array, PlatformError.PlatformError | Cause.Done>();
      const answers = new Map<string, Deferred.Deferred<Schema.Json>>();
      const main = fakeSession(script.prompts);
      const forked = new Map<string, FakeSession>();
      let asked = 0;
      const chosen: Chosen = { model: "gemini-3.1-pro", thoughtLevel: "low", mode: "default" };

      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          record.ended = true;
        }).pipe(Effect.andThen(Queue.end(stdout))),
      );

      const write = (message: Schema.Json) =>
        Queue.offer(stdout, encoder.encode(`${JSON.stringify(message)}\n`)).pipe(Effect.asVoid);

      const update = (sessionId: string, value: Schema.Json) =>
        write({ jsonrpc: "2.0", method: "session/update", params: { sessionId, update: value } });

      const sendAsk = (sessionId: string, permission: FakePermission, turn: Playing) =>
        Effect.gen(function* () {
          turn.asking = true;
          asked += 1;
          const id = String(asked);
          const answer = Deferred.makeUnsafe<Schema.Json>();
          const options = permission.options ?? ONE_TIME_OPTIONS;
          answers.set(id, answer);
          yield* write({
            jsonrpc: "2.0",
            id,
            method: "session/request_permission",
            params: {
              sessionId,
              toolCall: permission.toolCall,
              options,
            },
          });

          return { answer, options };
        });

      const awaitAsk = (
        turn: Playing,
        { answer, options }: Effect.Success<ReturnType<typeof sendAsk>>,
      ) =>
        Effect.gen(function* () {
          const outcome = JSON.stringify(yield* Deferred.await(answer));
          turn.asking = false;

          return options.some(
            (option) =>
              option.kind.startsWith("allow") &&
              outcome.includes(JSON.stringify({ optionId: option.optionId }).slice(1, -1)),
          );
        });

      const ask = (sessionId: string, permission: FakePermission, turn: Playing) =>
        Effect.flatMap(sendAsk(sessionId, permission, turn), (sent) => awaitAsk(turn, sent));

      const playPrompt = (sessionId: string, session: FakeSession, turn: Playing) =>
        Effect.gen(function* () {
          const { id, prompt } = turn;

          for (const each of prompt.updates ?? []) yield* update(sessionId, each);

          if (prompt.signedOut === true) {
            yield* write({
              jsonrpc: "2.0",
              id,
              error: { code: -32000, message: "Authentication required" },
            });

            return;
          }

          for (const permission of prompt.permissions ?? []) {
            if (!(yield* ask(sessionId, permission, turn))) {
              yield* write({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });

              return;
            }
          }

          if (prompt.gate !== undefined) yield* Deferred.await(prompt.gate);

          if (prompt.hang === true) {
            yield* Deferred.await(session.canceled);
            yield* write({ jsonrpc: "2.0", id, result: { stopReason: "cancelled" } });

            return;
          }

          if (prompt.error !== undefined) {
            yield* write({ jsonrpc: "2.0", id, error: prompt.error });

            return;
          }

          yield* write({
            jsonrpc: "2.0",
            id,
            result: {
              stopReason: prompt.stopReason ?? "end_turn",
              usage: prompt.usage ?? RECORDED_USAGE,
            },
          });
        });

      const loaded = (id: number | string | undefined, sessionId: string) =>
        Effect.gen(function* () {
          if (!(script.sessions ?? []).includes(sessionId)) {
            return yield* write({
              jsonrpc: "2.0",
              id: id ?? 0,
              error: { code: -32002, message: `Session not found: ${sessionId}` },
            });
          }

          for (const each of script.replay ?? []) yield* update(sessionId, each);

          return yield* write({
            jsonrpc: "2.0",
            id: id ?? 0,
            result: { sessionId, configOptions: configOptionsOf(chosen) },
          });
        });

      const take = (message: FakeMessage) =>
        Effect.gen(function* () {
          record.received.push(message);

          if (script.recorded !== undefined) {
            const replies = recordedReplies(script.recorded, record.received.length - 1);

            return yield* Effect.forEach(replies, write, { discard: true });
          }

          const { id, method } = message;

          if (method === undefined) {
            const answer = answers.get(String(id));

            if (answer !== undefined) {
              yield* Deferred.succeed(answer, message.result ?? { error: message.error ?? null });
            }

            return;
          }

          const params = Predicate.isObject(message.params) ? message.params : {};
          const sessionId = Predicate.isString(params.sessionId) ? params.sessionId : FAKE_SESSION;
          const session = forked.get(sessionId) ?? main;

          switch (method) {
            case "initialize":
              yield* write({
                jsonrpc: "2.0",
                id: id ?? 0,
                result: initializeResult(script.images ?? true),
              });

              return;
            case "authenticate":
              return yield* write({ jsonrpc: "2.0", id: id ?? 0, result: {} });
            case "session/new":
            case "session/load":
              if (script.signedOut === true) {
                return yield* write({
                  jsonrpc: "2.0",
                  id: id ?? 0,
                  error: { code: -32000, message: "Authentication required" },
                });
              }

              if (script.listsOnSession === true) yield* listWhenReady;

              if (method === "session/load") return yield* loaded(id, sessionId);

              yield* write({
                jsonrpc: "2.0",
                id: id ?? 0,
                result: { sessionId: FAKE_SESSION, configOptions: configOptionsOf(chosen) },
              });

              if (script.exitsOnSession === true) yield* Queue.end(stdout);

              return;

            case "session/set_config_option": {
              const { configId, value } = params;

              const refused =
                Predicate.isString(configId) && Predicate.isString(value)
                  ? chose(chosen, configId, value)
                  : "configId and value must be strings";

              if (refused !== undefined) {
                return yield* write({
                  jsonrpc: "2.0",
                  id: id ?? 0,
                  error: { code: -32602, message: refused },
                });
              }

              return yield* write({
                jsonrpc: "2.0",
                id: id ?? 0,
                result: { configOptions: configOptionsOf(chosen) },
              });
            }

            case "session/fork": {
              const prompts = script.forks?.[forked.size];

              if (prompts === undefined) {
                return yield* write({
                  jsonrpc: "2.0",
                  id: id ?? 0,
                  error: { code: -32603, message: "the script holds no such fork" },
                });
              }

              const forkId = fakeForkSession(forked.size);
              forked.set(forkId, fakeSession(prompts));

              yield* write({ jsonrpc: "2.0", id: id ?? 0, result: { sessionId: forkId } });

              return yield* update(forkId, {
                sessionUpdate: "available_commands_update",
                availableCommands: [],
              });
            }

            case "session/close":
              return yield* write({ jsonrpc: "2.0", id: id ?? 0, result: {} });
            case "session/set_model":
              return yield* write({ jsonrpc: "2.0", id: id ?? 0, result: {} });
            case "session/cancel":
              if (session.playing !== undefined) session.playing.canceling = true;
              yield* Deferred.succeed(session.canceled, undefined);

              return;
            case "session/prompt": {
              const running = session.playing;

              if (running?.prompt.endsAsSteered === true) {
                if (running.fiber !== undefined) yield* Fiber.interrupt(running.fiber);
                session.playing = undefined;
                yield* write({
                  jsonrpc: "2.0",
                  id: running.id,
                  result: { stopReason: "end_turn" },
                });

                return yield* write({
                  jsonrpc: "2.0",
                  id: id ?? 0,
                  error: {
                    code: -32603,
                    message: `Can't add this prompt to session ${sessionId}: ${REFUSED_STEER.CANCELING}`,
                  },
                });
              }

              const crossing = running?.prompt.asksAsSteered;

              if (running !== undefined && crossing !== undefined && !running.asking) {
                const sent = yield* sendAsk(sessionId, crossing, running);

                yield* awaitAsk(running, sent).pipe(
                  Effect.andThen((allowed) =>
                    allowed
                      ? Effect.void
                      : Effect.andThen(
                          running.fiber === undefined
                            ? Effect.void
                            : Fiber.interrupt(running.fiber),
                          write({
                            jsonrpc: "2.0",
                            id: running.id,
                            result: { stopReason: "end_turn" },
                          }),
                        ),
                  ),
                  Effect.forkScoped,
                );
              }

              if (running !== undefined && (running.asking || running.canceling)) {
                return yield* write({
                  jsonrpc: "2.0",
                  id: id ?? 0,
                  error: {
                    code: -32603,
                    message: `Can't add this prompt to session ${sessionId}: ${running.asking ? REFUSED_STEER.ASKING : REFUSED_STEER.CANCELING}`,
                  },
                });
              }

              const prompt = session.prompts[session.prompted];
              session.prompted += 1;

              if (prompt === undefined) {
                return yield* write({
                  jsonrpc: "2.0",
                  id: id ?? 0,
                  error: { code: -32603, message: "the script holds no such prompt" },
                });
              }

              if (script.listsOnSession === true && !record.listed.includes("team")) {
                return yield* write({
                  jsonrpc: "2.0",
                  id: id ?? 0,
                  error: { code: -32603, message: "the session has no workspace tools" },
                });
              }

              for (const [path, text] of Object.entries(prompt.replaces ?? {})) {
                const file = join(record.args.at(-1) ?? "", path);
                writeFileSync(`${file}.tmp`, text);
                renameSync(`${file}.tmp`, file);
              }

              if (running !== undefined) {
                if (running.fiber !== undefined) yield* Fiber.interrupt(running.fiber);
                const steeredUsage = running.prompt.usageWhenSteered;
                yield* write({
                  jsonrpc: "2.0",
                  id: running.id,
                  result: {
                    stopReason: "end_turn",
                    ...(steeredUsage === undefined ? undefined : { usage: steeredUsage }),
                  },
                });
              }

              session.canceled = Deferred.makeUnsafe<void>();

              const turn: Playing = {
                id: id ?? 0,
                prompt,
                asking: false,
                canceling: false,
                fiber: undefined,
              };

              session.playing = turn;

              turn.fiber = yield* Effect.forkScoped(
                playPrompt(sessionId, session, turn).pipe(
                  Effect.ensuring(
                    Effect.sync(() => {
                      if (session.playing === turn) session.playing = undefined;
                    }),
                  ),
                ),
              );

              return;
            }

            default:
              return yield* write({
                jsonrpc: "2.0",
                id: id ?? 0,
                error: { code: -32601, message: `no ${method}` },
              });
          }
        });

      const input = command.options.stdin;

      if (Predicate.hasProperty(input, "stream") && Stream.isStream(input.stream)) {
        yield* input.stream.pipe(
          Stream.decodeText(),
          Stream.splitLines,
          Stream.runForEach((line) =>
            Option.match(decodeMessage(line), { onNone: () => Effect.void, onSome: take }),
          ),
          Effect.ignore,
          Effect.forkScoped,
        );
      }

      return handleOf(
        spawned.length + 1,
        stdout,
        Effect.sync(() => !record.ended),
      );
    });

  return {
    layer: Layer.succeed(ChildProcessSpawner.ChildProcessSpawner, ChildProcessSpawner.make(spawn)),
    spawned,
    installs,
    usages,
    installing: Deferred.await(installing),
  };
}
