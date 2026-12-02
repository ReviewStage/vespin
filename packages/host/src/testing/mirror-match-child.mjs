import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { Effect, Layer } from "effect";
import { serveMirrorMatch } from "../mirror-match-worker.js";

Effect.runFork(
  serveMirrorMatch({
    onMessage: (listener) => {
      process.on("message", listener);
    },
    postMessage: (message) => {
      process.send?.(message);
    },
  }).pipe(Effect.provide(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer))),
);
