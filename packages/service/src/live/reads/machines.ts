import { queryBuilder } from "@repo/database/core/query";
import { selfScope } from "@repo/database/core/scope";
import { isDefaultMachine } from "@repo/database/models/device-store";
import { device } from "@repo/database/schemas";
import { TOPIC } from "@repo/database/sync/notification";
import { deviceSync } from "@repo/database/sync/tables";
import { MACHINES_READ } from "@repo/features/machine-live";
import { and, isNull, type SQL, sql } from "drizzle-orm";
import { bindLiveRead, liveRowsStatement, WHOLE_ON_MOVE } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";

const host: SQL<boolean> = sql<boolean>`${device.version} is not null`;

const listening: SQL<boolean> = sql<boolean>`(${device.commandMode} is not null and ${device.commandsAwayAt} is null)`;

const agentsPaused: SQL<boolean> = sql<boolean>`${device.agentsPausedAt} is not null`;

const alwaysAllowedApps: SQL<readonly string[] | null> = sql<
  readonly string[] | null
>`${device.alwaysAllowedApps}`;

export const machinesRead = bindLiveRead(MACHINES_READ, {
  scope: { of: LIVE_SCOPE.SELF },
  reads: [deviceSync],
  topics: ({ userId }) => [[TOPIC.ACCOUNT, userId]],
  delta: WHOLE_ON_MOVE,
  statements: (_params, viewer) => ({
    machines: liveRowsStatement(
      MACHINES_READ.parts.machines,
      {
        columns: {
          id: device.id,
          name: device.name,
          platform: device.platform,
          machineId: device.machineId,
          model: device.model,
          host,
          listening,
          commandMode: device.commandMode,
          computerUse: device.computerUse,
          alwaysAllowedApps,
          isDefault: isDefaultMachine,
          agentsPaused,
        },
      },
      (selection) =>
        queryBuilder
          .select(selection)
          .from(device)
          .where(and(selfScope(viewer, device.userId), isNull(device.removedAt))),
    ),
  }),
});
