import { defineRule } from "@oxlint/plugins";
import { moduleName } from "../shared/jsx.ts";
import {
  isWindowedSource,
  LIVE_QUERY_HOOK,
  LIVE_QUERY_MODULE,
} from "../shared/live-query-guard.ts";
import { repositoryPathOf, TYPESCRIPT_SOURCE } from "../shared/repository-path.ts";

export const liveQueryThroughWindowRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow useLiveQuery in the iOS app outside useWindow, which answers a read state.",
    },
    messages: {
      direct:
        "Read the window through `useWindow` (`apps/mobile/src/host/use-window.ts`), which answers a read state, so no screen says a list is empty, or a row missing, while its read is still loading.",
    },
  },
  createOnce(context) {
    let namespaces = new Set<string>();

    return {
      before() {
        const file = repositoryPathOf(context.filename);
        namespaces = new Set();

        return TYPESCRIPT_SOURCE.test(file) && isWindowedSource(file);
      },
      ImportDeclaration(node) {
        if (node.source.value !== LIVE_QUERY_MODULE) return;

        for (const specifier of node.specifiers) {
          if (specifier.type === "ImportNamespaceSpecifier") {
            namespaces.add(specifier.local.name);

            continue;
          }

          if (specifier.type !== "ImportSpecifier") continue;
          const imported = specifier.imported;
          const name = moduleName(imported);

          if (name === LIVE_QUERY_HOOK) context.report({ node: specifier, messageId: "direct" });
        }
      },
      MemberExpression(node) {
        const { object, property } = node;

        if (object.type !== "Identifier" || !namespaces.has(object.name)) return;
        const name =
          property.type === "Identifier"
            ? property.name
            : property.type === "Literal"
              ? property.value
              : undefined;

        if (name === LIVE_QUERY_HOOK) context.report({ node, messageId: "direct" });
      },
    };
  },
});
