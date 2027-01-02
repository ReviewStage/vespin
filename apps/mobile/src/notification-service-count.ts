import { sharesUsageData } from "@repo/host/app-state";
import { useEffect } from "react";
import { APP_GROUP_FILE, readAppGroupFile } from "./app-group.js";
import { keepNotificationServiceCrumb } from "./crash-reports.js";
import { onAppActiveChanged } from "./host/app-active.js";
import { useHostCount } from "./host/host-provider.js";
import { useAppState } from "./host/use-app-state.js";
import { APP_BUILD } from "./installed-build.js";
import { forgetUnseenPushes, watchNotificationService } from "./notification-service-runs.js";
import { useOnSignOut } from "./use-on-sign-out.js";

const readCounts = () => readAppGroupFile(APP_GROUP_FILE.NOTIFICATION_SERVICE_COUNTS);

const forgetCounts = () => forgetUnseenPushes(readCounts);

export function useNotificationServiceCount(signedIn: boolean): void {
  const count = useHostCount();
  const sharing = useAppState(sharesUsageData);

  useEffect(() => {
    if (!signedIn || sharing === undefined) return undefined;

    return watchNotificationService({
      onActive: onAppActiveChanged,
      sharing,
      read: readCounts,
      count,
      keepCrumb: keepNotificationServiceCrumb,
      build: APP_BUILD,
    });
  }, [signedIn, sharing, count]);

  useOnSignOut(signedIn, forgetCounts);
}
