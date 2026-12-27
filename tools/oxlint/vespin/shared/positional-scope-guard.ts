import type { ESTree } from "@oxlint/plugins";
import { Schema } from "effect";

import { readPluginFile, TYPESCRIPT_SOURCE } from "./repository-path.ts";
import { isTestOrSupportFile } from "./test-guard.ts";

const MODELS_TREE = "packages/database/src/models/";

const SCOPE_PARAMETERS: ReadonlySet<string> = new Set(["userId", "organizationId", "agentId"]);

const EFFECT_FUNCTIONS: ReadonlySet<string> = new Set(["fn", "fnUntraced"]);

export const POSITIONAL_SCOPE_BASELINE: Readonly<Record<string, readonly string[]>> =
  Schema.decodeUnknownSync(
    Schema.fromJsonString(
      Schema.Record(Schema.NonEmptyString, Schema.NonEmptyArray(Schema.NonEmptyString)),
    ),
  )(readPluginFile("positional-scope-baseline.json"));

export function isModelFile(file: string): boolean {
  return file.startsWith(MODELS_TREE) && TYPESCRIPT_SOURCE.test(file) && !isTestOrSupportFile(file);
}

function isEffectFunction(callee: ESTree.Node): boolean {
  if (callee.type === "CallExpression") return isEffectFunction(callee.callee);
  return (
    callee.type === "MemberExpression" &&
    callee.object.type === "Identifier" &&
    callee.object.name === "Effect" &&
    callee.property.type === "Identifier" &&
    EFFECT_FUNCTIONS.has(callee.property.name)
  );
}

export function scopeParameterOf(node: ESTree.Node | null | undefined): string | undefined {
  switch (node?.type) {
    case "FunctionDeclaration":
    case "TSDeclareFunction":
    case "FunctionExpression":
    case "ArrowFunctionExpression":
      for (const parameter of node.params) {
        const named = parameter.type === "AssignmentPattern" ? parameter.left : parameter;
        if (named.type === "Identifier" && SCOPE_PARAMETERS.has(named.name)) return named.name;
      }
      return undefined;
    case "CallExpression":
      return isEffectFunction(node.callee) ? scopeParameterOf(node.arguments[0]) : undefined;
    default:
      return undefined;
  }
}
