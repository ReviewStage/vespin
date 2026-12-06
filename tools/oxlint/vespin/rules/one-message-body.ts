import { defineRule } from "@oxlint/plugins";
import { BODY_DRAWERS, BODY_PARTS, BODY_ROWS, BODY_WORDS } from "../shared/message-body-guard.ts";
import { isSpecifierOf, repositoryPathOf, TYPESCRIPT_SOURCE } from "../shared/repository-path.ts";
import { isTestOrSupportFile } from "../shared/test-guard.ts";

export const oneMessageBodyRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require every chat and Inbox message to be drawn through the Inbox thread's own pieces, never put together from them by hand.",
    },
    messages: {
      wordsInRow:
        "`{{words}}` draws a message's words without the files they name. Draw a chat message through `ChatThreadMessage`, or an Inbox message through its row, in `feed-message.tsx`, rather than handing `{{row}}` its words.",
      partOutsideBody:
        "`{{part}}` is a part of a message's body. Draw the message through `FeedMessage`'s rows (`feed-message.tsx`) or `ChatMessageBody` (`manager-chat-tab.tsx`), adding what it lacks there; a surface that differs on purpose goes in `tools/oxlint/vespin/message-body.json` with its reason.",
    },
  },
  createOnce(context) {
    let namespaces = new Map<string, string>();
    let rows = new Map<string, string>();
    let words = new Map<string, string>();

    return {
      before() {
        const file = repositoryPathOf(context.filename);
        if (
          !TYPESCRIPT_SOURCE.test(file) ||
          BODY_DRAWERS[file] !== undefined ||
          isTestOrSupportFile(file)
        ) {
          return false;
        }
        namespaces = new Map();
        rows = new Map();
        words = new Map();
        return true;
      },
      ImportDeclaration(node) {
        const source = node.source.value;
        for (const specifier of node.specifiers) {
          if (specifier.type === "ImportNamespaceSpecifier") {
            namespaces.set(specifier.local.name, source);
            continue;
          }
          if (specifier.type !== "ImportSpecifier") continue;
          const part =
            specifier.imported.type === "Identifier"
              ? specifier.imported.name
              : String(specifier.imported.value);
          const row = BODY_ROWS.get(part);
          if (row !== undefined && isSpecifierOf(source, row)) rows.set(specifier.local.name, part);
          const word = BODY_WORDS.get(part);
          if (word !== undefined && isSpecifierOf(source, word))
            words.set(specifier.local.name, part);
          const from = BODY_PARTS.get(part);
          if (from === undefined || !isSpecifierOf(source, from)) continue;
          context.report({ node: specifier, messageId: "partOutsideBody", data: { part } });
        }
      },
      MemberExpression(node) {
        if (node.computed || node.object.type !== "Identifier") return;
        if (node.property.type !== "Identifier") return;
        const source = namespaces.get(node.object.name);
        const from = BODY_PARTS.get(node.property.name);
        if (source === undefined || from === undefined || !isSpecifierOf(source, from)) return;
        context.report({ node, messageId: "partOutsideBody", data: { part: node.property.name } });
      },
      JSXOpeningElement(node) {
        if (node.name.type !== "JSXIdentifier") return;
        const drawn = words.get(node.name.name);
        if (drawn === undefined) return;
        for (let at = node.parent?.parent; at !== undefined && at !== null; at = at.parent) {
          if (at.type !== "JSXElement" || at.openingElement.name.type !== "JSXIdentifier") continue;
          const row = rows.get(at.openingElement.name.name);
          if (row === undefined) continue;
          context.report({ node, messageId: "wordsInRow", data: { words: drawn, row } });
          return;
        }
      },
      JSXMemberExpression(node) {
        if (node.object.type !== "JSXIdentifier") return;
        const source = namespaces.get(node.object.name);
        const from = BODY_PARTS.get(node.property.name);
        if (source === undefined || from === undefined || !isSpecifierOf(source, from)) return;
        context.report({ node, messageId: "partOutsideBody", data: { part: node.property.name } });
      },
    };
  },
});
