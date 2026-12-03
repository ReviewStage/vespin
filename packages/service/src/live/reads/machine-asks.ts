import { queryBuilder } from "@repo/database/core/query";
import { machineCommandAsk } from "@repo/database/schemas";
import { TOPIC } from "@repo/database/sync/notification";
import { machineCommandAskSync } from "@repo/database/sync/tables";
import { MACHINE_ASKS_READ } from "@repo/features/machine-ask-live";
import { eq, sql } from "drizzle-orm";
import { bindLiveRead, columnAs, liveRowsStatement, WATCHED_LOOK } from "../live-read-binding.js";

export const machineAsksRead = bindLiveRead(MACHINE_ASKS_READ, {
  reads: [machineCommandAskSync],
  topics: ({ userId }) => [[TOPIC.ACCOUNT, userId]],
  statements: ({ userId }) => ({
    asks: liveRowsStatement(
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
          .where(eq(machineCommandAsk.userId, userId)),
    ),
  }),
  look: WATCHED_LOOK,
});
