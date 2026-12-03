import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { serveMirrorMatch } from "@repo/host/mirror-match-worker";
import { Effect, Layer } from "effect";

const { parentPort } = process;

Effect.runFork(
  serveMirrorMatch({
    onMessage: (listener) => {
      parentPort.on("message", (event) => listener(event.data));
    },
    postMessage: (message) => parentPort.postMessage(message),
  }).pipe(Effect.provide(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer))),
);
