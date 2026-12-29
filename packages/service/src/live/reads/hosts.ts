import { liveKeysIn } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { selfScope } from "@repo/database/core/scope";
import { device, hostPairing } from "@repo/database/schemas";
import { TOPIC } from "@repo/database/sync/notification";
import { deviceSync, hostPairingSync } from "@repo/database/sync/tables";
import { HOSTS_READ } from "@repo/features/host-live";
import type { Viewer } from "@repo/wire";
import { and, eq, isNotNull, isNull, type SQL, sql } from "drizzle-orm";
import { Effect } from "effect";
import { installScriptUrlOf } from "../../agents/hosts-procedures.js";
import type { SyncMoved } from "../../sync/live-query.js";
import { bindLiveRead, liveRowsStatement, QUIET_LOOK } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";

const pairingLapsesAt: SQL<Date | null> = sql`(select ${hostPairing.expiresAt} from ${hostPairing} where ${eq(hostPairing.deviceId, device.id)} limit 1)`;

const calledIn: SQL<boolean> = sql<boolean>`${device.home} is not null`;

const away: SQL<boolean> = sql<boolean>`${device.awayAt} is not null`;

function hostsStatement(viewer: Viewer, narrowed?: SQL) {
  return liveRowsStatement(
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
            narrowed,
          ),
        ),
  );
}

function movedHosts(moved: SyncMoved): SQL {
  return liveKeysIn(device.id, [
    ...moved.keys(deviceSync, device.id),
    ...moved.keys(hostPairingSync, hostPairing.deviceId),
  ]);
}

export const hostsRead = bindLiveRead(HOSTS_READ, {
  scope: { of: LIVE_SCOPE.SELF },
  reads: [deviceSync, hostPairingSync],
  look: QUIET_LOOK,
  topics: ({ userId }) => [[TOPIC.ACCOUNT, userId]],
  statements: (_params, viewer) => ({ hosts: hostsStatement(viewer) }),
  delta: {
    anyTopic: [],
    own: { hosts: deviceSync },
    statements: (_params, moved, viewer) => ({ hosts: hostsStatement(viewer, movedHosts(moved)) }),
  },
  beside: ({ request }) => Effect.succeed({ installScriptUrl: installScriptUrlOf(request) }),
});
