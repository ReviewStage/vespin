import type { ESTree } from "@oxlint/plugins";
import { defineRule } from "@oxlint/plugins";

import { repositoryPathOf, TYPESCRIPT_SOURCE } from "../shared/repository-path.ts";

/** The option a TanStack DB subscription says where it starts by. */
const START_OPTION = "includeInitialState";

/** Whether `node` is an object literal that names `includeInitialState` among its own keys, or one it cannot be read as, a spread or a value handed in. */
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

/**
 * A TanStack DB subscription (`collection.subscribeChanges`) left without
 * `includeInitialState` tells an update of a row it never told as an
 * insert, with no previous value, and drops a delete of one
 * (`CollectionSubscription`), so a reader that judges a change by its kind
 * reads a row's first move as a row added, and one that waits on a delete
 * never hears it. Said either way, it tells every change as it is: `true`
 * tells the rows held first, `false` only what moves from now on.
 */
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
