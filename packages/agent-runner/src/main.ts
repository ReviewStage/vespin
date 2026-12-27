import { createInterface } from "node:readline";
import { text } from "node:stream/consumers";
import {
  NodeChildProcessSpawner,
  NodeFileSystem,
  NodePath,
  NodeRuntime,
} from "@effect/platform-node";
import { Effect, Exit, Layer, Stream } from "effect";
import { AGY_CONTEXT_HOOK_ARG, answerAgyContextHook } from "./agy-context.js";
import { AGY_MCP_RELAY_ARG, relayBearerOf, relayListedMarkOf, runAgyMcpRelay } from "./agy-mcp.js";
import { checkoutSnapshotsLive } from "./checkout-snapshot.js";
import { claudeCodeLive } from "./harness/claude-code-adapter.js";
import { RunnerUnconfigured } from "./launch.js";
import { RUNNER_END, RUNNER_EXIT } from "./protocol.js";
import { providerProbeLive } from "./reconnect.js";
import { runAgent } from "./runner.js";
import { SERVICE_AGENT, serviceHttp } from "./service-http.js";

const stdin: AsyncIterable<string> = {
  [Symbol.asyncIterator]: () =>
    createInterface({ input: process.stdin, crlfDelay: Number.POSITIVE_INFINITY })[
      Symbol.asyncIterator
    ](),
};

const stdinLines = Stream.fromAsyncIterable(stdin, () => undefined).pipe(
  Stream.catch(() => Stream.empty),
);

const spawner = NodeChildProcessSpawner.layer.pipe(
  Layer.provide(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer)),
);

const main = runAgent({ lines: stdinLines, env: process.env }).pipe(
  Effect.scoped,
  Effect.map((end) => (end === RUNNER_END.FAILED ? RUNNER_EXIT.FAILED : RUNNER_EXIT.ENDED)),
  Effect.catch((error) =>
    Effect.logError(`agent-runner: ${error._tag}: ${error.detail}`).pipe(
      Effect.as(
        error instanceof RunnerUnconfigured ? RUNNER_EXIT.UNCONFIGURED : RUNNER_EXIT.FAILED,
      ),
    ),
  ),
  Effect.provide(
    Layer.mergeAll(
      claudeCodeLive,
      providerProbeLive,
      serviceHttp(),
      spawner,
      checkoutSnapshotsLive(process.env).pipe(Layer.provide(spawner)),
    ),
  ),
);

const [relayUrl, relayServer, relayToolTimeout] =
  process.argv[2] === AGY_MCP_RELAY_ARG ? [process.argv[3], process.argv[4], process.argv[5]] : [];

const relay = Effect.gen(function* () {
  const bearer = relayBearerOf(process.env);

  const toolTimeoutSeconds = Number(relayToolTimeout);

  if (
    relayUrl === undefined ||
    relayServer === undefined ||
    bearer === undefined ||
    !(toolTimeoutSeconds > 0)
  ) {
    return RUNNER_EXIT.UNCONFIGURED;
  }

  const { Agent, setGlobalDispatcher } = yield* Effect.promise(() => import("undici"));
  setGlobalDispatcher(new Agent({ ...SERVICE_AGENT, headersTimeout: 0, bodyTimeout: 0 }));
  yield* runAgyMcpRelay(relayUrl, relayServer, toolTimeoutSeconds, bearer, {
    stdin: process.stdin,
    stdout: process.stdout,
    stderr: process.stderr,
    onListed: relayListedMarkOf(process.env, relayServer),
  });

  return RUNNER_EXIT.ENDED;
});

const contextHook = Effect.promise(() => text(process.stdin)).pipe(
  Effect.flatMap((input) =>
    Effect.promise(
      () =>
        new Promise<number>((done) => {
          const answer = answerAgyContextHook(
            process.argv[4] ?? process.env.HOME ?? "",
            process.argv[3] ?? "",
            input,
          );

          process.stdout.write(answer, (failed) =>
            done(failed === undefined || failed === null ? RUNNER_EXIT.ENDED : RUNNER_EXIT.FAILED),
          );
        }),
    ),
  ),
);

const entry =
  process.argv[2] === AGY_CONTEXT_HOOK_ARG ? contextHook : relayUrl === undefined ? main : relay;

NodeRuntime.runMain(entry, {
  teardown: (exit) => process.exit(Exit.isSuccess(exit) ? Number(exit.value) : RUNNER_EXIT.FAILED),
});
