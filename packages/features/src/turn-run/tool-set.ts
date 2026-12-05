import {
  EXCESS_KEYS,
  jsonRoundTrip,
  type UnparsedWireValue,
  unparsedWire,
  type WireBoundaryInput,
} from "@repo/wire";
import { emitJsonSchema, readEither } from "@repo/wire/effect";
import { type JSONSchema7, jsonSchema, type Tool, tool } from "ai";
import { Result, type Schema } from "effect";

function validatedInput(schema: Schema.Codec<unknown, UnparsedWireValue>) {
  return jsonSchema<unknown>(
    // SAFETY: `emitJsonSchema` emits one JSON Schema object, so its plain-object form is the SDK's `JSONSchema7`, which `jsonRoundTrip`'s `WireValue` is wider than.
    jsonRoundTrip(emitJsonSchema(schema)) as JSONSchema7,
    {
      validate: (value) => {
        // SAFETY: the SDK hands the part's input back as it was stored, which is JSON; the read is the validation.
        // A key the tool's schema does not name is dropped rather than refused, so a row stored
        // under a wider schema than this build declares still reads as the call it was.
        const read = readEither(schema, { excess: EXCESS_KEYS.DROP })(
          unparsedWire(value as WireBoundaryInput),
        );

        return Result.match(read, {
          onSuccess: (value) => ({ success: true as const, value }),
          onFailure: (refused) => ({
            success: false as const,
            error: new Error(`${refused.refusal} at ${refused.path.map(String).join(".")}`),
          }),
        });
      },
    },
  );
}

export function wireValidatedTool(
  description: string,
  inputSchema: Schema.Codec<unknown, UnparsedWireValue>,
): Tool {
  return tool({ description, inputSchema: validatedInput(inputSchema) });
}
