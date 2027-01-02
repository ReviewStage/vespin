import { useEffect } from "react";
import { keepDroppedPushCrumb } from "./crash-reports.js";
import { countDroppedPushesWith } from "./dropped-pushes.js";
import { useHostCount } from "./host/host-provider.js";
import { APP_BUILD } from "./installed-build.js";

export function useDroppedPushCount(): void {
  const count = useHostCount();

  useEffect(
    () => countDroppedPushesWith({ count, keepCrumb: keepDroppedPushCrumb, build: APP_BUILD }),
    [count],
  );
}
