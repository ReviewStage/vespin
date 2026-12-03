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

type Node = ESTree.Node;

function propertyName(node: Node): string | undefined {
  if (node.type !== "MemberExpression" || node.computed) return undefined;
  return node.property.type === "Identifier" ? node.property.name : undefined;
}

function effectMember(node: Node, effects: ReadonlySet<string>): string | undefined {
  if (node.type !== "MemberExpression" || node.object.type !== "Identifier") return undefined;
  return effects.has(node.object.name) ? propertyName(node) : undefined;
}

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

function dataFirstArity(name: string): number {
  return RECOVERIES.get(name) ?? Number.POSITIVE_INFINITY;
}

function isCurried(name: string, args: readonly Node[]): boolean {
  if (LOGGING_OPTION.has(name) && args.length === 1) return args[0]?.type === "ObjectExpression";
  return args.length < dataFirstArity(name);
}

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

function passesOver(name: string, args: readonly Node[], effects: ReadonlySet<string>): boolean {
  if (LOGGING_OPTION.has(name)) return !args.some((argument) => asksToLog(argument));
  const handler = args.at(-1);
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
    let effects = new Set<string>();
    let reads = new Set<string>();

    const isLoggingTap = (node: Node): boolean => {
      const step = combinatorOf(node, effects);
      if (step === undefined || !LOGGING_TAPS.has(step.name)) return false;
      const handler = step.args.at(-1);
      return handler !== undefined && logsStoreFailure(handler);
    };

    const unloggedRead = (node: Node): string | undefined => {
      if (node.type !== "CallExpression") return undefined;
      const { callee } = node;
      if (callee.type === "Identifier") {
        if (reads.has(callee.name)) return callee.name;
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
