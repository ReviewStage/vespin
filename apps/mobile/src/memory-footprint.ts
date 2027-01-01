import { PRODUCT_SURFACE_EVENT, productFootprintMegabytes } from "@repo/features/analytics";
import { useEffect } from "react";
import { keepFootprint } from "./crash-reports.js";
import { crashReportsModule } from "./crash-reports-module.js";
import { watchFootprint } from "./footprint-watch.js";
import { useHostCount } from "./host/host-provider.js";
import { APP_BUILD, OTA_UPDATE_ID } from "./installed-build.js";
import { sinceLaunch } from "./launch-phases.js";
import { foregroundClock } from "./launch-state.js";
import { sessionContext } from "./session-context.js";

export function useFootprintCount(): void {
  const count = useHostCount();

  useEffect(
    () =>
      watchFootprint({
        clock: foregroundClock,
        read: () => crashReportsModule.physFootprintMegabytes(),
        keep: keepFootprint,
        count: (megabytes) =>
          count(PRODUCT_SURFACE_EVENT.APP_FOOTPRINT, {
            footprint_mb: productFootprintMegabytes(megabytes),
            ...sessionContext(OTA_UPDATE_ID, sinceLaunch()),
            ...APP_BUILD,
          }),
      }),
    [count],
  );
}
