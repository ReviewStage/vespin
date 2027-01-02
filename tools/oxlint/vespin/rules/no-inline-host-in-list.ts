import type { ESTree } from "@oxlint/plugins";
import { defineRule } from "@oxlint/plugins";

import { attributeName, childNodesOf, moduleName } from "../shared/jsx.ts";
import {
  drawsNativeLists,
  HOST_WRAPPERS,
  isKeptHost,
  isListRow,
  LIST_SLOTS,
  ROW_HOSTS,
  SWIFT_UI_HOST,
  SWIFT_UI_MODULE,
} from "../shared/list-host-guard.ts";
import { type HeldValues, heldValues } from "../shared/press-follow.ts";
import { repositoryPathOf } from "../shared/repository-path.ts";

type Node = ESTree.Node;

function placeName(node: Node): string | undefined {
  if (node.type === "JSXAttribute") return attributeName(node);
  if (node.type === "FunctionDeclaration" || node.type === "FunctionExpression") {
    return node.id?.name;
  }

  return node.type === "VariableDeclarator" && node.id.type === "Identifier"
    ? node.id.name
    : undefined;
}

function placesAround(node: Node): readonly string[] {
  const places: string[] = [];

  for (let at = node.parent; at; at = at.parent) {
    const name = placeName(at);

    if (name !== undefined) places.push(name);
  }

  return places;
}

export const noInlineHostInListRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Disallow a SwiftUI host in a row or slot of a native list.",
    },
    messages: {
      hostInList:
        "`<{{name}}>` mounts a SwiftUI host inside a list, which stalls the scroll each time a row draws. Draw the row in React Native views (`NativeText`, `NativeButton`, `Press`).",
    },
  },
  createOnce(context) {
    let file = "";
    let hosts = new Map<string, string>();
    let namespaces = new Set<string>();
    let drawn: { readonly node: ESTree.JSXOpeningElement; readonly host: string }[] = [];
    let slots: Node[] = [];
    let held: HeldValues = heldValues();

    const hostOf = (name: ESTree.JSXElementName): string | undefined => {
      if (name.type === "JSXIdentifier") return hosts.get(name.name);

      return name.type === "JSXMemberExpression" &&
        name.object.type === "JSXIdentifier" &&
        namespaces.has(name.object.name) &&
        name.property.name === SWIFT_UI_HOST
        ? SWIFT_UI_HOST
        : undefined;
    };

    const drawnFrom = (starts: readonly Node[]): ReadonlySet<Node> => {
      const seen = new Set<Node>();
      const left = [...starts];

      for (let node = left.pop(); node; node = left.pop()) {
        if (seen.has(node)) continue;
        seen.add(node);
        left.push(...childNodesOf(node));

        if (node.type !== "Identifier" && node.type !== "JSXIdentifier") continue;
        const value = held.seenFrom(node, node.name);

        if (value) left.push(value);
      }

      return seen;
    };

    return {
      before() {
        file = repositoryPathOf(context.filename);
        hosts = new Map();
        namespaces = new Set();
        drawn = [];
        slots = [];
        held = heldValues();

        return drawsNativeLists(file);
      },
      ImportDeclaration(node) {
        for (const specifier of node.specifiers) {
          const local = specifier.local.name;

          if (specifier.type === "ImportNamespaceSpecifier") {
            if (node.source.value === SWIFT_UI_MODULE) namespaces.add(local);
            continue;
          }

          if (specifier.type !== "ImportSpecifier") continue;
          const imported = moduleName(specifier.imported);

          if (
            HOST_WRAPPERS.has(imported) ||
            (imported === SWIFT_UI_HOST && node.source.value === SWIFT_UI_MODULE)
          ) {
            hosts.set(local, imported);
          }
        }
      },
      VariableDeclarator(node) {
        if (node.id.type === "Identifier" && node.init) held.hold(node.id.name, node.init);
      },
      FunctionDeclaration(node) {
        if (node.id) held.hold(node.id.name, node);
      },
      JSXAttribute(node) {
        if (node.value && LIST_SLOTS.has(attributeName(node))) slots.push(node.value);
      },
      JSXOpeningElement(node) {
        const host = hostOf(node.name);

        if (host !== undefined) drawn.push({ node, host });
      },
      "Program:exit"() {
        if (drawn.length === 0) return;
        const listed = drawnFrom(slots);

        for (const { node, host } of drawn) {
          const places = placesAround(node);

          const inList =
            ROW_HOSTS.has(host) ||
            listed.has(node) ||
            places.some((place) => isListRow(file, place));

          if (inList && !isKeptHost(file, places)) {
            context.report({ node, messageId: "hostInList", data: { name: host } });
          }
        }
      },
    };
  },
});
