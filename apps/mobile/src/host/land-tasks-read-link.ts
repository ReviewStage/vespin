const LAND_TASKS_READ_PATH = "fixture/land-tasks-read";

const SCHEME_PREFIX = /^[a-z][a-z0-9+.-]*:\/\/\/*/iu;

let land: (() => void) | undefined;

let asked = false;

export function landsTasksRead(path: string): boolean {
  return path.replace(SCHEME_PREFIX, "").replace(/\/+$/u, "") === LAND_TASKS_READ_PATH;
}

export function askLandTasksRead(): void {
  asked = true;
  land?.();
}

export function onLandTasksRead(then: () => void): () => void {
  land = then;

  if (asked) then();

  return () => {
    land = undefined;
  };
}
