import type { ESTree } from "@oxlint/plugins";
import { defineRule } from "@oxlint/plugins";

import {
  HOST_DATA_BASELINE,
  isUiDataWatched,
  readHostDataBaseline,
} from "../shared/host-data-guard.ts";
import { keyName, moduleName } from "../shared/jsx.ts";
import { reportRatchet, staleBaselineMessage } from "../shared/ratchet.ts";
import { repositoryPathOf } from "../shared/repository-path.ts";

const BASELINE = readHostDataBaseline(HOST_DATA_BASELINE.UI_DATA);

const RPC_MODULE = /^@orpc\//u;

const RPC_CLIENTS: ReadonlySet<string> = new Set(["createORPCClient", "RPCLink"]);

type MessageId = "rawRead" | "rawWrite" | "rawClient";

const RAW_OPTIONS: ReadonlyMap<string, MessageId> = new Map([
  ["queryFn", "rawRead"],
  ["mutationFn", "rawWrite"],
]);

export const uiDataThroughHostRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow a hand-written query, mutation or oRPC client in the panel, desktop, web and iOS UI, from a baseline that only shrinks.",
    },
    messages: {
      rawRead:
        "A hand-written `queryFn` fetches outside `@repo/host`, so the surface opens on a wait instead of rows the host already holds. In the panel, desktop and web pass `useQuery` a live read from `packages/panel/src/live-reads.ts`; in the iOS app read through `useAppState` or `useWindow` (`apps/mobile/src/host/`). Data no live read serves yet gets one in `@repo/host`. This file holds more than `tools/oxlint/vespin/ui-data-baseline.json` allows.",
      rawWrite:
        "A hand-written `mutationFn` writes around `@repo/host`'s declared writes. Serve the act with `declaredWrite` (`packages/sync/src/door.ts`) in `@repo/host`; the panel then sends it by `useMutation(actMutation(ACT_KIND.X))` (`packages/panel/src/act-mutations.ts`), and the iOS app by calling `acts[ACT_KIND.X]`. This file holds more than `tools/oxlint/vespin/ui-data-baseline.json` allows.",
      rawClient:
        "`{{name}}` opens an oRPC client of the surface's own. Reach the service through `@repo/host`'s acts and live reads, whose one client is `packages/panel/src/app-bridge.ts` in the panel and `apps/mobile/src/host/compose-mobile.ts` in the iOS app.",
      staleBaseline: staleBaselineMessage(HOST_DATA_BASELINE.UI_DATA),
    },
  },
  createOnce(context) {
    let file = "";
    let places: { node: ESTree.Node; messageId: MessageId; data: Record<string, string> }[] = [];

    return {
      before() {
        file = repositoryPathOf(context.filename);
        places = [];

        return isUiDataWatched(file);
      },
      ImportDeclaration(node) {
        if (!RPC_MODULE.test(node.source.value) || node.importKind === "type") return;

        for (const specifier of node.specifiers) {
          if (specifier.type === "ImportSpecifier" && specifier.importKind === "type") continue;

          const name =
            specifier.type === "ImportSpecifier"
              ? moduleName(specifier.imported)
              : node.source.value;

          if (specifier.type !== "ImportSpecifier" || RPC_CLIENTS.has(name)) {
            places.push({ node: specifier, messageId: "rawClient", data: { name } });
          }
        }
      },
      "ObjectExpression > Property"(node: ESTree.ObjectProperty) {
        const messageId = RAW_OPTIONS.get(keyName(node) ?? "");

        if (messageId !== undefined) places.push({ node, messageId, data: {} });
      },
      "Program:exit"(program) {
        reportRatchet((place) => context.report(place), program, file, places, BASELINE);
      },
    };
  },
});
