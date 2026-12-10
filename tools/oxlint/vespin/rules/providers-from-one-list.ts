import type { ESTree } from "@oxlint/plugins";
import { defineRule } from "@oxlint/plugins";

import { listsProvidersByHand, PROVIDER_SETS } from "../shared/provider-list-guard.ts";
import { repositoryPathOf, TYPESCRIPT_SOURCE } from "../shared/repository-path.ts";

const LEAST_LISTED = 2;

function namesProvider(node: ESTree.Node | null): boolean {
  return (
    node?.type === "MemberExpression" &&
    !node.computed &&
    node.object.type === "Identifier" &&
    PROVIDER_SETS.has(node.object.name)
  );
}

export const providersFromOneListRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require a list of providers to come from `MODEL_PROVIDERS`, never an array written out by hand that a new provider is missed from.",
    },
    messages: {
      handListed:
        "This array lists providers by hand, so a provider added later is left out of it. Read `MODEL_PROVIDERS` from `@repo/features/models-wire` (filtered where only some belong), or name a file whose list is a subset on purpose in `tools/oxlint/vespin/provider-lists.json` with its reason.",
    },
  },
  createOnce(context) {
    return {
      before() {
        const file = repositoryPathOf(context.filename);

        return TYPESCRIPT_SOURCE.test(file) && listsProvidersByHand(file);
      },
      ArrayExpression(node) {
        const { elements } = node;

        if (elements.length < LEAST_LISTED || !elements.every(namesProvider)) return;
        context.report({ node, messageId: "handListed" });
      },
    };
  },
});
