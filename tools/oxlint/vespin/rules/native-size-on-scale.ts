import type { ESTree } from "@oxlint/plugins";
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

type Binding = { readonly init: ESTree.Expression };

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
    let tokens = new Set<string>();
    let bindings = new Map<string, Binding>();
    let styles: ESTree.Node[] = [];
    let sums: ESTree.BinaryExpression[] = [];

    function resolved(node: ESTree.Node, seen: Set<string>): ESTree.Node | undefined {
      const bare = unwrapped(node);
      if (bare.type === "Identifier") {
        if (seen.has(bare.name)) return undefined;
        const binding = bindings.get(bare.name);
        if (binding === undefined) return undefined;
        seen.add(bare.name);
        return unwrapped(binding.init);
      }
      if (
        bare.type === "MemberExpression" &&
        !bare.computed &&
        bare.property.type === "Identifier"
      ) {
        const owner = resolved(bare.object, seen);
        return owner === undefined ? undefined : propertyOf(owner, bare.property.name);
      }
      return undefined;
    }

    function rootName(node: ESTree.Node): string | undefined {
      const bare = unwrapped(node);
      if (bare.type === "Identifier") return bare.name;
      return bare.type === "MemberExpression" ? rootName(bare.object) : undefined;
    }

    function isToken(node: ESTree.Node): boolean {
      const root = rootName(node);
      return root !== undefined && tokens.has(root);
    }

    function isNamedCount(node: ESTree.Node): boolean {
      const bare = unwrapped(node);
      if (bare.type !== "Identifier" || isToken(bare)) return false;
      const target = resolved(bare, new Set());
      return target?.type === "Literal" && Number.isInteger(target.value);
    }

    function isFixed(node: ESTree.Node, seen: Set<string>): boolean {
      const bare = unwrapped(node);
      if (bare.type === "Literal") return typeof bare.value === "number";
      if (bare.type === "UnaryExpression")
        return bare.operator === "-" && isFixed(bare.argument, seen);
      if (
        isArithmetic(bare) &&
        bare.operator === "*" &&
        (isNamedCount(bare.left) || isNamedCount(bare.right))
      ) {
        return false;
      }
      if (isArithmetic(bare)) return isFixed(bare.left, seen) && isFixed(bare.right, seen);
      if (isToken(bare)) return true;
      const target = resolved(bare, seen);
      return target !== undefined && isFixed(target, seen);
    }

    function touchesToken(node: ESTree.Node, seen: Set<string>): boolean {
      const bare = unwrapped(node);
      if (isToken(bare)) return true;
      if (bare.type === "UnaryExpression") return touchesToken(bare.argument, seen);
      if (isArithmetic(bare))
        return touchesToken(bare.left, seen) || touchesToken(bare.right, seen);
      const target = resolved(bare, seen);
      return target !== undefined && touchesToken(target, seen);
    }

    function isTokenSum(node: ESTree.BinaryExpression): boolean {
      return isFixed(node, new Set()) && touchesToken(node, new Set());
    }

    function reportLiterals(
      node: ESTree.Node,
      reported: Set<ESTree.Node>,
      seen: Set<string>,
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
        for (const side of [bare.left, bare.right]) {
          const other = side === bare.left ? bare.right : bare.left;
          if (unwrapped(side).type === "Literal" || unwrapped(other).type !== "Literal") continue;
          reportLiterals(side, reported, seen);
        }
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
        if (rootName(bare.callee) !== "Math") return;
        for (const argument of bare.arguments) reportLiterals(argument, reported, seen);
        return;
      }
      if (isToken(bare)) return;
      const target = resolved(bare, seen);
      if (target !== undefined) reportLiterals(target, reported, seen);
    }

    return {
      before() {
        if (!isNativeStyleSource(context.filename)) return false;
        tokens = new Set();
        bindings = new Map();
        styles = [];
        sums = [];
        return true;
      },
      ImportDeclaration(node) {
        if (!SIZE_TOKEN_MODULE.test(node.source.value)) return;
        for (const specifier of node.specifiers) tokens.add(specifier.local.name);
      },
      VariableDeclarator(node) {
        if (node.id.type !== "Identifier" || node.init === null || node.init === undefined) return;
        if (node.parent.type !== "VariableDeclaration" || node.parent.kind !== "const") return;
        bindings.set(node.id.name, { init: node.init });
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
