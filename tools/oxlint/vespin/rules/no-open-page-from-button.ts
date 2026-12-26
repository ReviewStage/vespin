import type { ESTree } from "@oxlint/plugins";
import { defineRule } from "@oxlint/plugins";

import { isUiModule } from "../shared/busy-guard.ts";
import { calleeName, moduleName } from "../shared/jsx.ts";
import { BUTTON_COMPONENTS, OPEN_PAGE_CALLS, WINDOW_GLOBALS } from "../shared/open-page-guard.ts";
import { pressFollower } from "../shared/press-follow.ts";
import { isOutsideUi, JSX_SOURCE } from "../shared/press-guard.ts";
import { repositoryPathOf } from "../shared/repository-path.ts";
import { isTestFile } from "../shared/test-guard.ts";

type Node = ESTree.Node;

function isWindowOpen(callee: Node): boolean {
  return (
    callee.type === "MemberExpression" &&
    !callee.computed &&
    callee.object.type === "Identifier" &&
    WINDOW_GLOBALS.has(callee.object.name) &&
    callee.property.type === "Identifier" &&
    callee.property.name === "open"
  );
}

function opensPage(node: Node): boolean {
  if (node.type !== "CallExpression") return false;
  const name = calleeName(node.callee);
  return isWindowOpen(node.callee) || (name !== undefined && OPEN_PAGE_CALLS.has(name));
}

export const noOpenPageFromButtonRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Disallow opening a page from a @repo/ui button's press outside @repo/ui.",
    },
    messages: {
      opensPage:
        "`<{{tag}}>`'s press opens a page. Draw a link instead: `ButtonLink` or `TextLink`, or `Chip`'s `href`, with `linkPressOf` to open it through the window.",
    },
  },
  createOnce(context) {
    let file = "";
    let watched = false;
    let kinds = new Map<string, string>();
    let follower = pressFollower(opensPage);
    let buttons: ESTree.JSXOpeningElement[] = [];

    return {
      before() {
        file = repositoryPathOf(context.filename);
        kinds = new Map();
        follower = pressFollower(opensPage);
        buttons = [];
        watched = JSX_SOURCE.test(file) && !isTestFile(file) && isOutsideUi(context.filename);
        return watched;
      },
      ImportDeclaration(node) {
        if (!watched || !isUiModule(String(node.source.value), file)) return;
        for (const binding of node.specifiers) {
          if (binding.type !== "ImportSpecifier") continue;
          const imported = moduleName(binding.imported);
          if (BUTTON_COMPONENTS.has(imported)) kinds.set(binding.local.name, imported);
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
        for (const button of buttons.filter((each) => follower.pressReaches(each))) {
          const tag = button.name.type === "JSXIdentifier" ? button.name.name : "Button";
          context.report({ node: button.name, messageId: "opensPage", data: { tag } });
        }
      },
    };
  },
});
