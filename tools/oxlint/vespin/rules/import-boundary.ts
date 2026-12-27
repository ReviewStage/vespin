import type { ESTree } from "@oxlint/plugins";
import { defineRule } from "@oxlint/plugins";

import { crossedBoundary, isAmbientRead, readsHostSeams } from "../shared/import-boundary-guard.ts";
import { repositoryPathOf, TYPESCRIPT_SOURCE } from "../shared/repository-path.ts";

export const importBoundaryRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Hold each package to the platform it may reach: no Electron in a package, no DOM outside ui and panel, no host barrel in a window, and no ambient clock, directory, or environment in the host.",
    },
    messages: {
      crossed: "`{{source}}` is out of this file's reach. {{instead}}",
      ambient:
        "`{{name}}` reads the hosting process, so a run on a temporary state root would not be the same composition as a live one. Take it from the host's seams (`packages/host/src/host-kernel.ts`), Effect's `Clock`, or a `Config` read.",
    },
  },
  createOnce(context) {
    let file = "";
    let seams = false;

    const checkSource = (node: ESTree.Node, source: string): void => {
      const instead = crossedBoundary(file, source);
      if (instead !== undefined) {
        context.report({ node, messageId: "crossed", data: { source, instead } });
      }
    };

    return {
      before() {
        file = repositoryPathOf(context.filename);
        seams = readsHostSeams(file);
        return TYPESCRIPT_SOURCE.test(file);
      },
      ImportDeclaration(node) {
        checkSource(node, node.source.value);
      },
      ExportAllDeclaration(node) {
        checkSource(node, node.source.value);
      },
      ExportNamedDeclaration(node) {
        if (node.source !== null) checkSource(node, node.source.value);
      },
      ImportExpression(node) {
        if (node.source.type === "Literal" && typeof node.source.value === "string") {
          checkSource(node, node.source.value);
        }
      },
      MemberExpression(node) {
        if (!seams || node.computed) return;
        if (node.object.type !== "Identifier" || node.property.type !== "Identifier") return;
        const name = `${node.object.name}.${node.property.name}`;
        if (isAmbientRead(name)) context.report({ node, messageId: "ambient", data: { name } });
      },
    };
  },
});
