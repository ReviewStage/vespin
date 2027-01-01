import { atForeground, everyForeground, type ForegroundClock } from "@repo/runtime/effect";
import { defineMetric, METRIC_KIND, type SyncTelemetrySink } from "@repo/sync";
import type { NavigatorState } from "./menu-commands/window-back.js";

const COUNT_EVERY_MS = 5 * 60_000;

const TABS_ROUTE = "(tabs)";

const MOUNTED_SCREENS = defineMetric({
  kind: METRIC_KIND.DISTRIBUTION,
  name: "app.mounted_screens",
  attributes: {},
});

interface MountedScreensWatch {
  readonly clock: ForegroundClock;
  readonly root: () => NavigatorState | undefined;
  readonly onMoved: (listener: () => void) => () => void;
  readonly keep: (screens: number) => void;
  readonly metrics: SyncTelemetrySink;
}

function tabsIn(state: NavigatorState | undefined): NavigatorState | undefined {
  for (const route of state?.routes ?? []) {
    const tabs = route.name === TABS_ROUTE ? route.state : tabsIn(route.state);

    if (tabs !== undefined) return tabs;
  }

  return undefined;
}

function mountedScreens(root: NavigatorState | undefined): number {
  const tabs = tabsIn(root)?.routes ?? [];

  return tabs.reduce((screens, tab) => screens + (tab.state?.routes.length ?? 0), 0);
}

export function watchMountedScreens({
  clock,
  root,
  onMoved,
  keep,
  metrics,
}: MountedScreensWatch): () => void {
  let kept = 0;

  const keepMoved = (screens: number): void => {
    if (screens === kept) return;
    kept = screens;
    keep(screens);
  };

  const count = (): void => {
    const screens = mountedScreens(root());

    keepMoved(screens);

    if (screens > 0) metrics.distribution(MOUNTED_SCREENS, screens, {});
  };

  const stopHearing = onMoved(() => keepMoved(mountedScreens(root())));
  const stopFirst = atForeground(clock, clock.now(), count);
  const stopCounting = everyForeground(clock, COUNT_EVERY_MS, count);

  return () => {
    stopHearing();
    stopFirst();
    stopCounting();
    keepMoved(0);
  };
}
