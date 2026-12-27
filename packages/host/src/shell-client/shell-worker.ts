import { Deferred, Effect, Exit, ManagedRuntime, SubscriptionRef } from "effect";
import type { AppStateRead, TaskListRowsWanted } from "../app-state.js";
import type { AppBridge } from "../bridge.js";
import { FILES_KEY, memoryStorage } from "../web-store/local-storage-file-system.js";
import { KEPT_MEMORY_KEYS } from "../web-store/web-kept-collections.js";
import { webStoreLayer } from "../web-store/web-store-layer.js";
import { type ShellClient, ShellClientTag, shellClientLayer } from "./compose-shell-client.js";
import { type PortEnd, shellDoors } from "./shell-port.js";
import type { ShellState } from "./shell-state.js";

const TOLD = {
  START: "start",
  SHELL: "shell",
  FOCUS: "focus",
  DRAWN: "drawn",
  READ: "read",
  PAGE: "page",
  ROWS: "rows",
} as const;

const HEARD = {
  READY: "ready",
  FAILED: "failed",
  STATE: "state",
  STORED: "stored",
  REPORT: "report",
} as const;

type StoredItem = readonly [key: string, value: string | null];

type Told =
  | {
      readonly kind: typeof TOLD.START;
      readonly serviceBaseUrl: string;
      readonly shell: ShellState;
      readonly stored: readonly StoredItem[];
      readonly acts: MessagePort;
      readonly service: MessagePort;
    }
  | { readonly kind: typeof TOLD.SHELL; readonly shell: ShellState }
  | { readonly kind: typeof TOLD.FOCUS; readonly focused: boolean }
  | { readonly kind: typeof TOLD.DRAWN }
  | { readonly kind: typeof TOLD.READ; readonly id: number }
  | { readonly kind: typeof TOLD.PAGE; readonly ask: number }
  | { readonly kind: typeof TOLD.ROWS; readonly ask: number; readonly wanted: TaskListRowsWanted };

type Heard =
  | { readonly kind: typeof HEARD.READY }
  | { readonly kind: typeof HEARD.FAILED; readonly message: string }
  | { readonly kind: typeof HEARD.STATE; readonly id: number; readonly read: AppStateRead }
  | { readonly kind: typeof HEARD.STORED; readonly item: StoredItem }
  | { readonly kind: typeof HEARD.REPORT; readonly message: string };

export interface WorkerLine {
  readonly post: (message: Told | Heard, transfer?: readonly Transferable[]) => void;
  readonly onMessage: (listener: (message: Told | Heard) => void) => void;
}

interface MessageTarget extends Pick<EventTarget, "addEventListener"> {
  readonly postMessage: (message: Told | Heard, options: StructuredSerializeOptions) => void;
}

export function workerLine(target: MessageTarget): WorkerLine {
  return {
    post: (message, transfer = []) => target.postMessage(message, { transfer: [...transfer] }),
    onMessage: (listener) =>
      target.addEventListener("message", (event) => {
        if (event instanceof MessageEvent) listener(event.data);
      }),
  };
}

const STORED_KEYS = [FILES_KEY, ...KEPT_MEMORY_KEYS];

type ShellWorkerBridge = Pick<AppBridge, "requestAppState" | "pageTaskList" | "wantTaskListRows">;

export interface ShellWorker {
  readonly ready: Promise<void>;
  readonly bridge: ShellWorkerBridge;
  readonly tellShell: (shell: ShellState) => void;
  readonly tellFocus: (focused: boolean) => void;
  readonly drawn: () => void;
  readonly failed: (error: Error) => void;
}

export interface ShellWorkerStart {
  readonly line: WorkerLine;
  readonly storage: Storage;
  readonly serviceBaseUrl: string;
  readonly shell: ShellState;
  readonly acts: MessagePort;
  readonly service: MessagePort;
  readonly report: (message: string) => void;
}

