import type { WireBoundaryInput } from "@repo/wire";
import { Effect, Exit, Option, type Path, Queue, Schema } from "effect";
import type * as FileSystem from "effect/FileSystem";
import { type KnownHashes, mirrorMatched } from "./mirror-disk.js";
import {
  mirrorForgetSchema,
  type mirrorMatchAnswerSchema,
  mirrorMatchRequestSchema,
} from "./mirror-match-remote.js";

const readSent = Schema.decodeUnknownOption(
  Schema.Union([mirrorMatchRequestSchema, mirrorForgetSchema]),
);

export interface MirrorMatchParentPort {
  readonly onMessage: (listener: (message: WireBoundaryInput) => void) => void;
  readonly postMessage: (message: typeof mirrorMatchAnswerSchema.Encoded) => void;
}

export function serveMirrorMatch(
  port: MirrorMatchParentPort,
): Effect.Effect<never, never, FileSystem.FileSystem | Path.Path> {
  return Effect.gen(function* () {
    const sent = yield* Queue.unbounded<unknown>();
    const knownByMirror = new Map<string, KnownHashes>();

    port.onMessage((message) => {
      Queue.offerUnsafe(sent, message);
    });

    const answer = (request: typeof mirrorMatchRequestSchema.Type) =>
      Effect.gen(function* () {
        const known = knownByMirror.get(request.root) ?? new Map();
        knownByMirror.set(request.root, known);

        const asked = yield* Effect.exit(
          mirrorMatched(request.root, request.listed, request.files, known),
        );

        port.postMessage(
          Exit.isSuccess(asked) ? { id: request.id, asked: asked.value } : { id: request.id },
        );
      });

    return yield* Effect.forever(
      Effect.flatMap(Queue.take(sent), (message) =>
        Option.match(readSent(message), {
          onNone: () => Effect.logWarning("The matching process was sent what is not a match"),
          onSome: (read) =>
            "forgotten" in read
              ? Effect.sync(() => knownByMirror.delete(read.forgotten))
              : answer(read),
        }),
      ),
    );
  });
}
