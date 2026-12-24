import type { SandboxService } from "../sandbox.js";
import type { SandboxProvider } from "./sandbox-provider.js";

export function computeSandboxProvider(sandbox: SandboxService): SandboxProvider {
  return {
    name: sandbox.provider,
    create: sandbox.create,
    find: sandbox.get,
    start: sandbox.resume,
    stop: sandbox.pause,
    destroy: sandbox.delete,
    run: sandbox.run,
    writeFiles: sandbox.writeFiles,
    readFile: sandbox.readFile,
    openPort: sandbox.route,
    snapshot: sandbox.capabilities.snapshot ? sandbox.snapshot : undefined,
  };
}
