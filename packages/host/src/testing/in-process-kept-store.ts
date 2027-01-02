import type { WireBoundaryInput } from "@repo/wire";
import type { Context } from "effect";
import type { SqlitePrimitives } from "../kept-sqlite.js";
import type {
  KeptStoreAnswer,
  KeptStoreRequest,
  SpawnKeptStoreProcess,
} from "../kept-sqlite-remote.js";
import { serveKeptStore } from "../kept-sqlite-worker.js";
import type { StorageTelemetry } from "../storage-telemetry.js";

function cloned(message: KeptStoreAnswer | KeptStoreRequest): WireBoundaryInput {
  // SAFETY: what crosses a process's port is a structured clone of what was posted, as here.
  return structuredClone(message) as WireBoundaryInput;
}

export const inProcessOver =
  (
    open: (file: string, telemetry: StorageTelemetry) => SqlitePrimitives,
    services?: Context.Context<never>,
  ): SpawnKeptStoreProcess =>
  (parent) => {
    let heard: ((message: WireBoundaryInput) => void) | undefined;
    let killed = false;

    serveKeptStore(
      {
        onMessage: (listener) => {
          heard = listener;
        },
        postMessage: (message) => queueMicrotask(() => parent.onMessage(cloned(message))),
      },
      open,
      services,
    );

    return {
      send: (message) => {
        if (!killed) queueMicrotask(() => heard?.(cloned(message)));
      },
      kill: () => {
        killed = true;
        parent.onExit();
      },
    };
  };