export function startShellWorker(start: ShellWorkerStart): ShellWorker {
  const { line, storage, serviceBaseUrl, shell, acts, service, report } = start;
  const ready = Promise.withResolvers<void>();
  const reads = new Map<number, PromiseWithResolvers<AppStateRead>>();
  let asked = 0;

  const failed = (error: Error) => {
    ready.reject(error);

    for (const read of reads.values()) read.reject(error);
    reads.clear();
  };

  line.onMessage((message) => {
    // SAFETY: the window's own worker, built with it, posts only these.
    const heard = message as Heard;

    switch (heard.kind) {
      case HEARD.READY:
        ready.resolve();

        return;
      case HEARD.FAILED:
        failed(new Error(heard.message));

        return;

      case HEARD.STATE:
        reads.get(heard.id)?.resolve(heard.read);
        reads.delete(heard.id);

        return;

      case HEARD.STORED: {
        const [key, value] = heard.item;

        if (value === null) storage.removeItem(key);
        else storage.setItem(key, value);

        return;
      }

      case HEARD.REPORT:
        report(heard.message);
    }
  });

  line.post(
    {
      kind: TOLD.START,
      serviceBaseUrl,
      shell,
      stored: STORED_KEYS.map((key) => [key, storage.getItem(key)]),
      acts,
      service,
    },
    [acts, service],
  );

  return {
    ready: ready.promise,
    bridge: {
      requestAppState: () => {
        const read = Promise.withResolvers<AppStateRead>();
        const id = ++asked;
        reads.set(id, read);
        line.post({ kind: TOLD.READ, id });

        return read.promise;
      },
      pageTaskList: (ask) => line.post({ kind: TOLD.PAGE, ask }),
      wantTaskListRows: (ask, wanted) => line.post({ kind: TOLD.ROWS, ask, wanted }),
    },
    tellShell: (told) => line.post({ kind: TOLD.SHELL, shell: told }),
    tellFocus: (focused) => line.post({ kind: TOLD.FOCUS, focused }),
    drawn: () => line.post({ kind: TOLD.DRAWN }),
    failed,
  };
}

function toldStorage(line: WorkerLine, stored: readonly StoredItem[]): Storage {
  const items = memoryStorage();

  for (const [key, value] of stored) if (value !== null) items.setItem(key, value);

  return {
    get length() {
      return items.length;
    },
    clear: () => {
      for (const key of STORED_KEYS) line.post({ kind: HEARD.STORED, item: [key, null] });
      items.clear();
    },
    getItem: items.getItem,
    key: items.key,
    removeItem: (key) => {
      items.removeItem(key);
      line.post({ kind: HEARD.STORED, item: [key, null] });
    },
    setItem: (key, value) => {
      items.setItem(key, value);
      line.post({ kind: HEARD.STORED, item: [key, value] });
    },
  };
}

export function messagePortEnd(port: MessagePort): PortEnd {
  return {
    post: (message) => port.postMessage(message),
    onMessage: (listener) => port.addEventListener("message", (event) => listener(event.data)),
    onClose: (then) => port.addEventListener("close", then, { once: true }),
  };
}

export function runShellWorker(line: WorkerLine): void {
  let client: ShellClient | undefined;
  let shell: SubscriptionRef.SubscriptionRef<ShellState> | undefined;
  const drawn = Deferred.makeUnsafe<void>();
  const focusHeard = new Set<(focused: boolean) => void>();
  let focused = false;

  const open = async (start: Extract<Told, { readonly kind: typeof TOLD.START }>) => {
    const following = Effect.runSync(SubscriptionRef.make(start.shell));
    shell = following;
    const storage = toldStorage(line, start.stored);
    const doors = shellDoors(messagePortEnd(start.service), start.serviceBaseUrl);
    start.service.start();

    const runtime = ManagedRuntime.make(
      shellClientLayer({
        shell: following,
        doors,
        serviceBaseUrl: start.serviceBaseUrl,
        storage,
        store: webStoreLayer(storage),
        drawn: Deferred.await(drawn),
        onFocusChanged: (listener) => {
          focusHeard.add(listener);

          if (focused) listener(true);

          return () => {
            focusHeard.delete(listener);
          };
        },
        port: start.acts,
        report: (message) => line.post({ kind: HEARD.REPORT, message }),
      }),
    );

    client = await runtime.runPromise(ShellClientTag);
    line.post({ kind: HEARD.READY });
  };

  line.onMessage((message) => {
    // SAFETY: the window that started this worker, built with it, posts only these.
    const told = message as Told;

    switch (told.kind) {
      case TOLD.START:
        open(told).catch((error) => {
          line.post({
            kind: HEARD.FAILED,
            message: error instanceof Error ? error.message : String(error),
          });
        });

        return;
      case TOLD.SHELL:
        if (shell !== undefined) Effect.runSync(SubscriptionRef.set(shell, told.shell));

        return;
      case TOLD.FOCUS:
        focused = told.focused;

        for (const listener of [...focusHeard]) listener(focused);

        return;
      case TOLD.DRAWN:
        Deferred.doneUnsafe(drawn, Exit.void);

        return;
      case TOLD.READ:
        void client
          ?.requestAppState()
          .then((read) => line.post({ kind: HEARD.STATE, id: told.id, read }));

        return;
      case TOLD.PAGE:
        client?.pageTaskList(told.ask);

        return;
      case TOLD.ROWS:
        client?.wantTaskListRows(told.ask, told.wanted);
    }
  });
}
