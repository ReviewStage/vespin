// @vitest-environment jsdom

import { ALWAYS_ALLOW } from "@repo/features/agent-approval-model";
import {
  AGENT_PERMISSION_MODE,
  APPROVAL_ANSWER,
  type ApprovalAnswer,
} from "@repo/features/agent-approval-wire";
import {
  AGENT_KIND,
  AGENT_RUNTIME,
  AGENT_STATUS,
  type AgentSummary,
} from "@repo/features/agent-wire";
import { REPLAY_PRIVATE } from "@repo/ui/session-replay-marks";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { withQueryClient } from "../testing/copy-feedback.js";
import { agentsControl } from "../testing/tasks-control.js";
import type { AgentModeControl } from "./agent-approvals.js";
import { useAgentBox } from "./agent-box.js";
import { ApprovalConfirmation } from "./approval-actions.js";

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

test("a waiting approval is a named card that masks what the agent wrote and answers on a press", () => {
  const answers: ApprovalAnswer[] = [];
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  act(() =>
    root.render(
      createElement(ApprovalConfirmation, {
        about: "Runs Ada's tests",
        command: "ada-cli *",
        offer: ALWAYS_ALLOW.AGENT,
        note: () => "Why not?",
        onAnswer: (answer) => answers.push(answer),
      }),
    ),
  );

  const card = document.querySelector("section");
  const name = document.getElementById(card?.getAttribute("aria-labelledby") ?? "");
  expect(name?.textContent).toBe("Waiting for approval");

  const buttons = [...document.querySelectorAll("button")];
  expect(buttons.map((button) => button.textContent)).toEqual([
    "Deny",
    "Always allow ada-cli *",
    "Allow",
  ]);

  act(() => buttons[2]?.click());
  act(() => buttons[1]?.click());
  expect(answers).toEqual([APPROVAL_ANSWER.ALLOW, APPROVAL_ANSWER.ALLOW_FOR_AGENT]);

  for (const masked of document.querySelectorAll(`.${REPLAY_PRIVATE}`)) masked.remove();
  expect(document.body.textContent).not.toMatch(/ada/iu);

  act(() => buttons[0]?.click());
  expect(card?.textContent).toContain("Why not?");
  expect(card?.querySelector("button")).toBeNull();
});
