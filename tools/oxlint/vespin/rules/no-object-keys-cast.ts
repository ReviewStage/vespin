import type { ESTree } from "@oxlint/plugins";
import { defineRule } from "@oxlint/plugins";

import { repositoryPathOf, TYPESCRIPT_SOURCE } from "../shared/repository-path.ts";

/** Whether an expression calls `Object.keys`, however many parentheses stand around it. */
function callsObjectKeys(node: ESTree.Node): boolean {
  if (node.type === "ParenthesizedExpression") return callsObjectKeys(node.expression);
  if (node.type !== "CallExpression") return false;
  const callee = node.callee;

  return (
    callee.type === "MemberExpression" &&
    !callee.computed &&
    callee.object.type === "Identifier" &&
    callee.object.name === "Object" &&
    callee.property.type === "Identifier" &&
    callee.property.name === "keys"
  );
}

/**
 * `Object.keys` answers `string[]`, so a caller that wants the object's own
 * keys casts it (`Object.keys(table) as (keyof typeof table)[]`) and states
 * the same `SAFETY:` reason at every site. Effect's `Record.keys` answers a
 * record's keys and `Struct.keys` a struct's, typed as them, so the cast has
 * one home, in Effect, and is never written again.
 */
export const noObjectKeysCastRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow casting Object.keys's answer; read the keys through Effect's Record.keys or Struct.keys.",
    },
    messages: {
      cast: "Read the keys through Effect's `Record.keys` (a record) or `Struct.keys` (a struct), which answer them typed, rather than casting `Object.keys`.",
    },
  },
  createOnce(context) {
    function check(node: ESTree.TSAsExpression | ESTree.TSTypeAssertion): void {
      if (callsObjectKeys(node.expression)) context.report({ node, messageId: "cast" });
    }

    return {
      before() {
        return TYPESCRIPT_SOURCE.test(repositoryPathOf(context.filename));
      },
      TSAsExpression: check,
      TSTypeAssertion: check,
    };
  },
});
