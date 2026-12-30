import { usePressAway } from "@repo/ui";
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

const MAIN_PANE = "main.desktop-main";

const OPEN_POPUP = '[role="menu"], [data-base-ui-portal] :is([data-open], [data-ending-style])';

const NO_LAYER = { current: null };

const NONE: readonly ScreenSnapshot[] = [];

const snapshots = new Store(NONE);

let drawn: Place | undefined;

let generation = 0;

let reaches: (place: Place) => boolean = () => false;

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

function coveredByPopup(): boolean {
  return overlayHoldsKeyboard() || document.querySelector(OPEN_POPUP) !== null;
}

function snapScreen(): void {
  const place = drawn;
  const { captureScreen } = appPlatform();

  if (place === undefined || captureScreen === undefined || coveredByPopup()) return;
  const pane = document.querySelector(MAIN_PANE)?.getBoundingClientRect();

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
        if (generation !== asked || capturedAt >= changedAt || !reaches(place)) return;
        keep(place, `data:image/jpeg;base64,${jpeg}`);
      },
      () => undefined,
    )
    .finally(() => changes.disconnect());
}

function snapOnChord(event: KeyboardEvent): void {
  if (!event.repeat && (event.metaKey || event.ctrlKey)) snapScreen();
}

function snapOnLeavingPane(event: PointerEvent): void {
  const { target, relatedTarget } = event;
  const pane = document.querySelector(MAIN_PANE);

  if (pane === null || !(target instanceof Node) || !pane.contains(target)) return;

  if (!(relatedTarget instanceof Node) || !pane.contains(relatedTarget)) snapScreen();
}

export function useScreenSnapshot(place: Place): string | undefined {
  return useSelector(
    snapshots,
    (held) => held.find((each) => sameScreen(each.place, place) && reaches(each.place))?.picture,
  );
}

export function useScreenSnapshots({
  place,
  routed,
  reachable,
}: {
  place: Place | undefined;
  routed: RoutedPlace | undefined;
  reachable: (place: Place) => boolean;
}): void {
  const captured = appPlatform().captureScreen !== undefined && !NEVER_CAPTURED.has(routed);
  const shown = captured ? place : undefined;
  const capturing = shown !== undefined;
  const reachesNow = useSteadyDoor(reachable);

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

  usePressAway(NO_LAYER, () => null, { onPressAway: capturing ? snapScreen : undefined });

  useEffect(() => {
    if (!capturing) return undefined;

    window.addEventListener("keydown", snapOnChord, true);
    window.addEventListener("pointerout", snapOnLeavingPane, true);

    return () => {
      window.removeEventListener("keydown", snapOnChord, true);
      window.removeEventListener("pointerout", snapOnLeavingPane, true);
    };
  }, [capturing]);

  useEffect(() => {
    reaches = reachesNow;
  }, [reachesNow]);

  useEffect(() => onDrawnThemeChange(forgetScreenSnapshots), []);
}
