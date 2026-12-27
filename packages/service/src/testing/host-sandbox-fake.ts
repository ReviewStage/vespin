import type { SandboxService } from "@repo/sandbox";
import { Effect } from "effect";
import type { HostSandboxService } from "../agents/machine/host-sandbox.js";

export function hostSandboxOver(sandbox: SandboxService): HostSandboxService {
  return {
    ...sandbox,
    pinnedImage: Effect.succeedNone,
    seedBuilderOpened: () => Effect.die(new Error("a host fake builds no workspace seed")),
    seedBuilderDeleted: () => Effect.die(new Error("a host fake deletes no seed builder")),
    seedPublished: () => Effect.die(new Error("a host fake publishes no workspace seed")),
    seedDeleted: () => Effect.die(new Error("a host fake deletes no workspace seed")),
  };
}
