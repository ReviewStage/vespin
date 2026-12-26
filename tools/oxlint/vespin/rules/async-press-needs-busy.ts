import type { ESTree } from "@oxlint/plugins";
import { defineRule } from "@oxlint/plugins";

import {
  ACT_CALLS,
  BUSY_BUTTONS,
  BUSY_PROP,
  isUiModule,
  PROMISE_CHAIN,
} from "../shared/busy-guard.ts";
import { attributeName, calleeName, moduleName } from "../shared/jsx.ts";
import { pressFollower } from "../shared/press-follow.ts";
import { JSX_SOURCE } from "../shared/press-guard.ts";
import { repositoryPathOf } from "../shared/repository-path.ts";
import { isTestFile } from "../shared/test-guard.ts";

type Node = ESTree.Node;

function startsWait(node: Node): boolean {
  if (node.type === "AwaitExpression") return true;
  if (
    node.type === "ArrowFunctionExpression" ||
    node.type === "FunctionExpression" ||
    node.type === "FunctionDeclaration"
  ) {
    return node.async;
  }
  if (node.type !== "CallExpression") return false;
  const name = calleeName(node.callee);
  return name !== undefined && (ACT_CALLS.has(name) || PROMISE_CHAIN.has(name));
}

export const asyncPressNeedsBusyRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Disallow a @repo/ui button with an async press and no `busy`.",
    },
    messages: {
      noBusy:
        "`<{{tag}}>`'s press is async and the button passes no `busy`. Pass `busy` and `busyLabel` (`useAsyncAction`'s `running` is the `busy`) so a slow answer shows it is working.",
    },
  },
  createOnce(context) {
    let file = "";
    let kinds = new Map<string, string>();
    let follower = pressFollower(startsWait);
    let buttons: ESTree.JSXOpeningElement[] = [];

    function hasBusy(element: ESTree.JSXOpeningElement): boolean {
      return element.attributes.some(
        (attribute) =>
          attribute.type === "JSXSpreadAttribute" || attributeName(attribute) === BUSY_PROP,
      );
    }

    return {
      before() {
        file = repositoryPathOf(context.filename);
        if (!JSX_SOURCE.test(file) || isTestFile(file)) return false;
        kinds = new Map();
        follower = pressFollower(startsWait);
        buttons = [];
        return true;
      },
      ImportDeclaration(node) {
        if (!isUiModule(String(node.source.value), file)) return;
        for (const binding of node.specifiers) {
          if (binding.type !== "ImportSpecifier") continue;
          const imported = moduleName(binding.imported);
          if (BUSY_BUTTONS.has(imported)) kinds.set(binding.local.name, imported);
        }
      },
      VariableDeclarator(node) {
        if (node.id.type === "Identifier" && node.init) follower.hold(node.id.name, node.init);
      },
      FunctionDeclaration(node) {
        if (node.id) follower.hold(node.id.name, node);
      },
      JSXOpeningElement(node) {
        if (node.name.type === "JSXIdentifier" && kinds.has(node.name.name)) buttons.push(node);
      },
      "Program:exit"() {
        for (const button of buttons) {
          if (hasBusy(button) || !follower.pressReaches(button)) continue;
          const tag = button.name.type === "JSXIdentifier" ? button.name.name : "Button";
          context.report({ node: button.name, messageId: "noBusy", data: { tag } });
        }
      },
    };
  },
});
