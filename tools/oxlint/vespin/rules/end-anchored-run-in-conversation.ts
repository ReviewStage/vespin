import { defineRule } from "@oxlint/plugins";
import { moduleName } from "../shared/jsx.ts";

import { repositoryPathOf, TYPESCRIPT_SOURCE } from "../shared/repository-path.ts";

const ANCHORS = "VIRTUAL_ROWS_ANCHOR";

const ALLOWED = [
  "packages/ui/src/components/conversation/conversation.tsx",
  "packages/ui/src/components/virtual-rows/",
] as const;

export const endAnchoredRunInConversationRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Disallow anchoring a VirtualRows run to its end outside @repo/ui/conversation.",
    },
    messages: {
      endAnchor:
        "A run anchored to its end is a log: draw it through `@repo/ui/conversation`'s `ConversationRows`, which keeps it at its end until the reader scrolls away (`@repo/ui/end-anchor`).",
    },
  },
  createOnce(context) {
    let anchors = new Set<string>();

    return {
      before() {
        const file = repositoryPathOf(context.filename);
        anchors = new Set([ANCHORS]);
        return TYPESCRIPT_SOURCE.test(file) && !ALLOWED.some((allowed) => file.startsWith(allowed));
      },
      ImportSpecifier(node) {
        const { imported, local } = node;
        const name = moduleName(imported);
        if (name === ANCHORS) anchors.add(local.name);
      },
      MemberExpression(node) {
        const { object, property } = node;
        if (object.type !== "Identifier" || !anchors.has(object.name)) return;
        const named =
          property.type === "Identifier" && !node.computed
            ? property.name
            : property.type === "Literal"
              ? property.value
              : undefined;
        if (named === "END") context.report({ node, messageId: "endAnchor" });
      },
    };
  },
});
