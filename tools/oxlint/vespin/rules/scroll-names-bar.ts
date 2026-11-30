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

/** The axes a horizontal scroll names, the one way SwiftUI's scroll may draw outside `Scroll`. */
const HORIZONTAL = "horizontal";

/** The name an import specifier names on the module's side. */
function importedName(specifier: ESTree.ImportSpecifier): string {
  return specifier.imported.type === "Identifier"
    ? specifier.imported.name
    : String(specifier.imported.value);
}

/** An element's attribute by name, or undefined where it hands none. */
function attributeOf(
  element: ESTree.JSXOpeningElement,
  name: string,
): ESTree.JSXAttribute | undefined {
  return element.attributes.find(
    (attribute): attribute is ESTree.JSXAttribute =>
      attribute.type === "JSXAttribute" && attributeName(attribute) === name,
  );
}

/** Whether a scroll runs sideways: its `axes` the literal "horizontal". */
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

/** Whether a node calls `name` anywhere within it, such as a modifier in a list's array, spread on a condition or not. */
function callsWithin(node: ESTree.Node, name: string): boolean {
  if (node.type === "CallExpression" && calleeName(node.callee) === name) return true;

  return Object.entries(node).some(([key, value]) => {
    if (key === "parent") return false;
    if (Array.isArray(value)) return value.some((item) => isNode(item) && callsWithin(item, name));
    return isNode(value) && callsWithin(value, name);
  });
}

/**
 * In the iOS app, every SwiftUI scroll says whether the stack's bar follows
 * it: a vertical `ScrollView` draws only through `@repo/ui-native`'s
 * `Scroll`, whose `bar` is required (`SCROLL_BAR.FOLLOWS` for a page's own
 * scroll, `SCROLL_BAR.APART` for one in a sheet or inside another), and a
 * `List` carries `stackScrollEdge()`. The regression it catches is #11429's:
 * the Activity feed scrolled in a bare `ScrollView` the bar never followed,
 * so the tab's large title stood over its cards instead of collapsing
 * (STAG-6580). Note that a sideways scroll is left alone, since no bar
 * follows one.
 */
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
