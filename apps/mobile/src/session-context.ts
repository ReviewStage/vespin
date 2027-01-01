import { type ProductEventPropertiesFor, productUptimeSeconds } from "@repo/features/analytics";
import type * as Updates from "expo-updates";

type RunningUpdate = Pick<typeof Updates, "isEnabled" | "isEmbeddedLaunch" | "updateId">;

type SessionContext = Pick<
  ProductEventPropertiesFor<"tap:lag">,
  "ota_update_id" | "uptime_seconds"
>;

export function runningUpdateId(updates: RunningUpdate): string | undefined {
  return updates.isEnabled && !updates.isEmbeddedLaunch
    ? (updates.updateId ?? undefined)
    : undefined;
}

export function sessionContext(
  updateId: string | undefined,
  uptimeMs: number | undefined,
): SessionContext {
  return {
    ...(updateId === undefined ? undefined : { ota_update_id: updateId }),
    ...(uptimeMs === undefined ? undefined : { uptime_seconds: productUptimeSeconds(uptimeMs) }),
  };
}
