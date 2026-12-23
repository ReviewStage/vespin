import type { ESTree } from "@oxlint/plugins";
import { defineRule } from "@oxlint/plugins";

import {
  isLiveReadsSource,
  QUERY_HOOKS,
  QUERY_STATUS_EXCEPTIONS,
  STATUS_FIELDS,
  watchesQueryStatus,
} from "../shared/query-status-guard.ts";
import { repositoryPathOf, TYPESCRIPT_SOURCE } from "../shared/repository-path.ts";

function keyName(key: ESTree.Node): string | undefined {
  if (key.type === "Identifier") return key.name;

  return key.type === "Literal" && typeof key.value === "string" ? key.value : undefined;
}

export const noQueryStatusGateRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow drawing from a live read's loading status in the panel and the app roots: a held read draws only through `useHeld`.",
    },
    messages: {
      gate: "`{{field}}` gates a draw on a live read's loading status, so the surface waits on the read instead of drawing what the host holds. Read it through `useHeld` (`packages/panel/src/live-reads.ts`), which answers what stands, kept or live, and draws Try again only where nothing was ever read; a file that must read the status goes in `tools/oxlint/vespin/query-status-exceptions.json` with its task and reason.",
      staleException:
        "This file no longer reads a live read's loading status, so `tools/oxlint/vespin/query-status-exceptions.json` lists it for nothing. Delete its row.",
    },
  },
  createOnce(context) {
    let factories = new Set<string>();
    let liveArguments = new Set<string>();
    let results = new Set<string>();
    let excepted = false;
    let found = 0;

    const report = (node: ESTree.Node, field: string) => {
      found += 1;

      if (!excepted) context.report({ node, messageId: "gate", data: { field } });
    };

    const isFactoryCall = (node: ESTree.Node | null | undefined): boolean =>
      node?.type === "CallExpression" &&
      node.callee.type === "Identifier" &&
      factories.has(node.callee.name);

    const isLiveArgument = (node: ESTree.Node | null | undefined): boolean => {
      if (node === null || node === undefined) return false;

      if (isFactoryCall(node)) return true;

      if (node.type === "Identifier") return liveArguments.has(node.name);

      if (node.type !== "ObjectExpression") return false;

      return node.properties.some(
        (property) => property.type === "SpreadElement" && isLiveArgument(property.argument),
      );
    };

    const isLiveQuery = (node: ESTree.Node | null | undefined): boolean =>
      node?.type === "CallExpression" &&
      node.callee.type === "Identifier" &&
      QUERY_HOOKS.has(node.callee.name) &&
      isLiveArgument(node.arguments[0]);

    const isLiveResult = (node: ESTree.Node | null | undefined): boolean =>
      isLiveQuery(node) || (node?.type === "Identifier" && results.has(node.name));

    return {
      before() {
        const file = repositoryPathOf(context.filename);
        factories = new Set();
        liveArguments = new Set();
        results = new Set();
        found = 0;
        excepted = QUERY_STATUS_EXCEPTIONS[file] !== undefined;

        return TYPESCRIPT_SOURCE.test(file) && watchesQueryStatus(file);
      },
      ImportDeclaration(node) {
        if (!isLiveReadsSource(node.source.value)) return;

        for (const specifier of node.specifiers) {
          if (specifier.type === "ImportSpecifier") factories.add(specifier.local.name);
        }
      },
      VariableDeclarator(node) {
        if (node.id.type === "Identifier" && isLiveArgument(node.init)) {
          liveArguments.add(node.id.name);

          return;
        }

        if (!isLiveResult(node.init)) return;

        if (node.id.type === "Identifier") {
          results.add(node.id.name);

          return;
        }

        if (node.id.type !== "ObjectPattern") return;

        for (const property of node.id.properties) {
          if (property.type !== "Property") continue;
          const field = keyName(property.key);

          if (field !== undefined && STATUS_FIELDS.has(field)) report(property, field);
        }
      },
      MemberExpression(node) {
        if (node.computed || node.property.type !== "Identifier") return;
        const field = node.property.name;

        if (!STATUS_FIELDS.has(field)) return;
        const { object } = node;

        if (isLiveResult(object)) report(node, field);
      },
      "Program:exit"(program) {
        if (excepted && found === 0) context.report({ node: program, messageId: "staleException" });
      },
    };
  },
});
