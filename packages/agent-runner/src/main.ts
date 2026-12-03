import { createInterface } from "node:readline";
import {
  NodeChildProcessSpawner,
  NodeFileSystem,
  NodeHttpClient,
  NodePath,
  NodeRuntime,
} from "@effect/platform-node";
import { Effect, Exit, Layer, Stream } from "effect";
import { AGY_MCP_RELAY_ARG, relayBearerOf, relayListedMarkOf, runAgyMcpRelay } from "./agy-mcp.js";
import { checkoutSnapshotsLive } from "./checkout-snapshot.js";
import { claudeCodeLive } from "./claude-code.js";
import { RunnerUnconfigured } from "./launch.js";
import { RUNNER_END, RUNNER_EXIT } from "./protocol.js";
import { providerProbeLive } from "./reconnect.js";
import { runAgent } from "./runner.js";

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
      NodeHttpClient.layerUndici,
      spawner,
      checkoutSnapshotsLive(process.env).pipe(Layer.provide(spawner)),
    ),
  ),
);

// The bundle runs as one of agy's MCP relays where agy starts it so (`agy-mcp.ts`), and as the runner otherwise.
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

  // Note that the relay's requests keep no clock of their own: our server answers a tool call only once it ends, which a
  // Mac command may take minutes past Node's default 300 s for headers, and agy already bounds each call (`timeoutSeconds`).
  const { Agent, setGlobalDispatcher } = yield* Effect.promise(() => import("undici"));
  setGlobalDispatcher(new Agent({ headersTimeout: 0, bodyTimeout: 0 }));
  yield* runAgyMcpRelay(relayUrl, relayServer, toolTimeoutSeconds, bearer, {
    stdin: process.stdin,
    stdout: process.stdout,
    stderr: process.stderr,
    onListed: relayListedMarkOf(process.env, relayServer),
  });

  return RUNNER_EXIT.ENDED;
});

NodeRuntime.runMain(relayUrl === undefined ? main : relay, {
  teardown: (exit) => process.exit(Exit.isSuccess(exit) ? Number(exit.value) : RUNNER_EXIT.FAILED),
});
