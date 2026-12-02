import type { ESTree } from "@oxlint/plugins";
import { defineRule } from "@oxlint/plugins";

const SCREEN_TAG = "Screen";

const PRESENTED_TAG = /(?:Ask|Sheet)$/u;

const PRESENTED_NAME = /^(?:ask|sheet)$|[a-z0-9](?:Ask|Sheet)$/u;

const SCALAR_CALLS: ReadonlySet<string> = new Set(["Boolean", "Number", "String"]);

function tagName(name: ESTree.JSXElementName): string | undefined {
  return name.type === "JSXIdentifier" ? name.name : undefined;
}

function memberName(expression: ESTree.MemberExpression): string | undefined {
  if (expression.computed) return undefined;
  return expression.property.type === "Identifier" ? expression.property.name : undefined;
}

export const askBesideScreenRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow an ask or a sheet with a host of its own inside the iOS app's Screen; draw it beside Screen.",
    },
    messages: {
      insideScreen:
        "`{{name}}` presents from a SwiftUI host of its own, and inside `<Screen>`'s host it stops the screen taking presses and keys. Draw it beside `<Screen>`, in the fragment the screen returns.",
    },
  },
  createOnce(context) {
    function reportWithin(node: ESTree.Node): void {
      switch (node.type) {
        case "JSXElement": {
          const name = tagName(node.openingElement.name);
          if (name !== undefined && PRESENTED_TAG.test(name)) {
            context.report({
              node: node.openingElement.name,
              messageId: "insideScreen",
              data: { name },
            });
          }
          for (const attribute of node.openingElement.attributes) {
            if (attribute.type === "JSXSpreadAttribute") reportWithin(attribute.argument);
            else if (attribute.value?.type === "JSXExpressionContainer")
              reportWithin(attribute.value);
          }
          for (const child of node.children) reportWithin(child);
          return;
        }
        case "JSXFragment":
          for (const child of node.children) reportWithin(child);
          return;
        case "JSXExpressionContainer":
          if (node.expression.type !== "JSXEmptyExpression") reportWithin(node.expression);
          return;
        case "ArrayExpression":
          for (const element of node.elements) {
            if (element !== null) reportWithin(element);
          }
          return;
        case "ObjectExpression":
          for (const property of node.properties) {
            reportWithin(property.type === "Property" ? property.value : property);
          }
          return;
        case "CallExpression":
          if (node.callee.type === "Identifier" && SCALAR_CALLS.has(node.callee.name)) return;
          for (const argument of node.arguments) reportWithin(argument);
          return;
        case "SpreadElement":
          reportWithin(node.argument);
          return;
        case "ConditionalExpression":
          reportWithin(node.consequent);
          reportWithin(node.alternate);
          return;
        case "LogicalExpression":
          reportWithin(node.right);
          return;
        case "ChainExpression":
        case "ParenthesizedExpression":
        case "TSAsExpression":
        case "TSSatisfiesExpression":
        case "TSNonNullExpression":
          reportWithin(node.expression);
          return;
        case "MemberExpression": {
          const name = memberName(node);
          if (name !== undefined && PRESENTED_NAME.test(name)) {
            context.report({ node, messageId: "insideScreen", data: { name: `.${name}` } });
          }
          return;
        }
        case "Identifier":
          if (PRESENTED_NAME.test(node.name)) {
            context.report({ node, messageId: "insideScreen", data: { name: node.name } });
          }
          return;
        default:
          return;
      }
    }
    return {
      JSXElement(node) {
        if (tagName(node.openingElement.name) !== SCREEN_TAG) return;
        for (const child of node.children) reportWithin(child);
      },
    };
  },
});
