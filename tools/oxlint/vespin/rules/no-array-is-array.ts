import type { ESTree } from "@oxlint/plugins";
import { defineRule } from "@oxlint/plugins";

import { repositoryPathOf, TYPESCRIPT_SOURCE } from "../shared/repository-path.ts";

const GLOBAL_HOSTS: ReadonlySet<string> = new Set(["globalThis", "window", "self"]);

interface ScopeLike {
  readonly references: readonly {
    readonly identifier: ESTree.Node;
    readonly resolved: { readonly defs: readonly unknown[] } | null;
  }[];
}

function isPropertyNamed(node: ESTree.MemberExpression, name: string): boolean {
  if (!node.computed) return node.property.type === "Identifier" && node.property.name === name;

  return node.property.type === "Literal" && node.property.value === name;
}

type ObjectDestructure = ESTree.ObjectPattern | ESTree.ObjectAssignmentTarget;
type ObjectDestructureProperty = ESTree.BindingProperty | ESTree.AssignmentTargetProperty;

function isKeyNamed(property: ObjectDestructureProperty, name: string): boolean {
  if (!property.computed) {
    return property.key.type === "Identifier" && property.key.name === name;
  }

  return property.key.type === "Literal" && property.key.value === name;
}

function isUnboundGlobal(scopes: readonly ScopeLike[], identifier: ESTree.Node): boolean {
  for (const scope of scopes) {
    const reference = scope.references.find(
      (candidate) =>
        candidate.identifier.start === identifier.start &&
        candidate.identifier.end === identifier.end,
    );
    if (reference !== undefined) {
      return reference.resolved === null || reference.resolved.defs.length === 0;
    }
  }

  return true;
}

function isGlobalArrayExpression(node: ESTree.Node, scopes: readonly ScopeLike[]): boolean {
  if (node.type === "ParenthesizedExpression") {
    return isGlobalArrayExpression(node.expression, scopes);
  }

  if (node.type === "Identifier" && node.name === "Array") {
    return isUnboundGlobal(scopes, node);
  }

  if (
    node.type === "MemberExpression" &&
    isPropertyNamed(node, "Array") &&
    node.object.type === "Identifier" &&
    GLOBAL_HOSTS.has(node.object.name)
  ) {
    return isUnboundGlobal(scopes, node.object);
  }

  return false;
}

function destructuredIsArray(pattern: ObjectDestructure): ObjectDestructureProperty | undefined {
  for (const property of pattern.properties) {
    if (property.type === "Property" && isKeyNamed(property, "isArray")) return property;
  }

  return undefined;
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
    return {
      before() {
        return TYPESCRIPT_SOURCE.test(repositoryPathOf(context.filename));
      },
      MemberExpression(node) {
        if (!isPropertyNamed(node, "isArray")) return;
        const scopes = context.sourceCode.scopeManager.scopes;
        if (isGlobalArrayExpression(node.object, scopes)) {
          context.report({ node, messageId: "arrayIsArray" });
        }
      },
      VariableDeclarator(node) {
        if (node.id.type !== "ObjectPattern" || node.init === null) return;
        const property = destructuredIsArray(node.id);
        if (property === undefined) return;
        if (isGlobalArrayExpression(node.init, context.sourceCode.scopeManager.scopes)) {
          context.report({ node: property, messageId: "arrayIsArray" });
        }
      },
      AssignmentExpression(node) {
        if (node.left.type !== "ObjectPattern") return;
        const property = destructuredIsArray(node.left);
        if (property === undefined) return;
        if (isGlobalArrayExpression(node.right, context.sourceCode.scopeManager.scopes)) {
          context.report({ node: property, messageId: "arrayIsArray" });
        }
      },
    };
  },
});
