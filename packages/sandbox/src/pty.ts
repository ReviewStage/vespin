import { EXCESS_KEYS, unparsedWire, valueFromJsonText } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { Result, Schema, Stream } from "effect";

export const ptyExitSchema = Schema.Struct({ type: Schema.Literal("exit"), code: Schema.Int });

const readPtyExit = readEither(ptyExitSchema, { excess: EXCESS_KEYS.DROP });

export type PtyFrame = { readonly text: string } | { readonly bytes: Uint8Array };

export function ptyLinesOf(frames: Stream.Stream<PtyFrame>): Stream.Stream<string> {
  const decoder = new TextDecoder();

  return frames.pipe(
    Stream.takeWhile(
      (frame) =>
        "bytes" in frame ||
        Result.isFailure(readPtyExit(unparsedWire(valueFromJsonText(frame.text)))),
    ),
    Stream.map((frame) =>
      "bytes" in frame ? decoder.decode(frame.bytes, { stream: true }) : frame.text,
    ),
    Stream.splitLines,
  );
}
