import {
  isRecord,
  isWireArray,
  isWireString,
  type UnparsedWireValue,
  type WireRecord,
  WireValueSchema,
} from "@repo/wire";
import type { ToolDefinition } from "@repo/wire/operation";
import { Result, Schema } from "effect";

export const ToolDifferenceSchema = Schema.Struct({
  byteEqual: Schema.Boolean,
  noWireForm: Schema.optionalKey(Schema.String),
  rootNotAnObject: Schema.optionalKey(Schema.Literal(true)),
  handWrittenInputs: Schema.optionalKey(Schema.Array(Schema.String)),
  generatedInputs: Schema.optionalKey(Schema.Array(Schema.String)),
  changedInputs: Schema.optionalKey(Schema.Array(Schema.String)),
  changedRequired: Schema.optionalKey(Schema.Array(Schema.String)),
});

const readNode = Schema.decodeUnknownSync(WireValueSchema);

const REQUEST_PARTS: ReadonlySet<string> = new Set(["params", "query", "body"]);

function inputsOf(node: WireRecord, within = ""): readonly (readonly [string, string])[] {
  const { anyOf, properties } = node;

  if (isWireArray(anyOf)) {
    return anyOf.filter(isRecord).flatMap((member) => inputsOf(member, within));
  }

  return Object.entries(isRecord(properties) ? properties : {}).flatMap(([name, property]) =>
    within === "" && REQUEST_PARTS.has(name) && isRecord(property) && property.type !== "string"
      ? inputsOf(property, `${name}.`)
      : [[`${within}${name}`, JSON.stringify(property)] as const],
  );
}

function requiredOf({ required }: WireRecord): readonly string[] {
  return isWireArray(required) ? required.filter(isWireString) : [];
}

function schemaDifference(handWritten: WireRecord, generated: WireRecord) {
  const ours = new Map(inputsOf(handWritten));
  const theirs = new Map(inputsOf(generated));
  const weRequire = new Set(requiredOf(handWritten));
  const theyRequire = new Set(requiredOf(generated));

  const changedRequired = [...ours.keys()].filter(
    (name) => theirs.has(name) && weRequire.has(name) !== theyRequire.has(name),
  );

  return {
    ...(generated.type === "object" ? undefined : { rootNotAnObject: true as const }),
    handWrittenInputs: [...ours.keys()].filter((name) => !theirs.has(name)),
    generatedInputs: [...theirs.keys()].filter((name) => !ours.has(name)),
    changedInputs: [...ours].flatMap(([name, node]) =>
      theirs.has(name) && theirs.get(name) !== node ? [name] : [],
    ),
    ...(changedRequired.length === 0 ? undefined : { changedRequired }),
  };
}

export function toolDifference(
  handWritten: {
    readonly name: string;
    readonly description: string;
    readonly inputSchema: object;
  },
  generated: ToolDefinition,
  asServed: (node: Result.Result.Success<ToolDefinition["inputSchema"]>) => object = (node) => node,
): typeof ToolDifferenceSchema.Type {
  if (Result.isFailure(generated.inputSchema)) {
    return { byteEqual: false, noWireForm: String(generated.inputSchema.failure) };
  }

  const ours: UnparsedWireValue = readNode(handWritten.inputSchema);
  const theirs: UnparsedWireValue = readNode(asServed(generated.inputSchema.success));

  if (!isRecord(ours) || !isRecord(theirs)) throw new Error("a tool's input schema is no object");

  const byteEqual =
    JSON.stringify([handWritten.name, handWritten.description, ours]) ===
    JSON.stringify([generated.name, generated.description, theirs]);

  return byteEqual ? { byteEqual } : { byteEqual, ...schemaDifference(ours, theirs) };
}
