import path from "node:path";
import { NodeChildProcessSpawner, NodeFileSystem, NodePath } from "@effect/platform-node";
import { Duration, Effect, Layer, Option, Result } from "effect";
import * as FileSystem from "effect/FileSystem";
import { printed } from "./cli-install";

const SIPS = "/usr/bin/sips";

const ANSWER_WITHIN = Duration.seconds(20);

const services = Layer.provideMerge(
  NodeChildProcessSpawner.layer,
  Layer.mergeAll(NodeFileSystem.layer, NodePath.layer),
);

export const photoAsJpeg = (photo: Uint8Array): Effect.Effect<Option.Option<Uint8Array>> =>
  Effect.scoped(
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const folder = yield* fileSystem.makeTempDirectoryScoped({ prefix: "vespin-photo-" });
      const source = path.join(folder, "photo.heic");
      const target = path.join(folder, "photo.jpg");
      yield* fileSystem.writeFile(source, photo);

      const converted = yield* printed(
        SIPS,
        ["-s", "format", "jpeg", source, "--out", target],
        ANSWER_WITHIN,
      );

      if (Result.isFailure(converted)) return Option.none();

      return Option.some(yield* fileSystem.readFile(target));
    }),
  ).pipe(
    Effect.catch(() => Effect.succeed(Option.none<Uint8Array>())),
    Effect.provide(services),
  );
