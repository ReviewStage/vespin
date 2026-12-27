import { isRecord, isWireArray, type JsonSchemaNode, type UnparsedWireValue } from "@repo/wire";
import { emitJsonSchema } from "@repo/wire/effect";
import type { Schema } from "effect";

interface UnknownKeys {
  readonly place: string;
  readonly keys: readonly string[];
  readonly takes: readonly string[];
}

function branchesOf(node: JsonSchemaNode): readonly JsonSchemaNode[] {
  return "anyOf" in node ? node.anyOf.flatMap(branchesOf) : [node];
}

function unknownKeysAt(
  nodes: readonly JsonSchemaNode[],
  value: UnparsedWireValue,
  place: string,
): readonly UnknownKeys[] {
  const branches = nodes.flatMap(branchesOf);

  if (isWireArray(value)) {
    const items = branches.flatMap((node) => ("items" in node ? [node.items] : []));

    return value.flatMap((item, index) => unknownKeysAt(items, item, `${place}[${index}]`));
  }

  if (!isRecord(value)) return [];

  const objects = branches.flatMap((node) => ("properties" in node ? [node.properties] : []));
  const open = branches.some((node) => "additionalProperties" in node && node.additionalProperties);

  if (open || objects.length === 0) return [];
  const takes = [...new Set(objects.flatMap((properties) => Object.keys(properties)))];
  const keys = Object.keys(value).filter((key) => !takes.includes(key));

  const nested = takes.flatMap((key) =>
    unknownKeysAt(
      objects.flatMap((properties) => properties[key] ?? []),
      value[key],
      `${place}.${key}`,
    ),
  );

  return keys.length === 0 ? nested : [{ place, keys, takes }, ...nested];
}

function namedKeys(keys: readonly string[]): string {
  return keys.map((key) => `\`${key}\``).join(", ");
}

export function unknownKeysRefusal(
  tool: string,
  schema: Schema.Top,
  input: UnparsedWireValue,
  refusedByTool: readonly string[] = [],
): string | undefined {
  if (isRecord(input) && refusedByTool.some((key) => input[key] !== undefined)) return undefined;
  const unknown = unknownKeysAt([emitJsonSchema(schema)], input, tool);

  if (unknown.length === 0) return undefined;

  const words = unknown.map(({ place, keys, takes }) =>
    takes.length === 0
      ? `\`${place}\` takes no input, so leave out ${namedKeys(keys)}.`
      : `\`${place}\` takes no ${namedKeys(keys)}; it takes ${namedKeys(takes)}.`,
  );

  return `Not run, and nothing was done: ${words.join(" ")}`;
}
