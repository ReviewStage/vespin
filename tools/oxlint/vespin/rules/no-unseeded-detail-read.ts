import type { ESTree } from "@oxlint/plugins";
import { defineRule } from "@oxlint/plugins";

import {
  functionAround,
  isDataField,
  isDetailScreen,
  isPendingField,
  readsHeldFirst,
  waitsOnRead,
} from "../shared/detail-read-guard.ts";
import { keyName } from "../shared/jsx.ts";
import { isLiveReadsSource } from "../shared/query-status-guard.ts";
import { repositoryPathOf } from "../shared/repository-path.ts";

type Node = ESTree.Node;

interface FunctionNames {
  readonly reads: Set<string>;
  readonly pending: Set<string>;
  readonly data: Set<string>;
}

const READ_HOOKS: ReadonlySet<string> = new Set(["useQuery", "useInfiniteQuery"]);

function returnsSomething(branch: Node): boolean {
  if (branch.type === "ReturnStatement") return branch.argument !== null;

  return branch.type === "BlockStatement" && branch.body.some(returnsSomething);
}

export const noUnseededDetailReadRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow a detail screen whose first paint waits on a one-shot read with nothing held drawn first.",
    },
    messages: {
      unseeded:
        "This screen's first paint waits on a read of the service. Draw what is held first (`useHeld`, `usePoolRows`, or the app state), and ask only for what is missing: pass `enabled` from the held row, or seed the read with `initialData` or `placeholderData`.",
    },
  },
  createOnce(context) {
    let heldFactories = new Set<string>();
    let namesBy = new Map<Node, FunctionNames>();

    const namesAround = (node: Node): FunctionNames | undefined => {
      const around = functionAround(node);

      return around && namesBy.get(around);
    };

    const namesFor = (node: Node): FunctionNames | undefined => {
      const around = functionAround(node);

      if (!around) return undefined;
      const names = namesBy.get(around) ?? {
        reads: new Set(),
        pending: new Set(),
        data: new Set(),
      };
      namesBy.set(around, names);

      return names;
    };

    const report = (test: Node) => {
      const names = namesAround(test);

      if (names && waitsOnRead(test, names)) context.report({ node: test, messageId: "unseeded" });
    };

    return {
      before() {
        heldFactories = new Set();
        namesBy = new Map();

        return isDetailScreen(repositoryPathOf(context.filename));
      },
      ImportDeclaration(node) {
        if (!isLiveReadsSource(node.source.value)) return;

        for (const specifier of node.specifiers) heldFactories.add(specifier.local.name);
      },
      VariableDeclarator(node) {
        const { id, init } = node;

        if (!init) return;

        const reads =
          init.type === "CallExpression" &&
          init.callee.type === "Identifier" &&
          READ_HOOKS.has(init.callee.name) &&
          !readsHeldFirst(init.arguments[0], heldFactories);

        if (id.type === "Identifier") {
          if (reads) {
            namesFor(node)?.reads.add(id.name);

            return;
          }

          const names = namesAround(node);

          if (names && waitsOnRead(init, names)) names.pending.add(id.name);

          return;
        }

        const drawn = init.type === "Identifier" && namesAround(node)?.reads.has(init.name);

        if (id.type !== "ObjectPattern" || (!reads && !drawn)) return;

        for (const property of id.properties) {
          if (property.type !== "Property" || property.value.type !== "Identifier") continue;
          const field = keyName(property);

          if (field === undefined) continue;

          if (isPendingField(field)) namesFor(node)?.pending.add(property.value.name);

          if (isDataField(field)) namesFor(node)?.data.add(property.value.name);
        }
      },
      IfStatement(node) {
        if (returnsSomething(node.consequent)) report(node.test);
      },
      ReturnStatement(node) {
        if (node.argument?.type === "ConditionalExpression") report(node.argument.test);
      },
    };
  },
});
