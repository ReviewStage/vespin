import type { ESTree } from "@oxlint/plugins";

export const STORE_FAILURE_GUARD_RULE = "vespin/store-failure-logged";

export const RECOVERIES: ReadonlyMap<string, number> = new Map([
  ["catch", 2],
  ["catchCause", 2],
  ["orElse", 2],
  ["orElseSucceed", 2],
  ["ignore", 1],
  ["ignoreCause", 1],
  ["option", 1],
  ["result", 1],
]);

export const LOGGING_OPTION: ReadonlySet<string> = new Set(["ignore", "ignoreCause"]);

export const FAILING: ReadonlySet<string> = new Set(["die", "fail", "failCause", "failSync"]);

export const LOGGING_TAPS: ReadonlySet<string> = new Set(["tapError"]);

export const SEALING: ReadonlySet<string> = new Set([
  "catchIf",
  "catchTag",
  "catchTags",
  "mapError",
  "orDie",
  "orElseFail",
]);

export const PASSING_THROUGH: ReadonlySet<string> = new Set([
  "andThen",
  "as",
  "asSome",
  "asVoid",
  "flatMap",
  "map",
  "tap",
  "timeout",
  "withSpan",
]);

const STORE_LOGGER = /^logStoreFailure/u;

const STORE_MODEL_MODULE = /^@repo\/database\/models\//u;

export function isStoreModelModule(source: string): boolean {
  return STORE_MODEL_MODULE.test(source);
}

export function asksToLog(options: ESTree.Node): boolean {
  if (options.type !== "ObjectExpression") return false;
  return options.properties.some((property) => {
    if (property.type !== "Property" || property.computed) return false;
    const { key, value } = property;
    const named =
      (key.type === "Identifier" && key.name === "log") ||
      (key.type === "Literal" && key.value === "log");
    return (
      named &&
      value.type === "Literal" &&
      (value.value === true || (typeof value.value === "string" && value.value.length > 0))
    );
  });
}

export const HANDED_THE_FAILURE: ReadonlySet<string> = new Set(["catch", "catchCause"]);

const EFFECT_LOGGER = /^log(?:Debug|Info|Warning|Error|Fatal)?$/u;

const UPWARD = new Set(["parent"]);

function isDeferredFunction(node: ESTree.Node): boolean {
  if (
    (node.type !== "ArrowFunctionExpression" &&
      node.type !== "FunctionExpression" &&
      node.type !== "FunctionDeclaration") ||
    node.generator === true
  ) {
    return false;
  }
  const { parent } = node;
  return !(parent?.type === "CallExpression" && parent.arguments.some((each) => each === node));
}

function isLoggingCall(node: ESTree.Node, effects: ReadonlySet<string>): boolean {
  if (node.type !== "CallExpression") return false;
  const { callee } = node;
  if (logsStoreFailure(callee)) return true;
  return (
    callee.type === "MemberExpression" &&
    !callee.computed &&
    callee.object.type === "Identifier" &&
    effects.has(callee.object.name) &&
    callee.property.type === "Identifier" &&
    EFFECT_LOGGER.test(callee.property.name)
  );
}

export function handlerLogs(handler: ESTree.Node, effects: ReadonlySet<string>): boolean {
  if (logsStoreFailure(handler)) return true;
  if (handler.type !== "ArrowFunctionExpression" && handler.type !== "FunctionExpression") {
    return false;
  }
  const pending: unknown[] = [handler.body];
  while (pending.length > 0) {
    const next = pending.pop();
    if (Array.isArray(next)) {
      pending.push(...next);
      continue;
    }
    if (next === null || typeof next !== "object" || !("type" in next)) continue;
    // SAFETY: an object with a `type` key reached from an ESTree node's children is an ESTree node.
    const node = next as ESTree.Node;
    if (isLoggingCall(node, effects)) return true;
    if (isDeferredFunction(node)) continue;
    for (const [key, child] of Object.entries(node)) if (!UPWARD.has(key)) pending.push(child);
  }
  return false;
}

export function logsStoreFailure(handler: ESTree.Node): boolean {
  if (handler.type === "Identifier") return STORE_LOGGER.test(handler.name);
  return (
    handler.type === "MemberExpression" &&
    !handler.computed &&
    handler.property.type === "Identifier" &&
    STORE_LOGGER.test(handler.property.name)
  );
}

export function isWatchedFile(file: string): boolean {
  return (
    !file.startsWith("tools/oxlint/") &&
    !/\.test\.[cm]?[jt]sx?$/u.test(file) &&
    !/(?:^|\/)(?:tests|testing|__tests__)\//u.test(file)
  );
}

export function namesStoreModel(text: string): boolean {
  return text.includes("@repo/database/models/");
}
