import { liveKeysIn } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { selfScope } from "@repo/database/core/scope";
import { machineCommandAsk } from "@repo/database/schemas";
import { TOPIC } from "@repo/database/sync/notification";
import { machineCommandAskSync } from "@repo/database/sync/tables";
import { MACHINE_ASKS_READ } from "@repo/features/machine-ask-live";
import type { Viewer } from "@repo/wire";
import { and, type SQL, sql } from "drizzle-orm";
import { bindLiveRead, columnAs, liveRowsStatement, WATCHED_LOOK } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";

function asksStatement(viewer: Viewer, narrowed?: SQL) {
  return liveRowsStatement(
    MACHINE_ASKS_READ.parts.asks,
    {
      columns: {
        id: machineCommandAsk.id,
        deviceId: machineCommandAsk.deviceId,
        agentId: machineCommandAsk.agentId,
        subject: columnAs<unknown>(machineCommandAsk.subject),
        lapsed: sql<boolean>`${machineCommandAsk.lapsedAt} is not null`,
        decision: machineCommandAsk.decision,
        note: machineCommandAsk.note,
      },
      instants: { askedAt: machineCommandAsk.askedAt, expiresAt: machineCommandAsk.expiresAt },
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(machineCommandAsk)
        .where(and(selfScope(viewer, machineCommandAsk.userId), narrowed)),
  );
}

export const machineAsksRead = bindLiveRead(MACHINE_ASKS_READ, {
  scope: { of: LIVE_SCOPE.SELF },
  reads: [machineCommandAskSync],
  topics: ({ userId }) => [[TOPIC.ACCOUNT, userId]],
  statements: (_params, viewer) => ({ asks: asksStatement(viewer) }),
  delta: {
    whole: [],
    anyTopic: [],
    own: { asks: machineCommandAskSync },
    statements: (_params, moved, viewer) => ({
      asks: asksStatement(
        viewer,
        liveKeysIn(machineCommandAsk.id, moved.keys(machineCommandAskSync, machineCommandAsk.id)),
      ),
    }),
  },
  look: WATCHED_LOOK,
});
