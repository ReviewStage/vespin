import type { SandboxService } from "@repo/sandbox";
import { Effect } from "effect";
import type { HostSandboxService } from "../agents/machine/host-sandbox.js";

export function hostSandboxOver(sandbox: SandboxService): HostSandboxService {
  return {
    ...sandbox,
    pinnedImage: Effect.succeedNone,
    ownDriveStands: (name) => Effect.map(sandbox.get(name), (found) => found !== undefined),
    deleteDrive: (name) => sandbox.delete(name),
    updateNetworkPolicy: () => Effect.void,
    seedBuilderOpened: () => Effect.die(new Error("a host fake builds no workspace seed")),
    seedPublished: () => Effect.die(new Error("a host fake publishes no workspace seed")),
    seedDeleted: () => Effect.die(new Error("a host fake deletes no workspace seed")),
  };
}
