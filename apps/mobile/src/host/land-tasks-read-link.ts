// land-tasks-read-link.ts -- the fixture's link (`vespin://fixture/land-tasks-read`) that lands Home's held task read (`-holdTasksRead`), handed from the link to the fixture host, so a flow lands the read where it stands rather than on a clock.

import { launchHoldsTasksRead } from "./launch-arguments.js";

/** The link's path, its scheme and leading slashes cut. */
const LAND_TASKS_READ_PATH = "fixture/land-tasks-read";

/** A scheme's prefix and the slashes after it. */
const SCHEME_PREFIX = /^[a-z][a-z0-9+.-]*:\/\/\/*/iu;

/** Where the fixture host lands the held read, while it holds one. */
let land: (() => void) | undefined;

/** Whether the link came before the fixture host held a read to land, so it lands on holding. */
let asked = false;

/**
 * Whether `path`, the whole address that opened the app, is the fixture's
 * land link on a launch that holds the read. Note that any other launch
 * reads it as it would any route, so the link means nothing outside the
 * flow that holds the read.
 */
export function landsTasksRead(path: string): boolean {
  return (
    launchHoldsTasksRead() &&
    path.replace(SCHEME_PREFIX, "").replace(/\/+$/u, "") === LAND_TASKS_READ_PATH
  );
}

/** Lands the held read, now or as the fixture host holds it. */
export function askLandTasksRead(): void {
  asked = true;
  land?.();
}

/** Lands the held read through `then` as the link asks, at once where it asked already; answers the way to stop. */
export function onLandTasksRead(then: () => void): () => void {
  land = then;

  if (asked) then();

  return () => {
    land = undefined;
  };
}
