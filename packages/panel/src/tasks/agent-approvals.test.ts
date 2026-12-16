// @vitest-environment jsdom

import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import { AGENT_KIND, AGENT_RUNTIME, type AgentSummary } from "@repo/features/agent-wire";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import type { AgentActAnswer } from "../act.js";
import { type AgentModeControl, useAgentPermissionMode } from "./agent-approvals.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
});

type Subject = Pick<AgentSummary, "id" | "runtime" | "permissionMode" | "kind">;

function modeControlOf(agent: Subject): AgentModeControl | undefined {
  let control: AgentModeControl | undefined;

  function Probe(): null {
    control = useAgentPermissionMode({
      agent,
      write: () => new Promise<AgentActAnswer>(() => undefined),
    });

    return null;
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  act(() => root.render(createElement(Probe)));

  return control;
}

test("a Manager offers no permission mode, even one stored asking, while a coding agent still offers its own", () => {
  const asking = {
    runtime: AGENT_RUNTIME.CLAUDE_CODE,
    permissionMode: AGENT_PERMISSION_MODE.ASK,
  } as const;

  const manager = modeControlOf({ id: "manager", kind: AGENT_KIND.MANAGER, ...asking });
  const coder = modeControlOf({ id: "coder", ...asking });

  expect(manager).toBeUndefined();
  expect(coder?.mode).toBe(AGENT_PERMISSION_MODE.ASK);
});
