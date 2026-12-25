import type { ESTree } from "@oxlint/plugins";
import { defineRule } from "@oxlint/plugins";

import { isSpecifierOf, repositoryPathOf, TYPESCRIPT_SOURCE } from "../shared/repository-path.ts";
import { isTestFile } from "../shared/test-guard.ts";

const LIVE_TREE = "packages/service/src/live/";

const REACH_MODULE = "models/workspace-store";

const REACH_HELPERS: ReadonlySet<string> = new Set([
  "workspaceReachableBy",
  "taskReachableBy",
  "agentReachableBy",
  "itemVisibleTo",
]);

function nameOf(name: ESTree.ModuleExportName): string {
  return name.type === "Identifier" ? name.name : String(name.value);
}

export const noReachHelperInLiveRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow importing a reach helper under the live reads, which take their reach from the scope they declare.",
    },
    messages: {
      reachHelper:
        "`{{name}}` writes a live read's reach by hand. Declare a `LIVE_SCOPE` in `bindLiveRead` and use the `reached` it hands `statements`, or take a scope from `@repo/database/core/scope`.",
    },
  },
  createOnce(context) {
    const report = (node: ESTree.Node, name: string): void => {
      context.report({ node, messageId: "reachHelper", data: { name } });
    };

    const check = (node: ESTree.Node, name: string): void => {
      if (REACH_HELPERS.has(name)) report(node, name);
    };

    const isReachModule = (source: string): boolean =>
      isSpecifierOf(source.replace(/\.js$/u, ""), REACH_MODULE);

    return {
      before() {
        const file = repositoryPathOf(context.filename);
        return file.startsWith(LIVE_TREE) && TYPESCRIPT_SOURCE.test(file) && !isTestFile(file);
      },
      ImportDeclaration(node) {
        for (const specifier of node.specifiers) {
          if (specifier.type === "ImportSpecifier") check(specifier, nameOf(specifier.imported));
          else if (
            specifier.type === "ImportNamespaceSpecifier" &&
            isReachModule(node.source.value)
          )
            report(specifier, node.source.value);
        }
      },
      ExportNamedDeclaration(node) {
        if (node.source === null) return;
        for (const specifier of node.specifiers) check(specifier, nameOf(specifier.local));
      },
      ExportAllDeclaration(node) {
        if (isReachModule(node.source.value)) report(node, node.source.value);
      },
    };
  },
});
