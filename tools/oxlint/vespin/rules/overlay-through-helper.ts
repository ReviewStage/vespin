import type { ESTree } from "@oxlint/plugins";
import { defineRule } from "@oxlint/plugins";

import { baselineProblems } from "../shared/baseline.ts";
import {
  COLLECTION_WRITERS,
  isOverlayWatched,
  namesCollection,
  OPTIMISTIC_HOOK,
  OVERLAY_BASELINE,
  QUERY_CACHE_WRITERS,
} from "../shared/overlay-guard.ts";
import { repositoryPathOf } from "../shared/repository-path.ts";

function nameOf(node: ESTree.Node): string | undefined {
  if (node.type === "Identifier") return node.name;

  if (node.type === "MemberExpression" && !node.computed && node.property.type === "Identifier")
    return node.property.name;

  return undefined;
}

function importedName(node: ESTree.ImportSpecifier): string {
  return node.imported.type === "Identifier" ? node.imported.name : String(node.imported.value);
}

function overlayPrimitive(
  node: ESTree.CallExpression,
  optimisticHooks: ReadonlySet<string>,
): string | undefined {
  const { callee } = node;
  const called = nameOf(callee);

  if (called === undefined) return undefined;

  if (called === OPTIMISTIC_HOOK || (callee.type === "Identifier" && optimisticHooks.has(called)))
    return OPTIMISTIC_HOOK;

  if (callee.type !== "MemberExpression") return undefined;

  if (QUERY_CACHE_WRITERS.has(called)) return called;
  const receiver = nameOf(callee.object);

  if (COLLECTION_WRITERS.has(called) && receiver !== undefined && namesCollection(receiver))
    return `${receiver}.${called}`;

  return undefined;
}

export const overlayThroughHelperRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow laying an optimistic overlay outside `layOverlay` and `WriteDeclaration`, from a baseline that only shrinks.",
    },
    messages: {
      overlay:
        "`{{primitive}}` lays an optimistic overlay outside the sync pool, so nothing settles it by a named server answer and nothing counts it. Write through a `WriteDeclaration` (`packages/sync/src/entity-pool.ts`) or lay it with `layOverlay` (`packages/sync/src/overlay.ts`). This file's overlays are more than `tools/oxlint/vespin/overlay-baseline.json` allows.",
      staleBaseline:
        "This file lays {{found}} overlay(s) outside `layOverlay`, fewer than `tools/oxlint/vespin/overlay-baseline.json` allows ({{expected}}). Lower its count to {{found}}, or delete the row at 0.",
    },
  },
  createOnce(context) {
    let overlays: { node: ESTree.Node; primitive: string }[] = [];
    let optimisticHooks = new Set<string>();
    let expected = 0;
    let file = "";

    return {
      before() {
        file = repositoryPathOf(context.filename);

        if (!isOverlayWatched(file)) return false;
        overlays = [];
        optimisticHooks = new Set();
        expected = OVERLAY_BASELINE[file] ?? 0;

        return true;
      },
      ImportSpecifier(node) {
        if (importedName(node) === OPTIMISTIC_HOOK) optimisticHooks.add(node.local.name);
      },
      CallExpression(node) {
        const primitive = overlayPrimitive(node, optimisticHooks);

        if (primitive !== undefined) overlays.push({ node, primitive });
      },
      "Program:exit"(program) {
        const counts = new Map([[file, overlays.length]]);
        const baseline = expected === 0 ? {} : { [file]: expected };

        for (const problem of baselineProblems(counts, baseline, true)) {
          if (problem.grew) {
            for (const { node, primitive } of overlays.slice(expected)) {
              context.report({ node, messageId: "overlay", data: { primitive } });
            }
          } else {
            context.report({
              node: program,
              messageId: "staleBaseline",
              data: { found: String(overlays.length), expected: String(expected) },
            });
          }
        }
      },
    };
  },
});
