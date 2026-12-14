import type { ESTree } from "@oxlint/plugins";
import { defineRule } from "@oxlint/plugins";

import { repositoryPathOf, TYPESCRIPT_SOURCE } from "../shared/repository-path.ts";

const GLOBAL_HOSTS: ReadonlySet<string> = new Set(["globalThis", "window", "self"]);

function isPropertyNamed(node: ESTree.MemberExpression, name: string): boolean {
  if (!node.computed) return node.property.type === "Identifier" && node.property.name === name;

  return node.property.type === "Literal" && node.property.value === name;
}

function isGlobalArrayMember(node: ESTree.Expression): boolean {
  if (node.type !== "MemberExpression") return false;
  if (!isPropertyNamed(node, "Array")) return false;

  return node.object.type === "Identifier" && GLOBAL_HOSTS.has(node.object.name);
}

function importsEffectArray(node: ESTree.ImportDeclaration): boolean {
  const source = node.source.value;
  if (source === "effect") {
    return node.specifiers.some(
      (specifier) =>
        specifier.type === "ImportSpecifier" &&
        specifier.imported.type === "Identifier" &&
        specifier.imported.name === "Array" &&
        specifier.local.name === "Array",
    );
  }

  if (source === "effect/Array") {
    return node.specifiers.some(
      (specifier) =>
        specifier.type === "ImportNamespaceSpecifier" && specifier.local.name === "Array",
    );
  }

  return false;
}

export const noArrayIsArrayRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow global Array.isArray; narrow wire values with isWireArray from @repo/wire or non-wire values with Effect's Array.isArray.",
    },
    messages: {
      arrayIsArray:
        'Avoid global `Array.isArray`, which narrows `WireValue` and `unknown` to `any[]`. Use `isWireArray` from `@repo/wire` for wire values, or Effect\'s `Array.isArray` (`import { Array as Arr } from "effect"`) for non-wire values.',
    },
  },
  createOnce(context) {
    let effectArrayBound = false;

    return {
      before() {
        effectArrayBound = false;

        return TYPESCRIPT_SOURCE.test(repositoryPathOf(context.filename));
      },
      ImportDeclaration(node) {
        if (importsEffectArray(node)) effectArrayBound = true;
      },
      MemberExpression(node) {
        if (!isPropertyNamed(node, "isArray")) return;
        if (isGlobalArrayMember(node.object)) {
          context.report({ node, messageId: "arrayIsArray" });

          return;
        }
        if (
          !effectArrayBound &&
          node.object.type === "Identifier" &&
          node.object.name === "Array"
        ) {
          context.report({ node, messageId: "arrayIsArray" });
        }
      },
    };
  },
});
