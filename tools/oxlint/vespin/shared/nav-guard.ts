import type { ESTree } from "@oxlint/plugins";

import { calleeName, childNodesOf, isFunction } from "./jsx.ts";
import { TYPESCRIPT_SOURCE } from "./repository-path.ts";
import { isTestOrSupportFile } from "./test-guard.ts";

type Node = ESTree.Node;

export const INSTANT_ROOTS = ["apps/mobile/", "packages/panel/", "packages/ui-native/"];

export const PRESS_HANDLERS: ReadonlySet<string> = new Set([
  "onPress",
  "onLongPress",
  "onClick",
  "onDoubleClick",
  "onSelect",
]);

export const ROUTER_HOOKS: ReadonlySet<string> = new Set(["useRouter", "useNavigation"]);

export const NAVIGATE_HOOK = "useNavigate";

export const ROUTER_MOVES: ReadonlySet<string> = new Set([
  "navigate",
  "push",
  "replace",
  "dismissTo",
]);

export const PLACE_OPENERS: ReadonlySet<string> = new Set([
  "openAgentPage",
  "openInboxItemOn",
  "openPerson",
  "openPlace",
  "openPullRequest",
  "openTask",
  "openTaskPage",
  "openThread",
  "showPullRequest",
  "showTask",
]);

const READ_CALLS: ReadonlySet<string> = new Set([
  "ensureInfiniteQueryData",
  "ensureQueryData",
  "fetchInfiniteQuery",
  "fetchQuery",
  "invalidateQueries",
  "prefetchInfiniteQuery",
  "prefetchQuery",
  "refetch",
  "refresh",
]);

export function watchesInstantFeel(file: string): boolean {
  return (
    INSTANT_ROOTS.some((root) => file.startsWith(root)) &&
    TYPESCRIPT_SOURCE.test(file) &&
    !isTestOrSupportFile(file)
  );
}

function contains(outer: Node, inner: Node): boolean {
  return outer.range[0] <= inner.range[0] && inner.range[1] <= outer.range[1];
}

function isRead(node: Node | null | undefined): boolean {
  if (node?.type !== "CallExpression") return false;
  const name = calleeName(node.callee);

  return name !== undefined && READ_CALLS.has(name);
}

function namesIn(node: Node): readonly string[] {
  return node.type === "Identifier" ? [node.name] : childNodesOf(node).flatMap(namesIn);
}

function steers(node: Node, names: readonly string[], from: number, move: Node): boolean {
  if (node.range[1] <= from || node.range[0] >= move.range[1]) return false;
  if (node.type === "Identifier") return node.range[0] >= from && names.includes(node.name);

  const aside =
    node.type === "ExpressionStatement" &&
    node.expression.type !== "AssignmentExpression" &&
    !contains(node, move);

  return !aside && childNodesOf(node).some((child) => steers(child, names, from, move));
}

function leaves(branch: Node): boolean {
  if (branch.type === "ReturnStatement" || branch.type === "ThrowStatement") return true;
  const last = branch.type === "BlockStatement" ? branch.body.at(-1) : undefined;

  return last !== undefined && leaves(last);
}

function leadsTo(wait: Node, move: Node): boolean {
  let child = wait;

  for (let node = wait.parent; node; child = node, node = node.parent) {
    const shared = contains(node, move);

    if (node.type === "IfStatement" || node.type === "ConditionalExpression") {
      if (child !== node.test && (shared || leaves(child))) return false;
    }

    if (shared && node.type === "TryStatement" && node.handler && contains(node.handler, move)) {
      return contains(node.handler, wait);
    }

    if (node.type === "SwitchCase" && !shared) return false;

    if (shared) return true;
  }

  return false;
}

function decides(wait: Node): boolean {
  let child = wait;

  for (let node = wait.parent; node && !isFunction(node); child = node, node = node.parent) {
    if (node.type === "IfStatement" || node.type === "ConditionalExpression") {
      return child === node.test;
    }
  }

  return false;
}

function answerNames(wait: Node): readonly string[] {
  for (let node = wait.parent; node && !isFunction(node); node = node.parent) {
    if (node.type === "VariableDeclarator") return namesIn(node.id);
    if (node.type === "AssignmentExpression") return namesIn(node.left);
    if (node.type === "ExpressionStatement") return [];
  }

  return [];
}

function awaitsIn(node: Node): readonly ESTree.AwaitExpression[] {
  if (isFunction(node)) return [];
  const within = childNodesOf(node).flatMap(awaitsIn);

  return node.type === "AwaitExpression" ? [node, ...within] : within;
}

export function heldUpBy(move: ESTree.CallExpression): Node | undefined {
  let fn: Node | null | undefined = move.parent;

  while (fn && !isFunction(fn)) fn = fn.parent;

  if (
    fn?.type !== "ArrowFunctionExpression" &&
    fn?.type !== "FunctionExpression" &&
    fn?.type !== "FunctionDeclaration"
  ) {
    return undefined;
  }

  const { body, params, parent } = fn;

  if (!body) return undefined;

  for (const wait of awaitsIn(body)) {
    if (wait.range[1] > move.range[1] || contains(wait, move) || !leadsTo(wait, move)) continue;
    if (isRead(wait.argument)) return move;
    if (decides(wait) || contains(move, wait)) continue;
    if (!steers(body, answerNames(wait), wait.range[1], move)) return move;
  }

  if (parent?.type !== "CallExpression" || parent.arguments[0] !== fn) return undefined;
  const { callee } = parent;

  if (callee.type !== "MemberExpression" || calleeName(callee) !== "then") return undefined;
  const answered = steers(body, params.flatMap(namesIn), body.range[0], move);

  return isRead(callee.object) || !answered ? parent : undefined;
}
