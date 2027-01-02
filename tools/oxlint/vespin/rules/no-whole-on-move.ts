import type { ESTree } from "@oxlint/plugins";
import { defineRule } from "@oxlint/plugins";

import {
  HOST_DATA_BASELINE,
  isWholeOnMoveWatched,
  readHostDataBaseline,
} from "../shared/host-data-guard.ts";
import { keyName, moduleName } from "../shared/jsx.ts";
import { reportRatchet, staleBaselineMessage } from "../shared/ratchet.ts";
import { repositoryPathOf } from "../shared/repository-path.ts";

const BASELINE = readHostDataBaseline(HOST_DATA_BASELINE.WHOLE_ON_MOVE);

const WHOLE_ON_MOVE = "WHOLE_ON_MOVE";

const WHOLE_ON_MOVE_FIELD = "wholeOnMove";

export const noWholeOnMoveRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow a live read that answers whole each time one of its rows moves, from a baseline that only shrinks.",
    },
    messages: {
      whole:
        "`WHOLE_ON_MOVE` reads and sends every row again each time one moves. Give the read a `delta` whose `own` and `statements` answer only the rows that moved (`LiveDeltaBinding`, `packages/service/src/live/live-read-binding.ts`). This file holds more than `tools/oxlint/vespin/whole-on-move-baseline.json` allows.",
      staleBaseline: staleBaselineMessage(HOST_DATA_BASELINE.WHOLE_ON_MOVE),
    },
  },
  createOnce(context) {
    let file = "";
    let places: { node: ESTree.Node; messageId: "whole"; data: Record<string, string> }[] = [];
    let names = new Set<string>();

    function note(node: ESTree.Node): void {
      places.push({ node, messageId: "whole", data: {} });
    }

    return {
      before() {
        file = repositoryPathOf(context.filename);
        places = [];
        names = new Set([WHOLE_ON_MOVE]);

        return isWholeOnMoveWatched(file);
      },
      ImportSpecifier(node) {
        if (moduleName(node.imported) === WHOLE_ON_MOVE) names.add(node.local.name);
      },
      Identifier(node) {
        if (!names.has(node.name)) return;

        const parent = node.parent?.type;

        if (parent === "ImportSpecifier" || parent === "TSTypeQuery") return;
        note(node);
      },
      "ObjectExpression > Property"(node: ESTree.ObjectProperty) {
        if (keyName(node) === WHOLE_ON_MOVE_FIELD) note(node);
      },
      "Program:exit"(program) {
        reportRatchet((place) => context.report(place), program, file, places, BASELINE);
      },
    };
  },
});
