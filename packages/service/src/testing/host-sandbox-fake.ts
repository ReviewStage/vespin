import type { SandboxService } from "@repo/sandbox";
import { Effect } from "effect";
import type { HostSandboxService } from "../agents/machine/host-sandbox.js";

export function hostSandboxOver(sandbox: SandboxService): HostSandboxService {
  return {
    ...sandbox,
    ownDriveStands: (name) => Effect.map(sandbox.get(name), (found) => found !== undefined),
    deleteDrive: (name) => sandbox.delete(name),
    updateNetworkPolicy: () => Effect.void,
  };
}
