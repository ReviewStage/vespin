import {
  isRecord,
  isWireArray,
  type JsonSchemaNode,
  type WireRecord,
  type WireValue,
} from "@repo/wire";
import { emitJsonSchema } from "@repo/wire/effect";
import type { Schema } from "effect";

const ONLY_VALIDATES = new Map<string, (value: WireValue) => boolean>([
  ["pattern", () => true],
  ["minLength", () => true],
  ["exclusiveMinimum", () => true],
  ["minimum", (value) => value === 0 || value === 1],
  ["minItems", (value) => value === 0 || value === 1],
  ["required", (value) => isWireArray(value) && value.length === 0],
  ["additionalProperties", (value) => value === false],
]);

function mapped(node: WireRecord, key: string, value: WireValue): WireValue {
  if (key === "anyOf" && isWireArray(value)) return value.filter(isRecord).map(modelNode);

  if (key === "items" && isRecord(value)) return modelNode(value);

  if (key !== "properties" || !isRecord(value) || node.type !== "object") return value;

  return Object.fromEntries(
    Object.entries(value).map(([name, property]) => [
      name,
      isRecord(property) ? modelNode(property) : property,
    ]),
  );
}

export function modelNode(node: JsonSchemaNode | WireRecord): WireRecord {
  const held: WireRecord = node;

  return Object.fromEntries(
    Object.entries(held)
      .filter(([key, value]) => ONLY_VALIDATES.get(key)?.(value) !== true)
      .map(([key, value]) => [key, mapped(held, key, value)]),
  );
}

export function modelInputSchema(schema: Schema.Top): WireRecord {
  return modelNode(emitJsonSchema(schema));
}
