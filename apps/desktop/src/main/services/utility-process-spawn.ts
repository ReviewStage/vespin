import path from "node:path";
import type { SpawnAskedProcess } from "@repo/host/process-asking";
import type { WireBoundaryInput } from "@repo/wire";
import { utilityProcess } from "electron";

export function utilityProcessSpawn<Request>(
  resourceDirectory: string,
  entry: string,
  serviceName: string,
): SpawnAskedProcess<Request> {
  return (listeners) => {
    const child = utilityProcess.fork(path.join(resourceDirectory, entry), [], { serviceName });

    child.on("message", (message: WireBoundaryInput) => listeners.onMessage(message));
    child.on("exit", () => listeners.onExit());

    return {
      send: (message) => child.postMessage(message),
      kill: () => {
        child.kill();
      },
    };
  };
}
