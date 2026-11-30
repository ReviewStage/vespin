import { defineRule } from "@oxlint/plugins";
import {
  BODY_DRAWERS,
  BODY_PARTS,
  isBodyExemptFile,
  isBodyModule,
} from "../shared/message-body-guard.ts";
import { repositoryPathOf, TYPESCRIPT_SOURCE } from "../shared/repository-path.ts";

/**
 * Every chat and Inbox message is drawn through the Inbox thread's own
 * pieces, in the files `message-body.json` names: a feed card's and a
 * thread tab's rows (`feed-message.tsx`), a Manager chat message's body
 * (`ChatMessageBody`), and the Inbox's thread. Outside those files,
 * importing a part a message's body is drawn from (an Inbox message's or a
 * sent line's words, the files kept beside a chat message, or the card an
 * answer heads its reply with) is refused, by name or through a namespace,
 * so no surface draws a message's words or files by hand and goes without a
 * picture standing where its marker does or an answer heading its own reply.
 */
export const oneMessageBodyRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require every chat and Inbox message to be drawn through the Inbox thread's own pieces, never put together from them by hand.",
    },
    messages: {
      partOutsideBody:
        "`{{part}}` is a part of a message's body. Draw the message through `FeedMessage`'s rows (`feed-message.tsx`) or `ChatMessageBody` (`manager-chat-tab.tsx`), adding what it lacks there; a surface that differs on purpose goes in `tools/oxlint/vespin/message-body.json` with its reason.",
    },
  },
  createOnce(context) {
    // Note that a namespace's local name maps to its module, so `words.MessageWords` is no way around the rule.
    let namespaces = new Map<string, string>();

    return {
      before() {
        const file = repositoryPathOf(context.filename);
        if (
          !TYPESCRIPT_SOURCE.test(file) ||
          BODY_DRAWERS[file] !== undefined ||
          isBodyExemptFile(file)
        ) {
          return false;
        }
        namespaces = new Map();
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
          const from = BODY_PARTS.get(part);
          if (from === undefined || !isBodyModule(source, from)) continue;
          context.report({ node: specifier, messageId: "partOutsideBody", data: { part } });
        }
      },
      MemberExpression(node) {
        if (node.computed || node.object.type !== "Identifier") return;
        if (node.property.type !== "Identifier") return;
        const source = namespaces.get(node.object.name);
        const from = BODY_PARTS.get(node.property.name);
        if (source === undefined || from === undefined || !isBodyModule(source, from)) return;
        context.report({ node, messageId: "partOutsideBody", data: { part: node.property.name } });
      },
      JSXMemberExpression(node) {
        if (node.object.type !== "JSXIdentifier") return;
        const source = namespaces.get(node.object.name);
        const from = BODY_PARTS.get(node.property.name);
        if (source === undefined || from === undefined || !isBodyModule(source, from)) return;
        context.report({ node, messageId: "partOutsideBody", data: { part: node.property.name } });
      },
    };
  },
});
