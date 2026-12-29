const HOST_THREAD_KEY = "app.host.thread";

const WORKER = "worker";

export function hostRunsInWorker(storage: Pick<Storage, "getItem">): boolean {
  try {
    return storage.getItem(HOST_THREAD_KEY) === WORKER && "Worker" in globalThis;
  } catch {
    return false;
  }
}

export function chooseHostInWorker(
  storage: Pick<Storage, "setItem" | "removeItem">,
  on: boolean,
): void {
  if (on) storage.setItem(HOST_THREAD_KEY, WORKER);
  else storage.removeItem(HOST_THREAD_KEY);
}
