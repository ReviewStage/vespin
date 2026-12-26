import type { JsonSchemaNode } from "@repo/wire";
import { emitJsonSchema, type StandardSchemaWithJson, standardSchemaOf } from "@repo/wire/effect";
import type { Schema } from "effect";

const LISTED_BOUNDS = {
  MIN_LENGTH_SHOWN_ABOVE: 1,
  MAX_LENGTH_SHOWN_ABOVE: 64,
} as const;

type ListedLeaf = Exclude<
  JsonSchemaNode,
  { readonly type: "array" | "object" } | { readonly anyOf: unknown }
>;

type ListedSchemaNode =
  | ListedLeaf
  | {
      readonly type: "array";
      readonly description?: string;
      readonly items: ListedSchemaNode;
      readonly minItems?: number;
      readonly maxItems?: number;
    }
  | {
      readonly type: "object";
      readonly description?: string;
      readonly properties: { readonly [key: string]: ListedSchemaNode };
      readonly required: readonly string[];
    }
  | { readonly type: "object"; readonly description?: string; readonly additionalProperties: true }
  | { readonly anyOf: readonly ListedSchemaNode[]; readonly description?: string };

export function listedNode(node: JsonSchemaNode): ListedSchemaNode {
  if ("anyOf" in node) return { ...node, anyOf: node.anyOf.map(listedNode) };

  if (node.type === "string") {
    const { minLength, maxLength, ...rest } = node;

    return {
      ...rest,
      ...(minLength !== undefined && minLength > LISTED_BOUNDS.MIN_LENGTH_SHOWN_ABOVE
        ? { minLength }
        : undefined),
      ...(maxLength !== undefined && maxLength > LISTED_BOUNDS.MAX_LENGTH_SHOWN_ABOVE
        ? { maxLength }
        : undefined),
    };
  }

  if (node.type === "array") return { ...node, items: listedNode(node.items) };

  if (node.type === "object" && "properties" in node) {
    const { additionalProperties: _refused, properties, ...rest } = node;

    return {
      ...rest,
      properties: Object.fromEntries(
        Object.entries(properties).map(([key, value]) => [key, listedNode(value)]),
      ),
    };
  }

  return node;
}

export function listedSchemaOf<S extends Schema.Top & Schema.ConstraintDecoder<unknown>>(
  schema: S,
): StandardSchemaWithJson<S> {
  const standard = standardSchemaOf(schema)["~standard"];
  const node = listedNode(emitJsonSchema(schema));

  return {
    "~standard": { ...standard, jsonSchema: { input: () => node, output: () => node } },
  };
}
