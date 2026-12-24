import type { ESTree } from "@oxlint/plugins";
import { defineRule } from "@oxlint/plugins";

import {
  importedPackage,
  mayImport,
  PACKAGE_LAYERS,
  PACKAGE_LAYERS_BASELINE,
  packageDirectoryOf,
} from "../shared/package-layers-guard.ts";
import { repositoryPathOf } from "../shared/repository-path.ts";

export const packageLayersRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Hold each package to the workspace packages its row in layers.json lets it import, from a baseline of edges that only shrinks.",
    },
    messages: {
      crossed:
        "`{{directory}}` may not import `{{name}}`: its row in `tools/oxlint/vespin/layers.json` does not list it. Move what both need into a package the row lists, or take it as a value from the caller.",
    },
  },
  createOnce(context) {
    let file = "";
    let directory = "";

    const check = (node: ESTree.Node, source: ESTree.Node | null): void => {
      if (source?.type !== "Literal" || typeof source.value !== "string") return;
      const name = importedPackage(file, source.value);
      if (name === undefined) return;
      if (mayImport(PACKAGE_LAYERS, directory, name)) return;
      if (mayImport(PACKAGE_LAYERS_BASELINE, directory, name)) return;
      context.report({ node, messageId: "crossed", data: { directory, name } });
    };

    return {
      before() {
        file = repositoryPathOf(context.filename);
        const found = packageDirectoryOf(file);
        if (found === undefined) return false;
        directory = found;
        return true;
      },
      ImportDeclaration(node) {
        check(node, node.source);
      },
      ExportAllDeclaration(node) {
        check(node, node.source);
      },
      ExportNamedDeclaration(node) {
        check(node, node.source);
      },
      ImportExpression(node) {
        check(node, node.source);
      },
      TSImportType(node) {
        check(node, node.source);
      },
    };
  },
});
