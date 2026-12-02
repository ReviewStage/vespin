import type { ESTree } from "@oxlint/plugins";
import { defineRule } from "@oxlint/plugins";
import { attributeName, calleeName, isNode } from "../shared/jsx.ts";
import {
  BAR_FOLLOWS_MODIFIER,
  isScrollWatched,
  LIST_VIEW,
  SCROLL_VIEW,
  SWIFT_UI_MODULE,
} from "../shared/scroll-bar-guard.ts";

const HORIZONTAL = "horizontal";

function importedName(specifier: ESTree.ImportSpecifier): string {
  return specifier.imported.type === "Identifier"
    ? specifier.imported.name
    : String(specifier.imported.value);
}

function attributeOf(
  element: ESTree.JSXOpeningElement,
  name: string,
): ESTree.JSXAttribute | undefined {
  return element.attributes.find(
    (attribute): attribute is ESTree.JSXAttribute =>
      attribute.type === "JSXAttribute" && attributeName(attribute) === name,
  );
}

function runsSideways(element: ESTree.JSXOpeningElement): boolean {
  const value = attributeOf(element, "axes")?.value;
  if (value === undefined || value === null) return false;
  if (value.type === "Literal") return value.value === HORIZONTAL;
  return (
    value.type === "JSXExpressionContainer" &&
    value.expression.type === "Literal" &&
    value.expression.value === HORIZONTAL
  );
}

function callsWithin(node: ESTree.Node, name: string): boolean {
  if (node.type === "CallExpression" && calleeName(node.callee) === name) return true;

  return Object.entries(node).some(([key, value]) => {
    if (key === "parent") return false;
    if (Array.isArray(value)) return value.some((item) => isNode(item) && callsWithin(item, name));
    return isNode(value) && callsWithin(value, name);
  });
}

export const scrollNamesBarRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require every SwiftUI scroll in the iOS app to say whether the stack's bar follows it, so a tab root's large title collapses as its page scrolls.",
    },
    messages: {
      bareScroll:
        "A vertical `ScrollView` here says nothing of the stack's bar, so a tab root drawn on it keeps its large title over what scrolls (STAG-6580). Draw it with `Scroll` from `./scroll.js`, `bar={SCROLL_BAR.FOLLOWS}` for a page's own scroll or `SCROLL_BAR.APART` for one in a sheet or inside another.",
      listNotFollowed:
        "This `List` carries no `stackScrollEdge()`, so the stack's bar never follows it and a tab root's large title stands over its rows (STAG-6580). Add `stackScrollEdge()` to its modifiers, or draw it as `RowList`.",
    },
  },
  createOnce(context) {
    let scrolls = new Set<string>();
    let lists = new Set<string>();

    return {
      before() {
        if (!isScrollWatched(context.filename)) return false;
        scrolls = new Set();
        lists = new Set();
        return true;
      },
      ImportDeclaration(node) {
        if (node.source.value !== SWIFT_UI_MODULE) return;
        for (const specifier of node.specifiers) {
          if (specifier.type !== "ImportSpecifier") continue;
          const name = importedName(specifier);
          if (name === SCROLL_VIEW) scrolls.add(specifier.local.name);
          if (name === LIST_VIEW) lists.add(specifier.local.name);
        }
      },
      JSXOpeningElement(node) {
        if (node.name.type !== "JSXIdentifier") return;
        const tag = node.name.name;
        if (scrolls.has(tag) && !runsSideways(node)) {
          context.report({ node: node.name, messageId: "bareScroll" });
          return;
        }
        if (!lists.has(tag)) return;
        const modifiers = attributeOf(node, "modifiers");
        if (modifiers !== undefined && callsWithin(modifiers, BAR_FOLLOWS_MODIFIER)) return;
        context.report({ node: node.name, messageId: "listNotFollowed" });
      },
    };
  },
});
