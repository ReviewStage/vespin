import { unparsedWire, type WireRecord } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { Effect, Result, type Schema } from "effect";
import { InvalidParamsRefusal } from "./protocol.js";

export function invalid(message: string): Effect.Effect<never, InvalidParamsRefusal> {
  return Effect.fail(new InvalidParamsRefusal({ message }));
}

export function readParams<Params>(
  schema: Schema.Codec<Params, unknown>,
  params: WireRecord,
  sentence: string,
): Effect.Effect<Params, InvalidParamsRefusal> {
  const result = readEither(schema)(unparsedWire(params));

  return Result.isFailure(result) ? invalid(sentence) : Effect.succeed(result.success);
}
