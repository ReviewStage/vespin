import type {
  Options,
  PermissionResult,
  SDKMessage,
  SDKUserMessage,
} from "@anthropic-ai/claude-agent-sdk";
import { Deferred, Effect, Exit, Layer, Queue, Stream } from "effect";
import { ClaudeCode, type ClaudeCodeSession, type StartedClaudeCode } from "../claude-code.js";
import type { PermissionAsk, Step, StopReport } from "./recorded-stream.js";

type EffortSetting = Parameters<ClaudeCodeSession["applyFlagSettings"]>[0]["effortLevel"];

interface CliRecord {
  options: Options | undefined;
  readonly prompts: SDKUserMessage[];
  interrupts: number;
  readonly models: (string | undefined)[];
  readonly efforts: EffortSetting[];
  readonly fastModes: (boolean | null | undefined)[];
  readonly permissions: (PermissionResult | null)[];
  closed: boolean;
}

function stopHookOf(options: Options) {
  const hook = options.hooks?.Stop?.[0]?.hooks[0];

  if (hook === undefined) throw new Error("the runner registered no Stop hook");

  return hook;
}

export const fakeClaudeCode = Effect.fn("agent-runner/fakeClaudeCode")(function* (
  steps: readonly Step[],
  chain: readonly string[] | null = [],
  answering = true,
) {
  const prompted = yield* Queue.unbounded<SDKUserMessage>();
  const unread = yield* Queue.unbounded<string>();
  const released = yield* Deferred.make<void>();
  const interrupted = yield* Deferred.make<void>();
  const closing = yield* Deferred.make<void>();

  const record: CliRecord = {
    options: undefined,
    prompts: [],
    interrupts: 0,
    models: [],
    efforts: [],
    fastModes: [],
    permissions: [],
    closed: false,
  };

  const query = (params: {
    readonly prompt: AsyncIterable<SDKUserMessage>;
    readonly options: Options;
  }): ClaudeCodeSession => {
    const taken: string[] = [];
    const held = new Set(params.options.resume === undefined ? [] : (chain ?? []));

    const prompts = Stream.fromAsyncIterable(params.prompt, (cause) => cause).pipe(
      Stream.filter((prompt) => prompt.uuid === undefined || !held.has(prompt.uuid)),
      Stream.tap((prompt) =>
        Effect.sync(() => record.prompts.push(prompt)).pipe(
          Effect.andThen(Queue.offer(prompted, prompt)),
          Effect.andThen(Queue.offer(unread, prompt.uuid ?? "")),
        ),
      ),
      Stream.drain,
    );

    const runHook = (report: StopReport) => {
      const hook = stopHookOf(params.options);

      return Effect.promise((signal) =>
        hook(
          {
            hook_event_name: "Stop",
            session_id: "fake",
            transcript_path: "/home/agent/.claude/projects/fake.jsonl",
            cwd: params.options.cwd ?? "",
            stop_hook_active: false,
            ...report,
          },
          undefined,
          { signal },
        ),
      );
    };

    const askHost = (ask: PermissionAsk) =>
      Effect.gen(function* () {
        if (params.options.permissionMode === "bypassPermissions") return;
        const canUseTool = params.options.canUseTool;

        if (canUseTool === undefined)
          return yield* Effect.die("canUseTool callback is not provided.");
        const answer = yield* Deferred.make<PermissionResult | null>();

        const asked = Effect.callback<void>((resume, signal) => {
          void canUseTool(ask.toolName, { ...ask.input }, { ...ask, signal }).then((result) => {
            Deferred.doneUnsafe(answer, Exit.succeed(result));
            resume(Effect.void);
          });
        });

        yield* Effect.raceFirst(asked, Deferred.await(interrupted));
        record.permissions.push(yield* Deferred.await(answer));
      });

    const play = (step: Step): Stream.Stream<SDKMessage> => {
      if ("askPermission" in step)
        return Stream.drain(Stream.fromEffect(askHost(step.askPermission)));

      if ("emit" in step) {
        const message: SDKMessage = JSON.parse(JSON.stringify(step.emit));

        if (message.type === "result" && step.namesNoPrompt !== true) {
          message.user_message_uuids = taken.splice(0);
        }

        return Stream.make(message);
      }

      if ("awaitPrompt" in step) {
        return Stream.drain(
          Stream.fromEffect(Effect.map(Queue.take(unread), (uuid) => taken.push(uuid))),
        );
      }

      if ("untilInterrupted" in step)
        return Stream.drain(Stream.fromEffect(Deferred.await(interrupted)));

      if ("untilReleased" in step) return Stream.drain(Stream.fromEffect(Deferred.await(released)));

      return Stream.drain(Stream.fromEffect(runHook(step.stopHook)));
    };

    const script = Stream.fromIterable<Step>([{ awaitPrompt: true }, ...steps]).pipe(
      Stream.flatMap(play),
    );

    const messages = Stream.toAsyncIterable(
      Stream.merge(script, prompts).pipe(Stream.interruptWhen(Deferred.await(closing))),
    );

    async function* read() {
      for await (const message of messages) yield message;
    }

    const sdkMessages = read();

    const answer = (): Promise<undefined> =>
      answering ? Promise.resolve(undefined) : Promise.race([]);

    return {
      [Symbol.asyncIterator]: () => sdkMessages,
      interrupt: () => {
        record.interrupts += 1;

        if (answering) Deferred.doneUnsafe(interrupted, Exit.void);

        return answer();
      },
      setModel: (model) => {
        record.models.push(model);

        return answer();
      },
      applyFlagSettings: (settings) => {
        if ("effortLevel" in settings) record.efforts.push(settings.effortLevel);

        if ("fastMode" in settings) record.fastModes.push(settings.fastMode);

        return answer();
      },
      close: () => {
        record.closed = true;
        Deferred.doneUnsafe(closing, Exit.void);
      },
    };
  };

  const startup = async (options: Options): Promise<StartedClaudeCode> => {
    record.options = options;

    return { query: (prompt) => query({ prompt, options }) };
  };

  const release = Deferred.succeed(released, undefined);

  const sessionChain = async () => {
    if (chain === null) throw new Error("the session could not be read");

    return chain;
  };

  return {
    layer: Layer.succeed(ClaudeCode, { startup, sessionChain }),
    record,
    prompted,
    release,
  };
});
