// @vitest-environment jsdom

import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import {
  AGENT_KIND,
  AGENT_RUNTIME,
  AGENT_STATUS,
  type AgentSummary,
} from "@repo/features/agent-wire";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { withQueryClient } from "../testing/copy-feedback.js";
import { agentsControl } from "../testing/tasks-control.js";
import type { AgentModeControl } from "./agent-approvals.js";
import { useAgentBox } from "./agent-box.js";

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
});

const AGENTS = agentsControl();

function composerModeOf(agent: AgentSummary): AgentModeControl | undefined {
  let control: AgentModeControl | undefined;

  function Probe(): null {
    control = useAgentBox({ agentId: agent.id, agent, agents: AGENTS }).mode;

    return null;
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  act(() => root.render(withQueryClient(createElement(Probe))));

  return control;
}

test("a Manager's composer offers no permission mode, even one stored asking, while a coding agent's offers its own", () => {
  const asking: AgentSummary = {
    id: "coder",
    taskId: null,
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    title: "Coder",
    createdAt: 1,
    status: AGENT_STATUS.COMPLETED,
    turnId: null,
    runtime: AGENT_RUNTIME.CLAUDE_CODE,
    permissionMode: AGENT_PERMISSION_MODE.ASK,
  };

  const manager = composerModeOf({ ...asking, id: "manager", kind: AGENT_KIND.MANAGER });
  const coder = composerModeOf(asking);

  expect(manager).toBeUndefined();
  expect(coder?.mode).toBe(AGENT_PERMISSION_MODE.ASK);
});
