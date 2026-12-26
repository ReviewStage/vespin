// @vitest-environment jsdom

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
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { withQueryClient } from "../testing/copy-feedback.js";
import { agentsControl } from "../testing/tasks-control.js";
import {
  type AgentModeControl,
  ApprovalsProvider,
  type ApprovalView,
  useCallHeld,
} from "./agent-approvals.js";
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

function HeldCallProbe(): ReactNode {
  const held = useCallHeld("call");

  return createElement("div", null, held?.status, held?.confirmation);
}

test("a waiting approval is a named card that masks what the agent wrote, answers on a press, and goes once answered", () => {
  const answers: ApprovalAnswer[] = [];

  const ask: ApprovalView = {
    approval: {
      id: "3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b",
      toolUseId: "call",
      toolName: "Bash",
      title: "Run a command",
      description: "Runs Ada's tests",
      input: { command: "ada-cli test" },
      askedAt: 1,
      commandPrefix: ["ada-cli"],
    },
    answering: undefined,
    settled: undefined,
    error: undefined,
    onAnswer: (answer) => answers.push(answer),
  };

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);

  const draw = (view: ApprovalView) =>
    act(() =>
      root.render(
        withQueryClient(
          createElement(ApprovalsProvider, {
            asks: [view],
            children: createElement(HeldCallProbe),
          }),
        ),
      ),
    );

  draw(ask);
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

  const recorded = document.body.cloneNode(true);

  if (!(recorded instanceof HTMLElement)) throw new Error("The body cloned as no element.");
  expect(recorded.textContent).toContain("Runs Ada's tests");

  for (const masked of recorded.querySelectorAll(`.${REPLAY_PRIVATE}`)) masked.remove();
  expect(recorded.textContent).not.toMatch(/ada/iu);

  draw({ ...ask, settled: "Allowed" });
  expect(document.querySelector("section")).toBeNull();
  expect(document.body.textContent).toBe("Allowed");
});
