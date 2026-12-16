import type { CommandEnv } from "./command-line.js";
import type { SandboxService } from "./sandbox.js";

export function standingEnvSandbox(sandbox: SandboxService, standing: CommandEnv): SandboxService {
  return {
    ...sandbox,
    run: (target, ask) => sandbox.run(target, { ...ask, env: { ...standing, ...ask.env } }),
    start: (target, ask) => sandbox.start(target, { ...ask, env: { ...standing, ...ask.env } }),
  };
}
