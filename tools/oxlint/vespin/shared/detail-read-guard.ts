import type { ESTree } from "@oxlint/plugins";

import { isFunction, keyName } from "./jsx.ts";
import { STATUS_FIELDS } from "./query-status-guard.ts";
import { isUiSurface } from "./repository-path.ts";
import { isTestOrSupportFile } from "./test-guard.ts";

type Node = ESTree.Node;

const SCREEN_TREES = ["apps/mobile/src/app/", "apps/mobile/src/screens/"];

const SCREEN_FILE =
  /^packages\/panel\/src\/(?:desktop|tasks)\/(?:desktop-[\w-]+|[\w-]+-(?:page|pane|tab|view))\.tsx$/u;

const SURFACE_HOOK = /\/use-[\w-]+\.tsx?$/u;

const HELD_QUERIES: ReadonlySet<string> = new Set(["appStateQuery"]);

const SEEDS: ReadonlySet<string> = new Set(["initialData", "placeholderData"]);

const DATA_FIELD = "data";

export function isDetailScreen(file: string): boolean {
  if (isTestOrSupportFile(file) || !isUiSurface(file)) return false;

  return (
    SURFACE_HOOK.test(file) ||
    SCREEN_FILE.test(file) ||
    SCREEN_TREES.some((tree) => file.startsWith(tree))
  );
}

export function functionAround(node: Node): Node | undefined {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (isFunction(parent)) return parent;
  }

  return undefined;
}

function isNothing(node: Node): boolean {
  return (
    (node.type === "Identifier" && node.name === "undefined") ||
    (node.type === "Literal" && (node.value === null || node.value === ""))
  );
}

function onlyNamesSubject(enabled: Node): boolean {
  if (enabled.type === "Literal") return enabled.value === true;

  if (enabled.type === "LogicalExpression") {
    return onlyNamesSubject(enabled.left) && onlyNamesSubject(enabled.right);
  }

  return (
    enabled.type === "BinaryExpression" && enabled.operator === "!==" && isNothing(enabled.right)
  );
}

export function readsHeldFirst(
  query: Node | undefined,
  heldFactories: ReadonlySet<string>,
): boolean {
  if (query?.type === "Identifier") return HELD_QUERIES.has(query.name);

  if (query?.type === "CallExpression") {
    if (query.callee.type === "Identifier" && heldFactories.has(query.callee.name)) return true;

    return query.arguments[0]?.type === "ObjectExpression"
      ? readsHeldFirst(query.arguments[0], heldFactories)
      : false;
  }

  if (query?.type !== "ObjectExpression") return false;

  return query.properties.some((property) => {
    if (property.type === "SpreadElement") return readsHeldFirst(property.argument, heldFactories);
    const name = keyName(property);

    if (name === "enabled") return !onlyNamesSubject(property.value);

    return name !== undefined && SEEDS.has(name);
  });
}

export interface PendingNames {
  readonly reads: ReadonlySet<string>;
  readonly pending: ReadonlySet<string>;
  readonly data: ReadonlySet<string>;
}

function fieldOf(node: Node, reads: ReadonlySet<string>): string | undefined {
  if (node.type !== "MemberExpression" || node.computed) return undefined;
  if (node.object.type !== "Identifier" || !reads.has(node.object.name)) return undefined;

  return node.property.type === "Identifier" ? node.property.name : undefined;
}

export function isPendingField(field: string): boolean {
  return field !== "status" && field !== "fetchStatus" && STATUS_FIELDS.has(field);
}

export function isDataField(field: string): boolean {
  return field === DATA_FIELD;
}

export function waitsOnRead(test: Node, names: PendingNames): boolean {
  if (test.type === "Identifier") return names.pending.has(test.name);

  if (test.type === "LogicalExpression") {
    const left = waitsOnRead(test.left, names);
    const right = waitsOnRead(test.right, names);

    return test.operator === "||" ? left || right : left && right;
  }

  if (test.type === "BinaryExpression") {
    if (test.operator !== "===") return false;
    const { left, right } = test;

    if (right.type === "Literal" && right.value === "pending") {
      return fieldOf(left, names.reads) === "status";
    }

    if (!isNothing(right)) return false;

    return left.type === "Identifier"
      ? names.data.has(left.name)
      : fieldOf(left, names.reads) === DATA_FIELD;
  }

  const field = fieldOf(test, names.reads);

  return field !== undefined && isPendingField(field);
}
