import { defineRule } from "@oxlint/plugins";

import {
  ARCHIVE_ALLOWED,
  ARCHIVE_COLUMNS,
  ARCHIVE_WRITERS,
  isStoreModule,
  WRITE_METHODS,
} from "../shared/archive-write-guard.ts";
import { keyName } from "../shared/jsx.ts";
import { repositoryPathOf, TYPESCRIPT_SOURCE } from "../shared/repository-path.ts";
import { isTestOrSupportFile } from "../shared/test-guard.ts";

export const archiveThroughAgentChangeRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require every archive of an agent, and every bring-back, to go through agents/agent-change.ts.",
    },
    messages: {
      writerOutside:
        "`{{writer}}` archives an agent or brings one back outside agents/agent-change.ts, so what follows an archive is skipped here. Call agent-change.ts instead; a file that must call the store itself goes in `tools/oxlint/vespin/archive-writes.json` with its reason.",
      columnOutside:
        "This writes the agent's `{{column}}` outside agents/agent-change.ts and the store's archive writes, so what follows an archive is skipped here. Call agent-change.ts instead; a file that must write it goes in `tools/oxlint/vespin/archive-writes.json` with its reason.",
    },
  },
  createOnce(context) {
    return {
      before() {
        const file = repositoryPathOf(context.filename);
        return (
          TYPESCRIPT_SOURCE.test(file) &&
          ARCHIVE_ALLOWED[file] === undefined &&
          !isTestOrSupportFile(file)
        );
      },
      ImportDeclaration(node) {
        const source = node.source.value;
        for (const specifier of node.specifiers) {
          if (specifier.type !== "ImportSpecifier") continue;
          const writer =
            specifier.imported.type === "Identifier"
              ? specifier.imported.name
              : String(specifier.imported.value);
          const store = ARCHIVE_WRITERS.get(writer);
          if (store === undefined || !isStoreModule(source, store)) continue;
          context.report({ node: specifier, messageId: "writerOutside", data: { writer } });
        }
      },
      CallExpression(node) {
        const callee = node.callee;
        if (callee.type !== "MemberExpression" || callee.property.type !== "Identifier") return;
        if (!WRITE_METHODS.has(callee.property.name)) return;
        const written = node.arguments[0];
        if (written?.type !== "ObjectExpression") return;
        for (const property of written.properties) {
          if (property.type !== "Property") continue;
          const column = keyName(property);
          if (column === undefined || !ARCHIVE_COLUMNS.has(column)) continue;
          context.report({ node: property, messageId: "columnOutside", data: { column } });
        }
      },
    };
  },
});
