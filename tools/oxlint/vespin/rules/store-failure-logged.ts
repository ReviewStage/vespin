import type { ESTree } from "@oxlint/plugins";
import { defineRule } from "@oxlint/plugins";

import { repositoryPathOf, TYPESCRIPT_SOURCE } from "../shared/repository-path.ts";
import {
  asksToLog,
  FAILING,
  HANDED_THE_FAILURE,
  handlerLogs,
  isStoreModelModule,
  isWatchedFile,
  LOGGING_OPTION,
  LOGGING_TAPS,
  logsStoreFailure,
  PASSING_THROUGH,
  RECOVERIES,
  SEALING,
} from "../shared/store-failure-guard.ts";

/**
 * A store read the service recovers from is written down first, so an
 * outage that every caller passes over still reaches the logs. Where a
 * recovery (`Effect.orElseSucceed`, `ignore`, `option`, `result`, `catch`,
 * and their kin) takes an effect that is, at its root, a call of a function
 * imported from `@repo/database/models/*`, the effect must pass through
 * `Effect.tapError(logStoreFailure…)` on its way, or through
 * `hostedStoreOrUnavailable`, which taps it itself. The rule reads syntax,
 * not types: what it calls a store read is a model's call, written in place,
 * passed through `.pipe`, `Effect.map` and their kin; a read made inside an
 * `Effect.gen`, or through a helper of the service's own, is not seen.
 */

type Node = ESTree.Node;

/** The name a member's property is spelled with, where it is a plain name. */
function propertyName(node: Node): string | undefined {
  if (node.type !== "MemberExpression" || node.computed) return undefined;
  return node.property.type === "Identifier" ? node.property.name : undefined;
}

/** The combinator `Effect.<name>` names, where the node is one. */
function effectMember(node: Node, effects: ReadonlySet<string>): string | undefined {
  if (node.type !== "MemberExpression" || node.object.type !== "Identifier") return undefined;
  return effects.has(node.object.name) ? propertyName(node) : undefined;
}

/** The combinator a call or a bare member names, and the arguments it was given. */
function combinatorOf(
  node: Node,
  effects: ReadonlySet<string>,
): { name: string; args: readonly Node[] } | undefined {
  if (node.type === "CallExpression") {
    const name = effectMember(node.callee, effects);
    return name === undefined ? undefined : { name, args: node.arguments };
  }
  const name = effectMember(node, effects);
  return name === undefined ? undefined : { name, args: [] };
}

/** The arity at which each recovery takes its effect first, data-first. */
function dataFirstArity(name: string): number {
  return RECOVERIES.get(name) ?? Number.POSITIVE_INFINITY;
}

/** Whether a recovery's call is its curried form, a pipe step: fewer arguments than data-first, or `Effect.ignore` handed only its options. */
function isCurried(name: string, args: readonly Node[]): boolean {
  if (LOGGING_OPTION.has(name) && args.length === 1) return args[0]?.type === "ObjectExpression";
  return args.length < dataFirstArity(name);
}

/** Whether a handler is written in place and answers by failing again, as `() => Effect.fail(…)` or a body that only returns one does, which recovers nothing. */
function failsAgain(handler: Node, effects: ReadonlySet<string>): boolean {
  if (handler.type !== "ArrowFunctionExpression" && handler.type !== "FunctionExpression") {
    return false;
  }
  const { body } = handler;
  if (body === null) return false;
  const [only] = body.type === "BlockStatement" ? body.body : [];
  const answer =
    body.type !== "BlockStatement"
      ? body
      : body.body.length === 1 && only?.type === "ReturnStatement"
        ? only.argument
        : null;
  if (answer?.type !== "CallExpression") return false;
  const name = effectMember(answer.callee, effects);
  return name !== undefined && FAILING.has(name);
}

/**
 * Whether a recovery passes over its effect's failure unwritten: not
 * `Effect.ignore` asked to log it, and, for one that takes a handler, a
 * handler written in place that neither fails again nor logs the failure
 * it is handed. A named handler, such as a refusal mapper, is not judged.
 */
function passesOver(name: string, args: readonly Node[], effects: ReadonlySet<string>): boolean {
  if (LOGGING_OPTION.has(name)) return !args.some((argument) => asksToLog(argument));
  const handler = args.at(-1);
  // Note that `orElseSucceed`'s thunk answers a value whatever it is named, so it always recovers.
  if (dataFirstArity(name) === 1 || name === "orElseSucceed" || handler === undefined) return true;
  if (handler.type !== "ArrowFunctionExpression" && handler.type !== "FunctionExpression") {
    return false;
  }
  if (failsAgain(handler, effects)) return false;
  return !(HANDED_THE_FAILURE.has(name) && handlerLogs(handler, effects));
}

