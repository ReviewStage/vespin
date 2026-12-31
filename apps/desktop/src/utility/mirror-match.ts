import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { serveMirrorMatch } from "@repo/host/mirror-match-worker";
import { Effect, Layer } from "effect";
import { scriptPort } from "./script-port";

Effect.runFork(
  serveMirrorMatch(scriptPort()).pipe(
    Effect.provide(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer)),
  ),
);
