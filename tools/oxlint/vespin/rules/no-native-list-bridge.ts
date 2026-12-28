import type { ESTree } from "@oxlint/plugins";
import { defineRule } from "@oxlint/plugins";

import {
  HOST_DATA_BASELINE,
  isNativeBridgeWatched,
  readHostDataBaseline,
} from "../shared/host-data-guard.ts";
import { moduleName } from "../shared/jsx.ts";
import { reportRatchet, staleBaselineMessage } from "../shared/ratchet.ts";
import { repositoryPathOf } from "../shared/repository-path.ts";

const BASELINE = readHostDataBaseline(HOST_DATA_BASELINE.NATIVE_BRIDGE);

const BRIDGE_MODULE = /^@expo\/ui(?:\/(?!.*\bmodifiers$).*)?$/u;

const BRIDGES: ReadonlySet<string> = new Set(["DataList", "List", "RNHostView"]);

const BRIDGE_WRAPPERS: ReadonlySet<string> = new Set(["HostedCard", "HostedViews"]);

const WRAPPER_MODULE = /^@repo\/ui-native$|(?:^|\/)hosted-views(?:\.[cm]?[jt]sx?)?$/u;

function bridges(source: string, name: string): boolean {
  return (
    (BRIDGE_MODULE.test(source) && BRIDGES.has(name)) ||
    (WRAPPER_MODULE.test(source) && BRIDGE_WRAPPERS.has(name))
  );
}

export const noNativeListBridgeRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow a SwiftUI list or a React Native view hosted in SwiftUI in the iOS app and @repo/ui-native, from a baseline that only shrinks.",
    },
    messages: {
      bridge:
        "`{{name}}` bridges React Native and SwiftUI for a list or a container, which stalls the scroll each time a row draws. Draw the list with `FlashList` and its rows in React Native views (`NativeText`, `NativeButton`, `Press` from `@repo/ui-native`), as `packages/ui-native/src/transcript.tsx` does. This file holds more than `tools/oxlint/vespin/native-bridge-baseline.json` allows.",
      staleBaseline: staleBaselineMessage(HOST_DATA_BASELINE.NATIVE_BRIDGE),
    },
  },
  createOnce(context) {
    let file = "";
    let places: { node: ESTree.Node; messageId: "bridge"; data: Record<string, string> }[] = [];

    function note(node: ESTree.Node, name: string): void {
      places.push({ node, messageId: "bridge", data: { name } });
    }

    return {
      before() {
        file = repositoryPathOf(context.filename);
        places = [];

        return isNativeBridgeWatched(file);
      },
      ImportDeclaration(node) {
        const source = node.source.value;

        if (node.importKind === "type") return;

        for (const specifier of node.specifiers) {
          if (specifier.type === "ImportNamespaceSpecifier") {
            if (BRIDGE_MODULE.test(source)) note(specifier, `* as ${specifier.local.name}`);
            continue;
          }

          if (specifier.type !== "ImportSpecifier" || specifier.importKind === "type") continue;
          const name = moduleName(specifier.imported);

          if (bridges(source, name)) note(specifier, name);
        }
      },
      ExportNamedDeclaration(node) {
        if (!node.source || node.exportKind === "type") return;

        for (const specifier of node.specifiers) {
          const name = moduleName(specifier.local);

          if (bridges(node.source.value, name)) note(specifier, name);
        }
      },
      ExportAllDeclaration(node) {
        if (BRIDGE_MODULE.test(node.source.value)) note(node, "*");
      },
      "Program:exit"(program) {
        reportRatchet((place) => context.report(place), program, file, places, BASELINE);
      },
    };
  },
});
