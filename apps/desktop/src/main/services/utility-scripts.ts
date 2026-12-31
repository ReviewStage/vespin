import path from "node:path";
import type { WireBoundaryInput } from "@repo/wire";
import { utilityProcess } from "electron";
import type { SpawnHostScript } from "../../host/host-scripts";

export function utilityScripts(resourceDirectory: string): SpawnHostScript {
  return ({ entry, name }) =>
    (listeners) => {
      const child = utilityProcess.fork(path.join(resourceDirectory, entry), [], {
        serviceName: name,
      });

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
