import type { SandboxService } from "./sandbox.js";

export function namespacedSandbox(sandbox: SandboxService, namespace: string): SandboxService {
  const labeled = (label: string) => `${namespace}${label}`;

  return {
    ...sandbox,
    create: (ask) => sandbox.create({ ...ask, label: labeled(ask.label) }),
    getOrCreate: (ask) => sandbox.getOrCreate({ ...ask, label: labeled(ask.label) }),
  };
}
