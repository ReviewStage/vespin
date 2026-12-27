import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Worker } from "node:worker_threads";
import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { Effect, Layer } from "effect";
import { PRODUCT_PLATFORM } from "../../../packages/features/src/analytics/index.js";
import {
  DESKTOP_COLLECTIONS_BUDGET_BYTES,
  DESKTOP_HELD_ROWS,
  keptCollectionsOver,
} from "../../../packages/host/src/kept-sqlite.js";
import {
  portedKeptStore,
  type SpawnKeptStoreProcess,
} from "../../../packages/host/src/kept-sqlite-remote.js";
import { LocalDatabaseDriver } from "../../../packages/host/src/local-database.js";
import { nodeSqliteDriverLayer } from "../../../packages/host/src/node/index.js";
import { DEVICE_KEPT_KINDS } from "../../../packages/host/src/sync-switches.js";
import type { MainProcessAsk } from "./account.js";
import { firstSync } from "./client.js";

const threadSpawn: SpawnKeptStoreProcess = (listeners) => {
  const thread = new Worker(new URL("./kept-sqlite-thread.mjs", import.meta.url));

  thread.on("message", listeners.onMessage);
  thread.on("exit", listeners.onExit);

  return {
    send: (message) => thread.postMessage(message),
    kill: () => {
      void thread.terminate();
    },
  };
};

const machine = Layer.mergeAll(
  NodeFileSystem.layer,
  NodePath.layer,
  Layer.effect(
    LocalDatabaseDriver,
    Effect.map(LocalDatabaseDriver, (driver) => ({
      ...driver,
      collections: {
        open: async (file: string) =>
          keptCollectionsOver(
            await portedKeptStore(threadSpawn, file, DESKTOP_COLLECTIONS_BUDGET_BYTES),
          ),
        kept: DEVICE_KEPT_KINDS,
        heldRows: DESKTOP_HELD_ROWS,
      },
    })),
  ).pipe(Layer.provide(nodeSqliteDriverLayer)),
);

// SAFETY: `run.ts` starts this process with the asked run as its one argument.
const asked = JSON.parse(process.argv[2] ?? "") as MainProcessAsk;

const stateRoot = mkdtempSync(path.join(tmpdir(), "first-sync-"));

try {
  const synced = await Effect.runPromise(
    firstSync({ ...asked, stateRoot, platform: PRODUCT_PLATFORM.DESKTOP }).pipe(
      Effect.provide(machine),
    ),
  );

  await new Promise<void>((resolve, reject) => {
    if (process.send === undefined) {
      reject(new Error("the main process is started by run.ts, which hears its result"));

      return;
    }

    process.send(synced, (failed: Error | null) => (failed === null ? resolve() : reject(failed)));
  });
} finally {
  rmSync(stateRoot, { recursive: true, force: true });
}

process.exit(0);
