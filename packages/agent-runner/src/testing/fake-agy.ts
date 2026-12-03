import {
  type Cause,
  Deferred,
  Effect,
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

export const FAKE_SESSION = "7a8dc184-3080-4a7d-adda-3b6851dc7b50";

export type FakePermissionOption = {
  readonly optionId: string;
  readonly name: string;
  readonly kind: string;
};

export interface FakePermission {
  readonly toolCall: Schema.Json;
  /** ACP's `PermissionOption`s offered; a one-time allow and reject where left out. */
  readonly options?: readonly FakePermissionOption[];
}

const ONE_TIME_OPTIONS: readonly FakePermissionOption[] = [
  { optionId: "allow", name: "Allow", kind: "allow_once" },
  { optionId: "deny", name: "Deny", kind: "reject_once" },
];

export interface FakePrompt {
  readonly updates?: readonly Schema.Json[];
  readonly signedOut?: boolean;
  readonly permissions?: readonly FakePermission[];
  readonly hang?: boolean;
  readonly error?: { readonly code: number; readonly message: string };
  readonly stopReason?: string;
  readonly usage?: Schema.Json;
}

export interface FakeAgyScript {
  readonly sessions?: readonly string[];
  readonly signedOut?: boolean;
  readonly replay?: readonly Schema.Json[];
  readonly images?: boolean;
  readonly prompts: readonly FakePrompt[];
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

export function fakeAgy(
  scripts: readonly FakeAgyScript[],
  install: { readonly stalls?: boolean } = {},
) {
  const spawned: SpawnedAgy[] = [];
  const installs: string[][] = [];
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
        ended: false,
      };

      spawned.push(record);
      const stdout = yield* Queue.unbounded<Uint8Array, PlatformError.PlatformError | Cause.Done>();
      const answers = new Map<string, Deferred.Deferred<Schema.Json>>();
      let canceled = Deferred.makeUnsafe<void>();
      let prompts = 0;
      let asked = 0;

      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          record.ended = true;
        }).pipe(Effect.andThen(Queue.end(stdout))),
      );

      const write = (message: Schema.Json) =>
        Queue.offer(stdout, encoder.encode(`${JSON.stringify(message)}\n`)).pipe(Effect.asVoid);

      const update = (sessionId: string, value: Schema.Json) =>
        write({ jsonrpc: "2.0", method: "session/update", params: { sessionId, update: value } });

      const ask = (sessionId: string, permission: FakePermission) =>
        Effect.gen(function* () {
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
          const outcome = JSON.stringify(yield* Deferred.await(answer));

          return options.some(
            (option) =>
              option.kind.startsWith("allow") &&
              outcome.includes(JSON.stringify({ optionId: option.optionId }).slice(1, -1)),
          );
        });

      const playPrompt = (id: number | string, sessionId: string, prompt: FakePrompt) =>
        Effect.gen(function* () {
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
            if (!(yield* ask(sessionId, permission))) {
              yield* write({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });

              return;
            }
          }

          if (prompt.hang === true) {
            yield* Deferred.await(canceled);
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

          return yield* write({ jsonrpc: "2.0", id: id ?? 0, result: {} });
        });

      const take = (message: FakeMessage) =>
        Effect.gen(function* () {
          record.received.push(message);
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

          switch (method) {
            case "initialize":
              return yield* write({
                jsonrpc: "2.0",
                id: id ?? 0,
                result: initializeResult(script.images ?? true),
              });
            case "session/new":
            case "session/load":
              if (script.signedOut === true) {
                return yield* write({
                  jsonrpc: "2.0",
                  id: id ?? 0,
                  error: { code: -32000, message: "Authentication required" },
                });
              }

              if (method === "session/load") return yield* loaded(id, sessionId);

              return yield* write({
                jsonrpc: "2.0",
                id: id ?? 0,
                result: { sessionId: FAKE_SESSION },
              });

            case "session/set_model":
              return yield* write({ jsonrpc: "2.0", id: id ?? 0, result: {} });
            case "session/cancel":
              yield* Deferred.succeed(canceled, undefined);

              return;
            case "session/prompt": {
              const prompt = script.prompts[prompts];
              prompts += 1;

              if (prompt === undefined) {
                return yield* write({
                  jsonrpc: "2.0",
                  id: id ?? 0,
                  error: { code: -32603, message: "the script holds no such prompt" },
                });
              }

              canceled = Deferred.makeUnsafe<void>();
              yield* Effect.forkScoped(playPrompt(id ?? 0, sessionId, prompt));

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
    installing: Deferred.await(installing),
  };
}
