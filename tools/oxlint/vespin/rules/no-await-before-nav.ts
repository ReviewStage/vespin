import type { ESTree } from "@oxlint/plugins";
import { defineRule } from "@oxlint/plugins";

import { attributeName, calleeName, keyName } from "../shared/jsx.ts";
import {
  heldUpBy,
  NAVIGATE_HOOK,
  PLACE_OPENERS,
  PRESS_HANDLERS,
  ROUTER_HOOKS,
  ROUTER_MOVES,
  watchesInstantFeel,
} from "../shared/nav-guard.ts";
import { pressFollower } from "../shared/press-follow.ts";
import { repositoryPathOf } from "../shared/repository-path.ts";

type Node = ESTree.Node;

export const noAwaitBeforeNavRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Disallow a press that waits before it navigates.",
    },
    messages: {
      waits:
        "This press waits before it navigates, so the screen stands still until the wait ends. Navigate first and let the place it opens draw what is held; a wait may come first only where its answer names or decides the place.",
    },
  },
  createOnce(context) {
    let routers = new Set<string>();
    let navigates = new Set<string>();
    let handlers: Node[] = [];
    let calls: ESTree.CallExpression[] = [];
    let held: { readonly name: string; readonly value: Node }[] = [];

    const isMove = (node: Node): boolean => {
      if (node.type !== "CallExpression") return false;
      const { callee } = node;

      if (callee.type === "Identifier") {
        return navigates.has(callee.name) || PLACE_OPENERS.has(callee.name);
      }

      const name = calleeName(callee);

      if (name === undefined || callee.type !== "MemberExpression") return false;

      return (
        PLACE_OPENERS.has(name) ||
        (callee.object.type === "Identifier" &&
          routers.has(callee.object.name) &&
          ROUTER_MOVES.has(name))
      );
    };

    return {
      before() {
        routers = new Set();
        navigates = new Set();
        handlers = [];
        calls = [];
        held = [];

        return watchesInstantFeel(repositoryPathOf(context.filename));
      },
      VariableDeclarator(node) {
        if (node.id.type !== "Identifier" || !node.init) return;
        held.push({ name: node.id.name, value: node.init });

        if (node.init.type !== "CallExpression") return;
        const hook = calleeName(node.init.callee);

        if (hook === NAVIGATE_HOOK) navigates.add(node.id.name);

        if (hook !== undefined && ROUTER_HOOKS.has(hook)) routers.add(node.id.name);
      },
      FunctionDeclaration(node) {
        if (node.id) held.push({ name: node.id.name, value: node });
      },
      CallExpression(node) {
        calls.push(node);
      },
      JSXAttribute(node) {
        if (node.value && PRESS_HANDLERS.has(attributeName(node))) handlers.push(node.value);
      },
      Property(node) {
        const name = keyName(node);

        if (name !== undefined && PRESS_HANDLERS.has(name)) handlers.push(node.value);
      },
      "Program:exit"() {
        const moves = pressFollower(isMove);

        for (const { name, value } of held) moves.hold(name, value);

        const waiting = new Set(
          calls
            .filter(
              (call) =>
                isMove(call) || (call.callee.type === "Identifier" && moves.reaches(call.callee)),
            )
            .map(heldUpBy),
        );

        const pressed = new Set<Node>();

        const presses = pressFollower((node) => {
          if (waiting.has(node)) pressed.add(node);

          return false;
        });

        for (const { name, value } of held) presses.hold(name, value);

        for (const handler of handlers) presses.reaches(handler);

        for (const node of pressed) context.report({ node, messageId: "waits" });
      },
    };
  },
});
