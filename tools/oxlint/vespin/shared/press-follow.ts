import type { ESTree } from "@oxlint/plugins";

import { HANDLER_HOOKS, PRESS_PROPS } from "./busy-guard.ts";
import { attributeName, calleeName, childNodesOf, isFunction } from "./jsx.ts";

const FOLLOW_DEPTH = 4;

type Node = ESTree.Node;

export interface PressFollower {
  readonly hold: (name: string, value: Node) => void;
  readonly reaches: (handler: Node | null | undefined) => boolean;
  readonly pressReaches: (element: ESTree.JSXOpeningElement) => boolean;
}

interface Held {
  readonly value: Node;
  readonly scope: Node;
}

function scopeOf(value: Node): Node {
  let node = value;

  while (node.parent) {
    node = node.parent;

    if (node.type === "BlockStatement") return node;
  }

  return node;
}

function encloses(scope: Node, node: Node): boolean {
  return scope.range[0] <= node.range[0] && node.range[1] <= scope.range[1];
}

export interface HeldValues {
  readonly hold: (name: string, value: Node) => void;
  readonly seenFrom: (node: Node, name: string) => Node | undefined;
}

export function heldValues(): HeldValues {
  const held = new Map<string, Held[]>();

  return {
    hold(name, value) {
      held.set(name, [...(held.get(name) ?? []), { value, scope: scopeOf(value) }]);
    },
    seenFrom(node, name) {
      const seen = (held.get(name) ?? []).filter(({ scope }) => encloses(scope, node));
      const inner = seen.filter(({ scope }) => seen.every((other) => encloses(other.scope, scope)));

      return inner.length === 1 ? inner[0]?.value : undefined;
    },
  };
}

export function pressFollower(isSought: (node: Node) => boolean): PressFollower {
  const { hold, seenFrom } = heldValues();

  function runs(node: Node, depth: number): boolean {
    if (!isFunction(node) && isSought(node)) return true;
    if (
      node.type === "CallExpression" &&
      node.callee.type === "Identifier" &&
      reaches(node.callee, depth)
    ) {
      return true;
    }
    return childNodesOf(node).some((child) => !isFunction(child) && runs(child, depth));
  }

  function reaches(node: Node | null | undefined, depth: number): boolean {
    if (node === null || node === undefined) return false;
    switch (node.type) {
      case "JSXExpressionContainer":
        return reaches(node.expression, depth);
      case "ArrowFunctionExpression":
      case "FunctionExpression":
      case "FunctionDeclaration":
        return isSought(node) || (node.body !== null && runs(node.body, depth));
      case "ConditionalExpression":
        return reaches(node.consequent, depth) || reaches(node.alternate, depth);
      case "LogicalExpression":
        return reaches(node.left, depth) || reaches(node.right, depth);
      case "Identifier":
        return depth < FOLLOW_DEPTH && reaches(seenFrom(node, node.name), depth + 1);
      case "CallExpression": {
        const name = calleeName(node.callee);
        return name !== undefined && HANDLER_HOOKS.has(name) && reaches(node.arguments[0], depth);
      }
      default:
        return false;
    }
  }

  return {
    hold,
    reaches(handler) {
      return reaches(handler, 0);
    },
    pressReaches(element) {
      return element.attributes.some(
        (attribute) =>
          attribute.type === "JSXAttribute" &&
          PRESS_PROPS.has(attributeName(attribute)) &&
          reaches(attribute.value, 0),
      );
    },
  };
}
