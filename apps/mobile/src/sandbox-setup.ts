import type { WorkspaceSandboxSetupAnswer } from "@repo/features/workspace-sandbox-setup-wire";
import { sandboxSetupQuery, useLiveRead } from "@repo/host/react";
import type { SectionRead } from "./variables-section.js";
import { heldSectionRead } from "./workspace-variables.js";

export function useSandboxSetup(workspaceId: string): SectionRead<WorkspaceSandboxSetupAnswer> {
  const { held, retry } = useLiveRead(sandboxSetupQuery(workspaceId));

  return heldSectionRead(held, () => void retry());
}
