import type { ESTree, Scope, Variable } from "@oxlint/plugins";
import { defineRule } from "@oxlint/plugins";

import { attributeName, calleeName } from "../shared/jsx.ts";
import {
  isNativeStyleSource,
  SIZE_CALLS,
  SIZE_KEYS,
  SIZE_TOKEN_MODULE,
} from "../shared/native-size-guard.ts";

const ARITHMETIC: ReadonlySet<string> = new Set(["+", "-", "*", "/"]);

const FACTOR: ReadonlySet<string> = new Set(["*", "/"]);

const UNIT_POINTS: ReadonlySet<string> = new Set(["endPoint", "startPoint"]);

type Resolution = { readonly target: ESTree.Node; readonly seen: ReadonlySet<ESTree.Node> };

function unwrapped(node: ESTree.Node): ESTree.Node {
  if (
    node.type === "TSAsExpression" ||
    node.type === "TSSatisfiesExpression" ||
    node.type === "TSNonNullExpression" ||
    node.type === "ParenthesizedExpression"
  ) {
    return unwrapped(node.expression);
  }
  return node;
}

function keyName(property: Pick<ESTree.ObjectProperty, "computed" | "key">): string | undefined {
  if (property.computed) return undefined;
  if (property.key.type === "Identifier") return property.key.name;
  return property.key.type === "Literal" && typeof property.key.value === "string"
    ? property.key.value
    : undefined;
}

function propertyOf(object: ESTree.Node, name: string): ESTree.Node | undefined {
  if (object.type !== "ObjectExpression") return undefined;
  for (const property of object.properties) {
    if (property.type === "Property" && keyName(property) === name) return property.value;
  }
  return undefined;
}

function isArithmetic(node: ESTree.Node): node is ESTree.BinaryExpression {
  return node.type === "BinaryExpression" && ARITHMETIC.has(node.operator);
}

