import type { ESTree } from "@oxlint/plugins";
import { defineRule } from "@oxlint/plugins";

import {
  isHarnessHolder,
  isHarnessMember,
  isHarnessValue,
  mayNameHarness,
} from "../shared/harness-name-guard.ts";
import { repositoryPathOf, TYPESCRIPT_SOURCE } from "../shared/repository-path.ts";
import { literalText } from "../shared/test-guard.ts";

const EQUALITY: ReadonlySet<string> = new Set(["===", "!==", "==", "!="]);

function propertyName(node: ESTree.MemberExpression): string | undefined {
  if (node.computed) return literalText(node.property);
  return node.property.type === "Identifier" ? node.property.name : undefined;
}

function holdsHarness(node: ESTree.Node): boolean {
  if (node.type === "ChainExpression") return holdsHarness(node.expression);
  if (node.type === "Identifier") return isHarnessHolder(node.name);
  if (node.type !== "MemberExpression") return false;
  const name = propertyName(node);
  return name !== undefined && isHarnessHolder(name);
}

export const noHarnessNameRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow naming one harness outside the harness adapters and `HARNESS_SPEC`, so what a harness does is a fact in the spec and never a branch on its name.",
    },
    messages: {
      harnessName:
        "`{{name}}` names one harness outside its adapter. Add what differs as a fact to `HARNESS_SPEC` (`@repo/features/harness-spec`) and read it there, or name a file that must spell it in `tools/oxlint/vespin/harness-names.json` with its reason.",
    },
  },
  createOnce(context) {
    const report = (node: ESTree.Node, name: string): void => {
      context.report({ node, messageId: "harnessName", data: { name } });
    };

    const checkValue = (node: ESTree.Node, against: ESTree.Node): void => {
      const value = literalText(node);
      if (value !== undefined && isHarnessValue(value) && holdsHarness(against)) {
        report(node, value);
      }
    };

    return {
      before() {
        const file = repositoryPathOf(context.filename);

        return TYPESCRIPT_SOURCE.test(file) && !mayNameHarness(file);
      },
      MemberExpression(node) {
        if (node.object.type !== "Identifier") return;
        const key = propertyName(node);
        if (key !== undefined && isHarnessMember(node.object.name, key)) {
          report(node, `${node.object.name}.${key}`);
        }
      },
      BinaryExpression(node) {
        if (!EQUALITY.has(node.operator)) return;
        checkValue(node.left, node.right);
        checkValue(node.right, node.left);
      },
      SwitchStatement(node) {
        for (const { test } of node.cases) {
          if (test !== null) checkValue(test, node.discriminant);
        }
      },
    };
  },
});
