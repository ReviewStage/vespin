import type { ESTree } from "@oxlint/plugins";
import { defineRule } from "@oxlint/plugins";

import {
  HOST_DATA_BASELINE,
  isUiOverlayWatched,
  readHostDataBaseline,
} from "../shared/host-data-guard.ts";
import { calleeName, moduleName } from "../shared/jsx.ts";
import { isKeptStorageModule, STORAGE_OBJECTS } from "../shared/kept-guard.ts";
import { reportRatchet, staleBaselineMessage } from "../shared/ratchet.ts";
import { repositoryPathOf } from "../shared/repository-path.ts";
import { literalText } from "../shared/test-guard.ts";

const BASELINE = readHostDataBaseline(HOST_DATA_BASELINE.UI_OVERLAY);

const DRAW_AHEAD = "drawAhead";

const KEPT_KEY = "keptKey";

const DRAFT_NAMED = /draft/iu;

const PENDING_FILE = /(?:^|\/)pending-[^/]*$/u;

const PENDING_NAMED = /^(?:pending|optimistic)/iu;

const STORES: ReadonlySet<string> = new Set(["Map", "Set", "Store", "createStore", "heldValue"]);

type MessageId = "overlay" | "draft";

function isModuleScope(node: ESTree.VariableDeclarator): boolean {
  const scope = node.parent?.parent;

  return scope?.type === "Program" || scope?.type === "ExportNamedDeclaration";
}

function madeBy(init: ESTree.Expression | null | undefined): string | undefined {
  return init?.type === "NewExpression" || init?.type === "CallExpression"
    ? calleeName(init.callee)
    : undefined;
}

function storageNamed(node: ESTree.MemberExpression): string | undefined {
  const { object, property } = node;

  if (object.type === "Identifier" && STORAGE_OBJECTS.has(object.name)) return object.name;

  const name =
    !node.computed && property.type === "Identifier" ? property.name : literalText(property);

  return name !== undefined && STORAGE_OBJECTS.has(name) ? name : undefined;
}

export const noUiOverlayOrDraftRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow an optimistic overlay or a stored draft kept by the panel, desktop, web or iOS UI rather than @repo/host, from a baseline that only shrinks.",
    },
    messages: {
      overlay:
        "`{{what}}` lays an optimistic overlay in the UI layer, so each app keeps its own copy of the logic. Serve the write with `declaredWrite` (`packages/sync/src/door.ts`) in `@repo/host`, whose `WriteDeclaration` draws the row at once and settles it by the server's answer. This file holds more than `tools/oxlint/vespin/ui-overlay-baseline.json` allows.",
      draft:
        "`{{what}}` stores a draft or other data in the UI layer. Keep it in `@repo/host` behind an act, as `packages/host/src/description-drafts.ts` keeps a description's draft; a model the apps share goes in `@repo/features`, and a view choice through `useKept` (`packages/panel/src/use-kept.ts`). This file holds more than `tools/oxlint/vespin/ui-overlay-baseline.json` allows.",
      staleBaseline: staleBaselineMessage(HOST_DATA_BASELINE.UI_OVERLAY),
    },
  },
  createOnce(context) {
    let file = "";
    let places: { node: ESTree.Node; messageId: MessageId; data: Record<string, string> }[] = [];
    let drawers = new Set<string>();

    function note(node: ESTree.Node, messageId: MessageId, what: string): void {
      places.push({ node, messageId, data: { what } });
    }

    return {
      before() {
        file = repositoryPathOf(context.filename);
        places = [];
        drawers = new Set([DRAW_AHEAD]);

        return isUiOverlayWatched(file);
      },
      ImportDeclaration(node) {
        if (isKeptStorageModule(node.source.value)) note(node, "draft", "kept-storage");

        for (const specifier of node.specifiers) {
          if (specifier.type === "ImportSpecifier" && moduleName(specifier.imported) === DRAW_AHEAD)
            drawers.add(specifier.local.name);
        }
      },
      MemberExpression(node) {
        const storage = storageNamed(node);

        if (storage !== undefined) note(node, "draft", storage);
      },
      CallExpression(node) {
        const called = calleeName(node.callee);

        if (called !== undefined && drawers.has(called)) note(node, "overlay", DRAW_AHEAD);

        const key = called === KEPT_KEY ? literalText(node.arguments[0]) : undefined;

        if (key !== undefined && DRAFT_NAMED.test(key)) note(node, "draft", key);
      },
      VariableDeclarator(node) {
        if (node.id.type !== "Identifier" || !isModuleScope(node)) return;

        const holds = STORES.has(madeBy(node.init) ?? "");

        if (holds && (PENDING_FILE.test(file) || PENDING_NAMED.test(node.id.name)))
          note(node, "overlay", node.id.name);
      },
      "Program:exit"(program) {
        reportRatchet((place) => context.report(place), program, file, places, BASELINE);
      },
    };
  },
});
