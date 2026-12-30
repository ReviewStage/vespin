import path from "node:path";
import { Worker } from "node:worker_threads";
import { PRODUCT_NAME } from "@repo/features/product-name";
import type { SpawnAskedProcess } from "@repo/host/process-asking";
import type { WireBoundaryInput } from "@repo/wire";

export const HOST_SCRIPT = {
  KEPT_COLLECTIONS: { entry: "kept-collections.js", name: `${PRODUCT_NAME} Kept Collections` },
  MIRROR_MATCHING: { entry: "mirror-match.js", name: `${PRODUCT_NAME} Mirror Matching` },
  CODE_COLORING: { entry: "task-code.mjs", name: `${PRODUCT_NAME} Code Coloring` },
} as const;

type HostScript = (typeof HOST_SCRIPT)[keyof typeof HOST_SCRIPT];

export type SpawnHostScript = <Request>(script: HostScript) => SpawnAskedProcess<Request>;

export function threadScripts(resourceDirectory: string): SpawnHostScript {
  return ({ entry, name }) =>
    (listeners) => {
      const thread = new Worker(path.join(resourceDirectory, entry), { name });

      thread.on("message", (message: WireBoundaryInput) => listeners.onMessage(message));
      thread.on("error", (error) => console.error(`${name} failed.`, error));
      thread.on("exit", () => listeners.onExit());

      return {
        send: (message) => thread.postMessage(message),
        kill: () => void thread.terminate(),
      };
    };
}
