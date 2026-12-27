import { expect, it } from "vitest";
import { AGENT_PERMISSION_MODE } from "./agent-approval-wire.js";
import { agentModeSelection, composerModeSelection } from "./agent-runtime-modes.js";
import { AGENT_KIND, AGENT_RUNTIME } from "./agent-wire.js";

it("offers a Manager its harness's modes in its settings and none in its composer, while a coding agent's composer keeps its own", () => {
  const asking = {
    runtime: AGENT_RUNTIME.CLAUDE_CODE,
    permissionMode: AGENT_PERMISSION_MODE.ASK,
  } as const;

  const manager = { kind: AGENT_KIND.MANAGER, ...asking };

  expect(agentModeSelection(manager)).toEqual({
    mode: AGENT_PERMISSION_MODE.ASK,
    modes: [
      AGENT_PERMISSION_MODE.ASK,
      AGENT_PERMISSION_MODE.AUTO,
      AGENT_PERMISSION_MODE.FULL_ACCESS,
    ],
  });
  expect(agentModeSelection({ ...manager, runtime: AGENT_RUNTIME.CURSOR })?.modes).toHaveLength(2);
  expect(agentModeSelection({ runtime: AGENT_RUNTIME.CLAUDE_CODE })?.mode).toBe(
    AGENT_PERMISSION_MODE.FULL_ACCESS,
  );
  expect(agentModeSelection({ permissionMode: AGENT_PERMISSION_MODE.ASK })).toBeUndefined();

  expect(composerModeSelection(manager)).toBeUndefined();
  expect(composerModeSelection(asking)).toEqual(agentModeSelection(asking));
});