export const storeFailureLoggedRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require a store read's failure to be logged before an Effect recovery passes over it.",
    },
    messages: {
      unlogged:
        "`Effect.{{recovery}}` passes over the failure of `{{read}}`, a store read, without writing it down, so an outage here goes unseen. Tap it first with `Effect.tapError(logStoreFailure)` (or `logStoreFailureAmong` where the union holds another kind), from `packages/service/src/http/store-failure.ts`.",
    },
  },
  createOnce(context) {
    // Note that both hold local names, so an alias of `Effect` or of a model's function is no way around the rule.
    let effects = new Set<string>();
    let reads = new Set<string>();

    /** Whether a combinator, as a pipe step or a call, writes the failure down. */
    const isLoggingTap = (node: Node): boolean => {
      const step = combinatorOf(node, effects);
      if (step === undefined || !LOGGING_TAPS.has(step.name)) return false;
      const handler = step.args.at(-1);
      return handler !== undefined && logsStoreFailure(handler);
    };

    /**
     * The model's function an effect reads unlogged at its root, or none
     * where it is logged, sealed, or no model's read as far as the syntax
     * says.
     */
    const unloggedRead = (node: Node): string | undefined => {
      if (node.type !== "CallExpression") return undefined;
      const { callee } = node;
      if (callee.type === "Identifier") {
        if (reads.has(callee.name)) return callee.name;
        // `hostedStoreOrUnavailable` taps `logStoreFailure` before it refuses.
        return undefined;
      }
      if (propertyName(callee) === "pipe" && callee.type === "MemberExpression") {
        if (node.arguments.some((step) => isLoggingTap(step))) return undefined;
        const sealed = node.arguments.some((step) => {
          const name = combinatorOf(step, effects)?.name;
          return name !== undefined && (SEALING.has(name) || RECOVERIES.has(name));
        });
        return sealed ? undefined : unloggedRead(callee.object);
      }
      const step = combinatorOf(node, effects);
      if (step === undefined) return undefined;
      if (isLoggingTap(node)) return undefined;
      const [input] = step.args;
      if (!PASSING_THROUGH.has(step.name) || input === undefined) return undefined;
      return unloggedRead(input);
    };

    const report = (node: Node, recovery: string, read: string): void => {
      context.report({ node, messageId: "unlogged", data: { recovery, read } });
    };

    return {
      before() {
        const file = repositoryPathOf(context.filename);
        if (!TYPESCRIPT_SOURCE.test(file) || !isWatchedFile(file)) return false;
        effects = new Set();
        reads = new Set();
        return true;
      },
      ImportDeclaration(node) {
        if (node.importKind === "type") return;
        const source = node.source.value;
        const fromModel = isStoreModelModule(source);
        for (const specifier of node.specifiers) {
          if (specifier.type !== "ImportSpecifier" || specifier.importKind === "type") continue;
          const imported =
            specifier.imported.type === "Identifier"
              ? specifier.imported.name
              : String(specifier.imported.value);
          if (source === "effect" && imported === "Effect") effects.add(specifier.local.name);
          if (fromModel) reads.add(specifier.local.name);
        }
      },
      CallExpression(node) {
        // Data-first: `Effect.option(read(…))`, `Effect.orElseSucceed(read(…), () => …)`.
        const step = combinatorOf(node, effects);
        if (
          step !== undefined &&
          RECOVERIES.has(step.name) &&
          passesOver(step.name, step.args, effects)
        ) {
          const [input] = step.args;
          if (input !== undefined && !isCurried(step.name, step.args)) {
            const read = unloggedRead(input);
            if (read !== undefined) report(node, step.name, read);
          }
        }

        // Piped: `read(…).pipe(…, Effect.orElseSucceed(() => …))`, logged only by a tap ahead of the recovery.
        const { callee } = node;
        if (callee.type !== "MemberExpression" || propertyName(callee) !== "pipe") return;
        const read = unloggedRead(callee.object);
        if (read === undefined) return;
        for (const argument of node.arguments) {
          if (isLoggingTap(argument)) return;
          const piped = combinatorOf(argument, effects);
          if (piped === undefined) continue;
          if (RECOVERIES.has(piped.name) && isCurried(piped.name, piped.args)) {
            if (!passesOver(piped.name, piped.args, effects)) return;
            report(argument, piped.name, read);
            return;
          }
          if (SEALING.has(piped.name)) return;
        }
      },
    };
  },
});
