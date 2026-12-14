import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import { AGENT_KIND, AGENT_RUNTIME } from "@repo/features/agent-wire";
import { expect, it } from "vitest";
import { agentModeSelection, agentSwitchPermissionMode } from "./agent-mode.js";

it("offers no permission-mode picker for a Manager even when stored asking, while a coding agent keeps its modes", () => {
  const asking = {
    runtime: AGENT_RUNTIME.CLAUDE_CODE,
    permissionMode: AGENT_PERMISSION_MODE.ASK,
  } as const;

  const manager = agentModeSelection({ kind: AGENT_KIND.MANAGER, ...asking });
  const coder = agentModeSelection(asking);
  const defaultCoder = agentModeSelection({ runtime: AGENT_RUNTIME.CLAUDE_CODE });
  const withoutRuntime = agentModeSelection({ permissionMode: AGENT_PERMISSION_MODE.ASK });

  expect(manager).toBeUndefined();
  expect(coder?.mode).toBe(AGENT_PERMISSION_MODE.ASK);
  expect(coder?.modes.length).toBeGreaterThan(1);
  expect(defaultCoder?.mode).toBe(AGENT_PERMISSION_MODE.FULL_ACCESS);
  expect(withoutRuntime).toBeUndefined();
});

it("treats a Manager as Full access for model switching, while a coding agent keeps its stored permission mode", () => {
  expect(
    agentSwitchPermissionMode({
      kind: AGENT_KIND.MANAGER,
      permissionMode: AGENT_PERMISSION_MODE.ASK,
    }),
  ).toBeUndefined();

  expect(
    agentSwitchPermissionMode({
      permissionMode: AGENT_PERMISSION_MODE.ASK,
    }),
  ).toBe(AGENT_PERMISSION_MODE.ASK);
});
