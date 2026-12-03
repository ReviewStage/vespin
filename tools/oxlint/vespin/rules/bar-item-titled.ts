import type { ESTree } from "@oxlint/plugins";
import { defineRule } from "@oxlint/plugins";
import {
  BAR_ICON_CHILD,
  BAR_ITEM,
  BAR_LABEL_CHILD,
  BAR_NAMESPACE,
  ICON_PROP,
  MENU_TITLE_PROP,
} from "../shared/bar-item-guard.ts";
import { isMobileSource } from "../shared/entity-choice-guard.ts";
import { attributeName } from "../shared/jsx.ts";

function barMember(name: ESTree.JSXElementName): string | undefined {
  if (name.type !== "JSXMemberExpression") return undefined;
  const owner = name.object;
  if (owner.type !== "JSXMemberExpression") return undefined;
  if (owner.object.type !== "JSXIdentifier") return undefined;
  const [root, toolbar] = BAR_NAMESPACE;
  if (owner.object.name !== root || owner.property.name !== toolbar) return undefined;
  return name.property.name;
}

function drawnElements(expression: ESTree.Node): readonly ESTree.JSXElement[] {
  if (expression.type === "JSXElement") return [expression];
  if (expression.type === "ConditionalExpression") {
    return [...drawnElements(expression.consequent), ...drawnElements(expression.alternate)];
  }
  if (expression.type === "LogicalExpression") return drawnElements(expression.right);
  return [];
}

function childMembers(element: ESTree.JSXElement): ReadonlySet<string> {
  const members = new Set<string>();

  for (const child of element.children) {
    const drawn =
      child.type === "JSXElement"
        ? [child]
        : child.type === "JSXExpressionContainer" && child.expression.type !== "JSXEmptyExpression"
          ? drawnElements(child.expression)
          : [];
    for (const element of drawn) {
      const member = barMember(element.openingElement.name);
      if (member !== undefined) members.add(member);
    }
  }

  return members;
}

function isMarkup(expression: ESTree.Node): boolean {
  if (expression.type === "JSXElement" || expression.type === "JSXFragment") return true;
  if (expression.type === "Literal") return expression.value === null;
  if (expression.type === "ConditionalExpression") {
    return isMarkup(expression.consequent) && isMarkup(expression.alternate);
  }
  if (expression.type === "LogicalExpression") return isMarkup(expression.right);
  return false;
}

function holdsWords(element: ESTree.JSXElement): boolean {
  return element.children.some(
    (child) =>
      (child.type === "JSXText" && child.value.trim() !== "") ||
      (child.type === "JSXExpressionContainer" &&
        child.expression.type !== "JSXEmptyExpression" &&
        !isMarkup(child.expression)),
  );
}

function hasProp(element: ESTree.JSXElement, prop: string): boolean {
  return element.openingElement.attributes.some(
    (attribute) => attribute.type === "JSXAttribute" && attributeName(attribute) === prop,
  );
}

export const barItemTitledRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require a stack bar item that stands a glyph to carry its words as its title, which the bar's overflow names it by.",
    },
    messages: {
      untitledButton:
        "This `Stack.Toolbar.Button` stands a glyph with no title, so the bar's ⋯ names it by nothing where the bar folds it away. Hand its words as its children, or in a `Stack.Toolbar.Label` beside a `Stack.Toolbar.Icon`.",
      untitledMenu:
        "This `Stack.Toolbar.Menu` stands a glyph with no title, so the bar's ⋯ names it by nothing where the bar folds it away. Hand its words in a `<Stack.Toolbar.Label>` among its children.",
    },
  },
  createOnce(context) {
    return {
      before() {
        return isMobileSource(context.filename);
      },
      JSXElement(node) {
        const member = barMember(node.openingElement.name);
        if (member !== BAR_ITEM.BUTTON && member !== BAR_ITEM.MENU) return;
        const children = childMembers(node);
        const glyphed = hasProp(node, ICON_PROP) || children.has(BAR_ICON_CHILD);
        if (!glyphed || children.has(BAR_LABEL_CHILD)) return;

        if (member === BAR_ITEM.BUTTON && !holdsWords(node)) {
          context.report({ node: node.openingElement, messageId: "untitledButton" });
        } else if (member === BAR_ITEM.MENU && !hasProp(node, MENU_TITLE_PROP)) {
          context.report({ node: node.openingElement, messageId: "untitledMenu" });
        }
      },
    };
  },
});
