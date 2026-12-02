import { unparsedWire } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { Effect, Result, type Schema } from "effect";
import { Base64 } from "effect/encoding";
import { CALL_FAULT, type CallAnswer } from "./account-call.js";

export interface ImageBody<Type extends string> {
  readonly contentType: Type;
  readonly base64: string;
}

export type ImageBodyUnread = Exclude<CallAnswer, { readonly response: Response }>;

function endedWith(cause: unknown): string | undefined {
  if (!(cause instanceof Error)) return undefined;

  return cause.cause instanceof Error ? cause.cause.name : cause.name;
}

export function imageBodyUnread<Type extends string>(
  read: ImageBody<Type> | ImageBodyUnread | undefined,
): read is ImageBodyUnread {
  return read !== undefined && "fault" in read;
}

export function imageBodyOf<Type extends string>(
  response: Response,
  types: Schema.Codec<Type, Type>,
): Effect.Effect<ImageBody<Type> | ImageBodyUnread | undefined> {
  const contentType = Result.getOrUndefined(
    readEither(types)(unparsedWire(response.headers.get("content-type"))),
  );

  if (contentType === undefined) return Effect.succeed(undefined);

  return Effect.promise(() =>
    response
      .arrayBuffer()
      .then(
        (bytes): ImageBody<Type> => ({ contentType, base64: Base64.encode(new Uint8Array(bytes)) }),
      )
      .catch((cause: unknown): ImageBodyUnread => {
        const name = endedWith(cause);

        return {
          fault: CALL_FAULT.NETWORK,
          ...(name === undefined ? undefined : { errorName: name }),
        };
      }),
  );
}
