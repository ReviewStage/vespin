// @vitest-environment jsdom

import assert from "node:assert/strict";
import { type AgentSandbox, SANDBOX_STATE } from "@repo/features/agent-sandbox-wire";
import { AGENT_CHAT } from "@repo/features/agent-wire";
import { ACT_KIND } from "@repo/host/acts";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test } from "vitest";
import { type AnyAct, FAKE_ANSWER, type FakeActAnswer, fakeActs } from "../testing/app-bridge.js";
import { useWarmAgent } from "./use-warm-agent.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let sent: AnyAct[] = [];
let root: Root | undefined;

function answer(request: AnyAct): Promise<FakeActAnswer> {
  sent.push(request);

  return Promise.resolve({ status: FAKE_ANSWER.UNKNOWN_ACT });
}

beforeEach(() => {
  sent = [];
  fakeActs({ act: answer });
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
});

async function settle(): Promise<void> {
  await act(async () => {
    for (let tick = 0; tick < 12; tick += 1) await Promise.resolve();
  });
}

function Warmed({
  agentId,
  warmable,
  sandbox,
}: {
  agentId: string;
  warmable: boolean;
  sandbox?: AgentSandbox | undefined;
}) {
  useWarmAgent(agentId, warmable, sandbox);

  return null;
}

const chatsSaid = () =>
  sent.flatMap((each) => (each.kind === ACT_KIND.AGENTS_WARM ? [each.payload.chat] : []));

const mirrorsAsked = () =>
  sent.flatMap((each) => (each.kind === ACT_KIND.MAC_SHELL_MIRROR ? [each.payload.agentId] : []));

test("an agent turning unwarmable while shown is never said hidden, and leaving it is", async () => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => root?.render(createElement(Warmed, { agentId: "agent-1", warmable: true })));
  await settle();

  act(() => root?.render(createElement(Warmed, { agentId: "agent-1", warmable: false })));
  await settle();
  assert.deepEqual(chatsSaid(), [AGENT_CHAT.SHOWN]);

  act(() => root?.unmount());
  root = undefined;
  await settle();
  assert.deepEqual(chatsSaid(), [AGENT_CHAT.SHOWN, AGENT_CHAT.HIDDEN]);
});

test("a shown agent's files are mirrored only once its sandbox is running", async () => {
  const now = Date.now();
  const booting = { state: SANDBOX_STATE.BOOTING, stateAt: now, runsUntil: null };
  const running = { state: SANDBOX_STATE.RUNNING, stateAt: now, runsUntil: now + 600_000 };
  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() =>
    root?.render(createElement(Warmed, { agentId: "agent-1", warmable: true, sandbox: booting })),
  );
  await settle();
  expect(chatsSaid()).toEqual([AGENT_CHAT.SHOWN]);
  expect(mirrorsAsked()).toEqual([]);

  act(() =>
    root?.render(createElement(Warmed, { agentId: "agent-1", warmable: true, sandbox: running })),
  );
  await settle();
  expect(mirrorsAsked()).toEqual(["agent-1"]);
});
