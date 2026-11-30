import type { ESTree } from "@oxlint/plugins";

/**
 * store-failure-guard.ts -- what the `store-failure-logged` rule reads: the
 * Effect recoveries that pass over a failure, the taps that write a store's
 * failure down, the combinators a read's failure passes through untouched,
 * and the modules whose functions are the store's reads. The rule started
 * clean, so it takes no baseline.
 */
export const STORE_FAILURE_GUARD_RULE = "vespin/store-failure-logged";

/** Each recovery that turns a failure into a value, by the number of arguments it takes data-first. */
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

/** The recoveries whose options can ask them to log what they pass over (`Effect.ignore({ log: true })`). */
export const LOGGING_OPTION: ReadonlySet<string> = new Set(["ignore", "ignoreCause"]);

/** The constructors a handler fails again with, which recovers nothing. */
export const FAILING: ReadonlySet<string> = new Set(["die", "fail", "failCause", "failSync"]);

/** The taps that, handed a store logger, write the failure down before it goes on: `tapError` alone, since `tapCause` hands its handler a `Cause`, which no store logger reads. */
export const LOGGING_TAPS: ReadonlySet<string> = new Set(["tapError"]);

/** The combinators that change the failure or answer it themselves, after which it is no store read's left to recover from. */
export const SEALING: ReadonlySet<string> = new Set([
  "catchIf",
  "catchTag",
  "catchTags",
  "mapError",
  "orDie",
  "orElseFail",
]);

/** The combinators that carry an effect's failure through unchanged, taken data-first with the effect first. */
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

/** The prefix of the service's store loggers: `logStoreFailure` and `logStoreFailureAmong`. */
const STORE_LOGGER = /^logStoreFailure/u;

/** The modules whose exports are the store's reads and writes, which fail with its `StoreFailure`. */
const STORE_MODEL_MODULE = /^@repo\/database\/models\//u;

/** Whether a module is one of the store's models. */
export function isStoreModelModule(source: string): boolean {
  return STORE_MODEL_MODULE.test(source);
}

/** Whether a recovery's options ask it to log: an object whose `log` is spelled `true` or a severity, since Effect logs only where it is truthy and the syntax cannot vouch for any other value. */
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

/** The recoveries whose handler is handed the failure, and so may write it down itself. */
export const HANDED_THE_FAILURE: ReadonlySet<string> = new Set(["catch", "catchCause"]);

/** The Effect loggers a handler may write the failure down with. */
const EFFECT_LOGGER = /^log(?:Debug|Info|Warning|Error|Fatal)?$/u;

/** The keys of a node that lead back up the tree, never into it. */
const UPWARD = new Set(["parent"]);

/**
 * Whether a node is a function the handler only defines, whose body need not
 * run: one bound to a name or returned rather than handed to a call, as
 * `Effect.suspend` and `Effect.andThen` run the callbacks they are handed, and
 * never a generator, which `Effect.gen` runs.
 */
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

/** Whether a call writes something down: a store logger, or one of Effect's own. */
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

/** Whether a handler writes the failure down: it is a store logger, or a function whose body calls one, or calls `Effect.log…`. */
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

/** Whether a tap's handler is one of the service's store loggers, named or as a namespace's member. */
export function logsStoreFailure(handler: ESTree.Node): boolean {
  if (handler.type === "Identifier") return STORE_LOGGER.test(handler.name);
  return (
    handler.type === "MemberExpression" &&
    !handler.computed &&
    handler.property.type === "Identifier" &&
    STORE_LOGGER.test(handler.property.name)
  );
}

/** Whether the rule reads a file: any source but a test, which sets up and checks what fails, and the guards' own fixtures. */
export function isWatchedFile(file: string): boolean {
  return (
    !file.startsWith("tools/oxlint/") &&
    !/\.test\.[cm]?[jt]sx?$/u.test(file) &&
    !/(?:^|\/)(?:tests|testing|__tests__)\//u.test(file)
  );
}

/** Whether a file's text reaches a store model, as far as the text says: the only file that has anything to silence. */
export function namesStoreModel(text: string): boolean {
  return text.includes("@repo/database/models/");
}
