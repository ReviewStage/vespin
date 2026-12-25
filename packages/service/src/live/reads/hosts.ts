import { queryBuilder } from "@repo/database/core/query";
import { selfScope } from "@repo/database/core/scope";
import { device, hostPairing } from "@repo/database/schemas";
import { TOPIC } from "@repo/database/sync/notification";
import { deviceSync, hostPairingSync } from "@repo/database/sync/tables";
import { HOSTS_READ } from "@repo/features/host-live";
import { and, eq, isNotNull, isNull, type SQL, sql } from "drizzle-orm";
import { Effect } from "effect";
import { installScriptUrlOf } from "../../agents/hosts-procedures.js";
import {
  bindLiveRead,
  liveRowsStatement,
  QUIET_LOOK,
  WHOLE_ON_MOVE,
} from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";

const pairingLapsesAt: SQL<Date | null> = sql`(select ${hostPairing.expiresAt} from ${hostPairing} where ${eq(hostPairing.deviceId, device.id)} limit 1)`;

const calledIn: SQL<boolean> = sql<boolean>`${device.home} is not null`;

const away: SQL<boolean> = sql<boolean>`${device.awayAt} is not null`;

export const hostsRead = bindLiveRead(HOSTS_READ, {
  scope: { of: LIVE_SCOPE.SELF },
  reads: [deviceSync, hostPairingSync],
  look: QUIET_LOOK,
  topics: ({ userId }) => [[TOPIC.ACCOUNT, userId]],
  delta: WHOLE_ON_MOVE,
  statements: (_params, viewer) => ({
    hosts: liveRowsStatement(
      HOSTS_READ.parts.hosts,
      {
        columns: {
          id: device.id,
          name: device.name,
          platform: device.platform,
          machineId: device.machineId,
          model: device.model,
          update: device.updatePhase,
          setup: device.setup,
          calledIn: calledIn,
          away: away,
        },
        instants: { pairingLapsesAt, joinedAt: device.createdAt },
      },
      (selection) =>
        queryBuilder
          .select(selection)
          .from(device)
          .where(
            and(
              selfScope(viewer, device.userId),
              isNull(device.removedAt),
              isNotNull(device.version),
            ),
          ),
    ),
  }),
  beside: ({ request }) => Effect.succeed({ installScriptUrl: installScriptUrlOf(request) }),
});
