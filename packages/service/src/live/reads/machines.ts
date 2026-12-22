import { queryBuilder } from "@repo/database/core/query";
import { isDefaultMachine } from "@repo/database/models/device-store";
import { device, deviceWorkspaceShare } from "@repo/database/schemas";
import { TOPIC } from "@repo/database/sync/notification";
import { deviceSync, deviceWorkspaceShareSync } from "@repo/database/sync/tables";
import { MACHINES_READ } from "@repo/features/machine-live";
import { and, eq, isNull, type SQL, sql } from "drizzle-orm";
import { bindLiveRead, liveRowsStatement, WHOLE_ON_MOVE } from "../live-read-binding.js";

const host: SQL<boolean> = sql<boolean>`${device.version} is not null`;

const listening: SQL<boolean> = sql<boolean>`(${device.commandMode} is not null and ${device.commandsAwayAt} is null)`;

const agentsPaused: SQL<boolean> = sql<boolean>`${device.agentsPausedAt} is not null`;

const alwaysAllowedApps: SQL<readonly string[] | null> = sql<
  readonly string[] | null
>`${device.alwaysAllowedApps}`;

const sharedIn: SQL<readonly string[]> = sql<readonly string[]>`coalesce((${queryBuilder
  .select({
    ids: sql`array_agg(${deviceWorkspaceShare.organizationId} order by ${deviceWorkspaceShare.organizationId})`,
  })
  .from(deviceWorkspaceShare)
  .where(eq(deviceWorkspaceShare.deviceId, device.id))}), '{}')`;

export const machinesRead = bindLiveRead(MACHINES_READ, {
  reads: [deviceSync, deviceWorkspaceShareSync],
  topics: ({ userId }) => [[TOPIC.ACCOUNT, userId]],
  delta: WHOLE_ON_MOVE,
  statements: ({ userId }) => ({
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
          sharedIn,
        },
      },
      (selection) =>
        queryBuilder
          .select(selection)
          .from(device)
          .where(and(eq(device.userId, userId), isNull(device.removedAt))),
    ),
  }),
});
