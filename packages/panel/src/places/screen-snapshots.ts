import { onDrawnThemeChange } from "@repo/ui/appearance";
import { Store, useSelector } from "@tanstack/react-store";
import { useEffect, useLayoutEffect } from "react";
import { overlayHoldsKeyboard } from "../app-commands.js";
import { appPlatform } from "../app-platform.js";
import { useSteadyDoor } from "../steady-door.js";
import { ROUTED_PLACE, type RoutedPlace } from "./routed-places.js";
import { type Place, sameScreen } from "./window-steps.js";

interface ScreenSnapshot {
  readonly place: Place;
  readonly picture: string;
}

const SNAPSHOTS_KEPT = 8;

const NEVER_CAPTURED: ReadonlySet<RoutedPlace | undefined> = new Set([
  ROUTED_PLACE.SETTINGS,
  ROUTED_PLACE.ADMIN,
]);

const NONE: readonly ScreenSnapshot[] = [];

const snapshots = new Store(NONE);

let drawn: Place | undefined;

let generation = 0;

export function forgetScreenSnapshots(): void {
  generation += 1;
  snapshots.setState(() => NONE);
}

function keep(place: Place, picture: string): void {
  snapshots.setState((held) =>
    [{ place, picture }, ...held.filter((each) => !sameScreen(each.place, place))].slice(
      0,
      SNAPSHOTS_KEPT,
    ),
  );
}

export function snapScreen(): void {
  const place = drawn;
  const { captureScreen } = appPlatform();

  if (place === undefined || captureScreen === undefined || overlayHoldsKeyboard()) return;
  const pane = document.querySelector("main.desktop-main")?.getBoundingClientRect();

  if (pane === undefined || pane.width === 0 || pane.height === 0) return;
  const asked = generation;
  let changedAt = Number.POSITIVE_INFINITY;

  const changes = new MutationObserver(() => {
    changedAt = Date.now();
    changes.disconnect();
  });

  changes.observe(document.body, { subtree: true, childList: true, attributes: true });

  void captureScreen({ x: pane.x, y: pane.y, width: pane.width, height: pane.height })
    .then(
      ({ jpeg, capturedAt }) => {
        if (generation !== asked || capturedAt >= changedAt) return;
        keep(place, `data:image/jpeg;base64,${jpeg}`);
      },
      () => undefined,
    )
    .finally(() => changes.disconnect());
}

export function useScreenSnapshot(place: Place): string | undefined {
  return useSelector(
    snapshots,
    (held) => held.find((each) => sameScreen(each.place, place))?.picture,
  );
}

export function useScreenSnapshots({
  place,
  routed,
  reachable,
  standing,
  subscribe,
}: {
  place: Place | undefined;
  routed: RoutedPlace | undefined;
  reachable: (place: Place) => boolean;
  standing: () => Place | undefined;
  subscribe: (listener: () => void) => () => void;
}): void {
  const standingNow = useSteadyDoor(standing);
  const shown = NEVER_CAPTURED.has(routed) ? undefined : place;

  useLayoutEffect(() => {
    if (shown === undefined) return undefined;

    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        drawn = shown;
      });
    });

    return () => {
      cancelAnimationFrame(frame);
      drawn = undefined;
    };
  }, [shown]);

  useEffect(
    () =>
      subscribe(() => {
        const next = standingNow();

        if (drawn !== undefined && next !== undefined && !sameScreen(drawn, next)) snapScreen();
      }),
    [subscribe, standingNow],
  );

  useEffect(() => {
    snapshots.setState((held) => {
      const left = held.filter((each) => reachable(each.place));

      return left.length === held.length ? held : left;
    });
  });

  useEffect(() => onDrawnThemeChange(forgetScreenSnapshots), []);
}
