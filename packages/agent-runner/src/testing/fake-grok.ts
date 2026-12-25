import {
  type Cause,
  Deferred,
  Effect,
  Layer,
  Option,
  Predicate,
  Queue,
  Schema,
  Stream,
} from "effect";
import type * as PlatformError from "effect/PlatformError";
import { type ChildProcess, ChildProcessSpawner } from "effect/process";
import { GROK_PATH } from "../grok-install.js";
import { decodeMessage, type FakeMessage, handleOf, installRun } from "./fake-agy.js";

export const FAKE_GROK_SESSION = "01a2ae61-910f-7a31-acc7-85d0acdf1bc9";

const RECORDED_USAGE = {
  inputTokens: 3000,
  outputTokens: 150,
  totalTokens: 3150,
  cachedReadTokens: 1800,
  cacheCreationTokens: 0,
  reasoningTokens: 60,
  modelCalls: 3,
};

const ASK_OPTIONS = [
  { optionId: "always-allow", name: "Yes, and don't ask again", kind: "allow_always" },
  { optionId: "allow-once", name: "Yes, proceed", kind: "allow_once" },
  { optionId: "reject-once", name: "No", kind: "reject_once" },
];

export const FAKE_STEER = { FOLDED: "folded", QUEUED: "queued" } as const;

interface FakePrompt {
  readonly updates?: readonly Schema.Json[];
  readonly asks?: readonly Schema.Json[];
  readonly requests?: readonly string[];
  readonly error?: Schema.Json;
  readonly steered?: (typeof FAKE_STEER)[keyof typeof FAKE_STEER];
}

export interface FakeGrokScript {
  readonly sessions?: readonly string[];
  readonly replay?: readonly Schema.Json[];
  readonly prompts: readonly FakePrompt[];
}

type Release = "canceled" | "folded";

interface Running {
  readonly released: Deferred.Deferred<Release>;
  readonly prompt: FakePrompt;
}

interface SpawnedGrok {
  readonly program: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly received: FakeMessage[];
}

const AnswerSchema = Schema.Struct({
  outcome: Schema.Struct({ optionId: Schema.optionalKey(Schema.String) }),
  _meta: Schema.optionalKey(Schema.Struct({ followup_message: Schema.String })),
});

const decodeAnswer = Schema.decodeUnknownOption(AnswerSchema);

const EFFORTS = ["minimal", "low", "medium", "high", "xhigh"];

const MODELS = ["grok-4.6", "grok-4.5"];

function optionOf(id: string, category: string, currentValue: string, values: readonly string[]) {
  return {
    id,
    name: id,
    category,
    type: "select",
    currentValue,
    options: values.map((value) => ({ value, name: value })),
  };
}