export const nativeSizeOnScaleRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require every size in a @repo/ui-native style to be one token of its scale: no numeric literal, and no arithmetic over a token.",
    },
    messages: {
      literal:
        "`{{value}}` is a hand-placed size in a style. Draw it with a step of `SPACE` or `RADIUS`, or a named size from `tokens/space.ts`; a size the scale lacks is added there.",
      arithmetic:
        "`{{text}}` is arithmetic over a size token. Name the size it lands on: a step of `SPACE` or `RADIUS`, or a named size in `tokens/space.ts`.",
    },
  },
  createOnce(context) {
    let styles: ESTree.Node[] = [];
    let sums: ESTree.BinaryExpression[] = [];

    function variableOf(identifier: ESTree.Node & { readonly name: string }): Variable | null {
      let scope: Scope | null = context.sourceCode.getScope(identifier);
      while (scope !== null) {
        const variable = scope.set.get(identifier.name);
        if (variable !== undefined) return variable;
        scope = scope.upper;
      }
      return null;
    }

    function onlyDefinition(identifier: ESTree.Node & { readonly name: string }) {
      const definitions = variableOf(identifier)?.defs ?? [];
      return definitions.length === 1 ? definitions[0] : undefined;
    }

    function constInit(
      identifier: ESTree.Node & { readonly name: string },
      seen: ReadonlySet<ESTree.Node>,
    ): Resolution | undefined {
      const definition = onlyDefinition(identifier);
      if (definition?.type !== "Variable") return undefined;
      const declarator = definition.node;
      if (declarator.type !== "VariableDeclarator" || seen.has(declarator)) return undefined;
      if (declarator.parent.type !== "VariableDeclaration" || declarator.parent.kind !== "const")
        return undefined;
      if (declarator.init === null || declarator.init === undefined) return undefined;
      return { target: unwrapped(declarator.init), seen: new Set(seen).add(declarator) };
    }

    function resolved(node: ESTree.Node, seen: ReadonlySet<ESTree.Node>): Resolution | undefined {
      const bare = unwrapped(node);
      if (bare.type === "Identifier") return constInit(bare, seen);
      if (
        bare.type === "MemberExpression" &&
        !bare.computed &&
        bare.property.type === "Identifier"
      ) {
        const owner = resolved(bare.object, seen);
        if (owner === undefined) return undefined;
        const value = propertyOf(owner.target, bare.property.name);
        return value === undefined ? undefined : { target: unwrapped(value), seen: owner.seen };
      }
      return undefined;
    }

    function rootIdentifier(
      node: ESTree.Node,
    ): (ESTree.Node & { readonly name: string }) | undefined {
      const bare = unwrapped(node);
      if (bare.type === "Identifier") return bare;
      return bare.type === "MemberExpression" ? rootIdentifier(bare.object) : undefined;
    }

    function isToken(node: ESTree.Node): boolean {
      const root = rootIdentifier(node);
      if (root === undefined) return false;
      const definition = onlyDefinition(root);
      if (definition?.type !== "ImportBinding") return false;
      const declaration = definition.node.parent;
      return (
        declaration?.type === "ImportDeclaration" &&
        SIZE_TOKEN_MODULE.test(declaration.source.value)
      );
    }

    function isCount(node: ESTree.Node, seen: ReadonlySet<ESTree.Node>): boolean {
      const bare = unwrapped(node);
      if (bare.type === "Literal") return typeof bare.value === "number";
      if (bare.type === "UnaryExpression")
        return bare.operator === "-" && isCount(bare.argument, seen);
      if (isArithmetic(bare)) return isCount(bare.left, seen) && isCount(bare.right, seen);
      if (isToken(bare)) return false;
      const target = resolved(bare, seen);
      return target !== undefined && isCount(target.target, target.seen);
    }

    function isWholeCount(node: ESTree.Node, seen: ReadonlySet<ESTree.Node>): boolean {
      const bare = unwrapped(node);
      if (bare.type === "Literal") return Number.isInteger(bare.value);
      if (isToken(bare)) return false;
      const target = resolved(bare, seen);
      return target !== undefined && isWholeCount(target.target, target.seen);
    }

    function isNamedCount(node: ESTree.Node, seen: ReadonlySet<ESTree.Node>): boolean {
      return unwrapped(node).type === "Identifier" && isWholeCount(node, seen);
    }

    function isScaledToken(node: ESTree.BinaryExpression, seen: ReadonlySet<ESTree.Node>): boolean {
      if (node.operator !== "*") return false;
      return (
        (isNamedCount(node.right, seen) && touchesToken(node.left, seen)) ||
        (isNamedCount(node.left, seen) && touchesToken(node.right, seen))
      );
    }

    function isFixed(node: ESTree.Node, seen: ReadonlySet<ESTree.Node>): boolean {
      const bare = unwrapped(node);
      if (bare.type === "Literal") return typeof bare.value === "number";
      if (bare.type === "UnaryExpression")
        return bare.operator === "-" && isFixed(bare.argument, seen);
      if (isArithmetic(bare)) {
        if (isScaledToken(bare, seen)) return false;
        return isFixed(bare.left, seen) && isFixed(bare.right, seen);
      }
      if (isToken(bare)) return true;
      const target = resolved(bare, seen);
      return target !== undefined && isFixed(target.target, target.seen);
    }

    function touchesToken(node: ESTree.Node, seen: ReadonlySet<ESTree.Node>): boolean {
      const bare = unwrapped(node);
      if (isToken(bare)) return true;
      if (bare.type === "UnaryExpression") return touchesToken(bare.argument, seen);
      if (isArithmetic(bare))
        return touchesToken(bare.left, seen) || touchesToken(bare.right, seen);
      const target = resolved(bare, seen);
      return target !== undefined && touchesToken(target.target, target.seen);
    }

    function isTokenSum(node: ESTree.BinaryExpression): boolean {
      return isFixed(node, new Set()) && touchesToken(node, new Set());
    }

    function sizeSides(
      node: ESTree.BinaryExpression,
      seen: ReadonlySet<ESTree.Node>,
    ): readonly ESTree.Node[] {
      if (isScaledToken(node, seen)) return [];
      const sides = [node.left, node.right];
      const sizes = sides.filter((side) => !isCount(side, seen));
      if (sizes.length > 0) return sizes;
      const named = sides.filter((side) => unwrapped(side).type !== "Literal");
      return named.length > 0 ? named : [node.left];
    }

    function reportLiterals(
      node: ESTree.Node,
      reported: Set<ESTree.Node>,
      seen: ReadonlySet<ESTree.Node>,
    ): void {
      const bare = unwrapped(node);
      if (bare.type === "Literal") {
        if (typeof bare.value !== "number" || !Number.isInteger(bare.value) || bare.value === 0)
          return;
        if (reported.has(bare)) return;
        reported.add(bare);
        context.report({ node: bare, messageId: "literal", data: { value: String(bare.value) } });
        return;
      }
      if (bare.type === "UnaryExpression") {
        reportLiterals(bare.argument, reported, seen);
        return;
      }
      if (isArithmetic(bare) && isTokenSum(bare)) return;
      if (isArithmetic(bare) && FACTOR.has(bare.operator)) {
        for (const side of sizeSides(bare, seen)) reportLiterals(side, reported, seen);
        return;
      }
      if (isArithmetic(bare) || bare.type === "LogicalExpression") {
        reportLiterals(bare.left, reported, seen);
        reportLiterals(bare.right, reported, seen);
        return;
      }
      if (bare.type === "ConditionalExpression") {
        reportLiterals(bare.consequent, reported, seen);
        reportLiterals(bare.alternate, reported, seen);
        return;
      }
      if (bare.type === "CallExpression") {
        if (rootIdentifier(bare.callee)?.name !== "Math") return;
        for (const argument of bare.arguments) reportLiterals(argument, reported, seen);
        return;
      }
      if (isToken(bare)) return;
      const target = resolved(bare, seen);
      if (target !== undefined) reportLiterals(target.target, reported, target.seen);
    }

    return {
      before() {
        if (!isNativeStyleSource(context.filename)) return false;
        styles = [];
        sums = [];
        return true;
      },
      ObjectExpression(node) {
        const owner = node.parent;
        if (owner.type === "Property" && owner.parent.type === "ObjectExpression") {
          const name = keyName(owner);
          if (name !== undefined && UNIT_POINTS.has(name)) return;
        }
        for (const property of node.properties) {
          if (property.type !== "Property") continue;
          const name = keyName(property);
          if (name !== undefined && SIZE_KEYS.has(name)) styles.push(property.value);
        }
      },
      JSXAttribute(node) {
        if (!SIZE_KEYS.has(attributeName(node))) return;
        if (node.value?.type === "JSXExpressionContainer") styles.push(node.value.expression);
      },
      CallExpression(node) {
        const name = calleeName(node.callee);
        if (name === undefined || !SIZE_CALLS.has(name)) return;
        for (const argument of node.arguments) styles.push(argument);
      },
      BinaryExpression(node) {
        if (ARITHMETIC.has(node.operator)) sums.push(node);
      },
      "Program:exit"() {
        const reported = new Set<ESTree.Node>();
        for (const style of styles) reportLiterals(style, reported, new Set());
        for (const sum of sums) {
          const parent = unwrapped(sum.parent);
          if (isArithmetic(parent) && isTokenSum(parent)) continue;
          if (!isTokenSum(sum)) continue;
          context.report({
            node: sum,
            messageId: "arithmetic",
            data: { text: context.sourceCode.getText(sum) },
          });
        }
      },
    };
  },
});
