import {
  PRODUCT_LOAD_WINDOW,
  PRODUCT_SURFACE_EVENT,
  type ProductLoadWindow,
  productLoadCount,
  productLoadMilliseconds,
} from "@repo/features/analytics";
import { useQueryClient } from "@tanstack/react-query";
import Constants from "expo-constants";
import { File, Paths } from "expo-file-system";
import { useEffect } from "react";
import { AppState } from "react-native";
import { appStateQuery } from "./host/app-state-query.js";
import { hostStateRootIn } from "./host/expo-file-system.js";
import { useHostCount } from "./host/host-provider.js";
import { launchBusyAccount } from "./host/launch-arguments.js";
import { sinceLaunch } from "./launch-phases.js";
import { launchBeganAway } from "./launch-state.js";

const LOAD_WINDOW_MS = 180_000;

const WINDOW_END = performance.now() + LOAD_WINDOW_MS - (sinceLaunch() ?? 0);

const BUILD_NUMBER = Constants.expoConfig?.ios?.buildNumber;

const held = { count: 0, ms: 0 };

const RIG_COUNT_FILE = `file://${hostStateRootIn(Paths.document.uri)}/busy-account/launch-load.json`;

let counted = false;

const longTaskWatch = new PerformanceObserver((list) => {
  for (const entry of list.getEntries()) {
    if (entry.startTime >= WINDOW_END) continue;
    held.count += 1;
    held.ms += entry.duration;
  }
});

longTaskWatch.observe({ type: "longtask", buffered: true });

export function launchLoadWindowEnd(): number {
  return WINDOW_END;
}

export function useLaunchLoadCount(): void {
  const count = useHostCount();
  const client = useQueryClient();

  useEffect(() => {
    if (counted || launchBeganAway()) return;

    const finish = (window: ProductLoadWindow) => {
      if (counted) return;
      counted = true;
      longTaskWatch.disconnect();
      const cold = client.getQueryData(appStateQuery.queryKey)?.tasks.coldReads;

      const load = {
        long_tasks: productLoadCount(held.count),
        long_task_ms: productLoadMilliseconds(held.ms),
        cold_reads: productLoadCount(cold?.count ?? 0),
        cold_read_ms: productLoadMilliseconds(cold?.drawMs ?? 0),
        load_window: window,
        ...(BUILD_NUMBER === undefined ? undefined : { app_build: BUILD_NUMBER }),
      };

      count(PRODUCT_SURFACE_EVENT.LAUNCH_LOAD, load);

      if (launchBusyAccount()) new File(RIG_COUNT_FILE).writeSync(JSON.stringify(load));
    };

    const away = AppState.addEventListener("change", (next) => {
      if (next === "background") finish(PRODUCT_LOAD_WINDOW.CUT_SHORT);
    });

    const over = setTimeout(
      () => finish(PRODUCT_LOAD_WINDOW.WHOLE),
      Math.max(0, WINDOW_END - performance.now()),
    );

    return () => {
      away.remove();
      clearTimeout(over);
    };
  }, [count, client]);
}