export function fakeGrok(scripts: readonly FakeGrokScript[]) {
  const spawned: SpawnedGrok[] = [];
  const installs: string[][] = [];
  const encoder = new TextEncoder();

  const spawn = (command: ChildProcess.Command) =>
    Effect.gen(function* () {
      if (!Predicate.isTagged(command, "StandardCommand")) {
        return yield* Effect.die("a pipeline was spawned");
      }

      if (command.command === "sudo") {
        installs.push([...command.args]);

        return installRun(GROK_PATH);
      }

      const script = scripts[spawned.length];

      if (script === undefined) return yield* Effect.die(`no script for ${command.command}`);

      const record: SpawnedGrok = {
        program: command.command,
        args: command.args,
        env: command.options.env ?? {},
        received: [],
      };

      spawned.push(record);
      const stdout = yield* Queue.unbounded<Uint8Array, PlatformError.PlatformError | Cause.Done>();
      yield* Effect.addFinalizer(() => Queue.end(stdout));
      const answers = new Map<string, Deferred.Deferred<Schema.Json>>();
      const queued = yield* Queue.unbounded<number | string>();
      const chosen = { model: "grok-4.6", effort: "high" };
      let running: Running | undefined;
      let played = 0;
      let asked = 0;

      const write = (message: Record<string, Schema.Json>) =>
        Queue.offer(
          stdout,
          encoder.encode(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`),
        ).pipe(Effect.asVoid);

      const update = (value: Schema.Json) =>
        write({
          method: "session/update",
          params: { sessionId: FAKE_GROK_SESSION, update: value },
        });

      const request = (method: string, params: Schema.Json) =>
        Effect.gen(function* () {
          asked += 1;
          const id = `ask-${asked}`;
          const answer = yield* Deferred.make<Schema.Json>();
          answers.set(id, answer);
          yield* write({ id, method, params });

          return yield* Deferred.await(answer);
        });

      const canceled = (kind: Record<string, Schema.Json>) => ({
        stopReason: "cancelled",
        _meta: kind,
      });

      const configOptions = () => [
        optionOf("model", "model", chosen.model, MODELS),
        optionOf("reasoning_effort", "thought_level", chosen.effort, EFFORTS),
      ];

      const play = (prompt: FakePrompt, turn: Running) =>
        Effect.gen(function* () {
          yield* write({ method: "_x.ai/queue/changed", params: { entries: [] } });

          for (const each of prompt.updates ?? []) yield* update(each);

          for (const method of prompt.requests ?? []) yield* request(method, {});

          for (const toolCall of prompt.asks ?? []) {
            const answer = Option.getOrUndefined(
              decodeAnswer(
                yield* request("session/request_permission", {
                  sessionId: FAKE_GROK_SESSION,
                  toolCall,
                  options: ASK_OPTIONS,
                }),
              ),
            );

            const rejected = answer?.outcome.optionId === "reject-once";

            if (rejected && answer?._meta === undefined) {
              return { result: canceled({ cancellationCategory: "PermissionRejected" }) };
            }
          }

          if (prompt.error !== undefined) return { error: prompt.error };

          if (
            prompt.steered !== undefined &&
            (yield* Deferred.await(turn.released)) === "canceled"
          ) {
            return { result: canceled({ cancellationCategory: "MidTurnAbort" }) };
          }

          return { result: { stopReason: "end_turn", _meta: { usage: RECORDED_USAGE } } };
        });

      yield* Queue.take(queued).pipe(
        Effect.flatMap((id) =>
          Effect.gen(function* () {
            const prompt = script.prompts[played] ?? {};
            played += 1;
            const turn: Running = { prompt, released: yield* Deferred.make<Release>() };
            running = turn;
            const answer = yield* play(prompt, turn);
            running = undefined;
            yield* write({ id, ...answer });
          }),
        ),
        Effect.forever,
        Effect.forkScoped,
      );

      const take = (message: FakeMessage) =>
        Effect.gen(function* () {
          record.received.push(message);
          const id = message.id ?? 0;

          if (message.method === undefined) {
            const waiting = answers.get(String(id));

            if (waiting !== undefined) yield* Deferred.succeed(waiting, message.result ?? null);

            return;
          }

          const params = Predicate.isObject(message.params) ? message.params : {};

          switch (message.method) {
            case "initialize":
              return yield* write({
                id,
                result: {
                  protocolVersion: 1,
                  agentCapabilities: { loadSession: true, promptCapabilities: { image: true } },
                },
              });
            case "authenticate":
              return yield* write({ id, result: {} });
            case "session/new":
              return yield* write({
                id,
                result: { sessionId: FAKE_GROK_SESSION, configOptions: configOptions() },
              });
            case "session/load":
              if (!(script.sessions ?? []).some((session) => session === params.sessionId)) {
                return yield* write({
                  id,
                  error: {
                    code: -32603,
                    message: "Path not found.",
                    data: { code: "FS_NOT_FOUND" },
                  },
                });
              }

              for (const each of script.replay ?? []) yield* update(each);

              return yield* write({ id, result: { configOptions: configOptions() } });
            case "session/set_config_option":
              if (params.configId === "model") {
                chosen.model = String(params.value);
                chosen.effort = "high";
              } else chosen.effort = String(params.value);

              return yield* write({ id, result: { configOptions: configOptions() } });
            case "session/cancel":
              if (running !== undefined) yield* Deferred.succeed(running.released, "canceled");

              return;
            case "session/prompt":
              if (running?.prompt.steered === FAKE_STEER.FOLDED) {
                yield* write({ id, result: canceled({ completionKind: "removedFromQueue" }) });
                yield* Deferred.succeed(running.released, "folded");

                return;
              }

              yield* Queue.offer(queued, id);

              return;
            default:
              return yield* write({
                id,
                error: { code: -32601, message: `no ${message.method}` },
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

      return handleOf(spawned.length + 1, stdout, Effect.succeed(true));
    });

  return {
    layer: Layer.succeed(ChildProcessSpawner.ChildProcessSpawner, ChildProcessSpawner.make(spawn)),
    spawned,
    installs,
  };
}
