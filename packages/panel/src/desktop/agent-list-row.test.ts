// @vitest-environment jsdom

import assert from "node:assert/strict";
import { AGENT_CALL_FAILURE, type SendingMessage } from "@repo/features/agent-view";
import { AGENT_STATUS, type AgentSummary } from "@repo/features/agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { OWN_TRANSCRIPT } from "@repo/host/app-state";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test } from "vitest";
import { listedRowSubject } from "../tasks/agent-ref.js";
import { stateWith } from "../testing/app-state.js";
import { withQueryClient, writeAppState } from "../testing/copy-feedback.js";
import { agentsControl } from "../testing/tasks-control.js";
import { AGENT_ROW_LOOK, AgentListRow } from "./agent-list-row.js";

const AT = Date.parse("2026-12-07T15:00:00Z");

function coder(id: string, title: string): AgentSummary {
  return {
    id,
    taskId: `task-${id}`,
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    title,
    createdAt: AT,
    status: AGENT_STATUS.COMPLETED,
    turnId: null,
  };
}

const REFUSED = coder("8c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21", "Fix the tile");
const OPEN = coder("2b7e1d0c-9f8a-4c6b-a5d4-3e2f1a0b9c8d", "Rebase the docs");
const DELIVERED = coder("5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a", "Bump the pins");

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
});

function sending(agent: AgentSummary, refused: boolean): SendingMessage {
  return {
    id: `line-${agent.id}`,
    clientKey: `key-${agent.id}`,
    text: "Rebase on main",
    sentAt: AT,
    steers: false,
    ...(agent.taskId === null ? undefined : { taskId: agent.taskId }),
    ...(refused ? { refused: { failure: AGENT_CALL_FAILURE.UNANSWERED } } : undefined),
  };
}

function heldWith(message: SendingMessage) {
  return { [OWN_TRANSCRIPT]: { rows: { messages: [], pages: 1, sending: [message] } } };
}

function drawnRows(): (agent: AgentSummary) => boolean {
  writeAppState(
    stateWith(
      {},
      {
        [LIVE_READ.TRANSCRIPT]: {
          [REFUSED.id]: heldWith(sending(REFUSED, true)),
          [OPEN.id]: heldWith(sending(OPEN, true)),
          [DELIVERED.id]: heldWith(sending(DELIVERED, false)),
        },
      },
    ),
  );
  const agents = agentsControl();

  const row = (agent: AgentSummary) =>
    createElement(AgentListRow, {
      key: agent.id,
      agent,
      agents,
      shown: true,
      subject: listedRowSubject(agent, AT, agents),
      at: AT,
      card: undefined,
      pullRequest: undefined,
      chosen: undefined,
      current: agent === OPEN,
      look: AGENT_ROW_LOOK.SIDEBAR,
      onPress: () => undefined,
      onOpenPullRequest: () => undefined,
    });

  const container = document.body.appendChild(document.createElement("ul"));
  const root = createRoot(container);
  roots.push(root);
  act(() =>
    root.render(withQueryClient(createElement("div", null, [REFUSED, OPEN, DELIVERED].map(row)))),
  );

  return (agent) => {
    const item =
      [...container.querySelectorAll("li")].find((each) =>
        each.textContent?.includes(agent.title ?? ""),
      ) ?? assert.fail(`no ${agent.title} row`);

    return item.querySelector('[role="img"][aria-label="Not delivered"]') !== null;
  };
}

test("a sidebar agent row whose message was refused is marked Not delivered until it is open", () => {
  const marked = drawnRows();

  assert.equal(marked(REFUSED), true);
  assert.equal(marked(OPEN), false, "the open agent shows its refusal on the line itself");
  assert.equal(marked(DELIVERED), false);
});
