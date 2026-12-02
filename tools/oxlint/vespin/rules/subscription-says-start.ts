import type { ESTree } from "@oxlint/plugins";
import { defineRule } from "@oxlint/plugins";

import { repositoryPathOf, TYPESCRIPT_SOURCE } from "../shared/repository-path.ts";

const START_OPTION = "includeInitialState";

function saysStart(node: ESTree.Node | undefined): boolean {
  if (node === undefined) return false;
  if (node.type !== "ObjectExpression") return true;

  return node.properties.some(
    (property) =>
      property.type === "SpreadElement" ||
      (property.type === "Property" &&
        !property.computed &&
        property.key.type === "Identifier" &&
        property.key.name === START_OPTION),
  );
}

export const subscriptionSaysStartRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require a collection's subscribeChanges to say includeInitialState, true or false.",
    },
    messages: {
      start:
        "Say where the subscription starts (`includeInitialState: true` for the rows held first, `false` for only what moves from now on); left out, a row's first update is told as an insert and its delete is dropped.",
    },
  },
  createOnce(context) {
    return {
      before() {
        return TYPESCRIPT_SOURCE.test(repositoryPathOf(context.filename));
      },
      CallExpression(node) {
        const { callee } = node;

        if (
          callee.type !== "MemberExpression" ||
          callee.computed ||
          callee.property.type !== "Identifier" ||
          callee.property.name !== "subscribeChanges"
        ) {
          return;
        }

        if (!saysStart(node.arguments[1])) context.report({ node, messageId: "start" });
      },
    };
  },
});
