import { createInterface } from "node:readline";
import {
  NodeChildProcessSpawner,
  NodeFileSystem,
  NodeHttpClient,
  NodePath,
  NodeRuntime,
} from "@effect/platform-node";
import { Effect, Exit, Layer, Stream } from "effect";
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

NodeRuntime.runMain(main, {
  teardown: (exit) => process.exit(Exit.isSuccess(exit) ? Number(exit.value) : RUNNER_EXIT.FAILED),
});
